import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dispatch, handoffSafe } from './localEngine'
import {
  fakeLocalStorage,
  apply,
  expectReject,
  setupFourPlayers,
  setupFFAPlayers,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localEngine configuration', () => {
  it('host adds roster and teams without handoff', () => {
    const state = setupFourPlayers()
    expect(state.players).toHaveLength(4)
    expect(state.activePlayerId).toBe(state.hostId)
    expect(handoffSafe(state)).toBe(true)
  })

  it('setPlayFormat to freeForAll clears team assignments', () => {
    const state = setupFourPlayers()
    expect(state.players.some((player) => player.teamId !== '')).toBe(true)

    const result = dispatch(state, {
      type: 'setPlayFormat',
      payload: { playFormat: 'freeForAll' },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.playFormat).toBe('freeForAll')
    expect(result.state.players.every((player) => player.teamId === '')).toBe(
      true,
    )
    expect(
      result.events.filter((event) => event.type === 'playerTeamChanged'),
    ).toHaveLength(4)
  })

  // Bulk roster commands (issue 96). The deal itself is pinned against the shared cross-engine
  // fixture in engine/teamDeal.test.ts; these cover the engine wrapper: guards, the single-seq
  // batch, and the silent no-op cases.
  it('resetAssignments returns every player to the bench in one seq', () => {
    const state = setupFourPlayers()

    const result = dispatch(state, { type: 'resetAssignments' })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.players.every((player) => player.teamId === '')).toBe(
      true,
    )
    expect(result.events).toHaveLength(4)
    // One bumped seq for the whole batch, matching setPlayFormat, so it folds and persists
    // atomically (ADR 0006).
    expect(new Set(result.events.map((event) => event.seq))).toEqual(
      new Set([state.seq + 1]),
    )
    for (const event of result.events) {
      expect(event.type).toBe('playerTeamChanged')
      expect((event.payload as { teamId: string }).teamId).toBe('')
    }
  })

  it('resetAssignments on an all-bench roster emits nothing', () => {
    const seated = setupFourPlayers()
    const cleared = apply(seated, { type: 'resetAssignments' })

    const result = dispatch(cleared, { type: 'resetAssignments' })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.events).toEqual([])
    expect(result.state.seq).toBe(cleared.seq)
  })

  it('shuffleAssignments deals the whole bench in one seq', () => {
    const state = apply(setupFourPlayers(), { type: 'resetAssignments' })

    const result = dispatch(state, { type: 'shuffleAssignments' })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.players.every((player) => player.teamId !== '')).toBe(
      true,
    )
    expect(result.events).toHaveLength(4)
    expect(new Set(result.events.map((event) => event.seq))).toEqual(
      new Set([state.seq + 1]),
    )
    // Identity shuffle is the engine default, so the deal is the fixture's 4-across-2 split.
    const teamOf = new Map(
      result.state.players.map((player) => [player.nickname, player.teamId]),
    )
    expect(teamOf.get('Host')).toBe(state.teams[0].id)
    expect(teamOf.get('B')).toBe(state.teams[1].id)
    expect(teamOf.get('C')).toBe(state.teams[0].id)
    expect(teamOf.get('D')).toBe(state.teams[1].id)
  })

  it('shuffleAssignments re-rolls players who already have a team', () => {
    // Everyone starts on Team 2; the deal must move half of them, not leave a hand-built roster
    // alone the way a fill-the-bench algorithm would.
    let state = setupFourPlayers()
    for (const player of state.players) {
      state = apply(state, {
        type: 'assignTeam',
        payload: { playerId: player.id, teamId: state.teams[1].id },
      })
    }

    const result = dispatch(state, { type: 'shuffleAssignments' })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    // Only the two that actually moved to Team 1 are reported.
    expect(result.events).toHaveLength(2)
    const onTeamOne = result.state.players.filter(
      (player) => player.teamId === state.teams[0].id,
    )
    expect(onTeamOne).toHaveLength(2)
  })

  it('shuffleAssignments that reproduces the seating emits nothing', () => {
    const dealt = apply(
      apply(setupFourPlayers(), { type: 'resetAssignments' }),
      { type: 'shuffleAssignments' },
    )

    const result = dispatch(dealt, { type: 'shuffleAssignments' })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.events).toEqual([])
    expect(result.state.seq).toBe(dealt.seq)
  })

  it('rejects bulk roster commands in freeForAll', () => {
    const state = setupFFAPlayers()
    for (const type of ['resetAssignments', 'shuffleAssignments'] as const) {
      const result = dispatch(state, { type })
      expect(result.ok).toBe(false)
      if (result.ok) {
        return
      }
      expect(result.code).toBe('NOT_TEAMS_FORMAT')
    }
  })

  it('rejects bulk roster commands once the roster is locked', () => {
    const state = apply(setupFourPlayers(), { type: 'lockRoster' })
    for (const type of ['resetAssignments', 'shuffleAssignments'] as const) {
      const result = dispatch(state, { type })
      expect(result.ok).toBe(false)
      if (result.ok) {
        return
      }
      expect(result.code).toBe('WRONG_STAGE')
    }
  })

  it('rejects team assignment when play format is freeForAll', () => {
    const state = setupFFAPlayers()
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }

    for (const command of [
      { type: 'pickTeam' as const, payload: { teamId: state.teams[0].id } },
      {
        type: 'assignTeam' as const,
        payload: { playerId: guest.id, teamId: state.teams[0].id },
      },
    ]) {
      const result = dispatch(state, command)
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.code).toBe('NOT_TEAMS_FORMAT')
      }
    }
  })

  it('locks FFA roster when at least two players are seated', () => {
    const state = setupFFAPlayers()
    const locked = apply(state, { type: 'lockRoster' })
    expect(locked.stage).toBe('submission')
    expect(locked.rosterLocked).toBe(true)
  })

  it('rejects out-of-stage lockRoster during submission', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const result = dispatch(state, {
      type: 'addPlayer',
      payload: { nickname: 'X' },
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('WRONG_STAGE')
    }
  })

  it('renames a player and emits playerRenamed', () => {
    const state = setupFourPlayers()
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    const result = dispatch(state, {
      type: 'renamePlayer',
      payload: { playerId: guest.id, name: '  Renamed  ' },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(
      result.state.players.find((player) => player.id === guest.id)?.nickname,
    ).toBe('Renamed')
    expect(result.events).toEqual([
      {
        seq: result.state.seq,
        type: 'playerRenamed',
        payload: { playerId: guest.id, nickname: 'Renamed' },
      },
    ])
  })

  it('rejects renaming an unknown player or with a blank name', () => {
    const state = setupFourPlayers()
    expectReject(
      state,
      {
        type: 'renamePlayer',
        payload: { playerId: 'no-such-player', name: 'X' },
      },
      'PLAYER_NOT_FOUND',
    )
    expectReject(
      state,
      {
        type: 'renamePlayer',
        payload: { playerId: state.hostId, name: '   ' },
      },
      'NAME_INVALID',
    )
  })

  it('rejects renaming a player outside configuration', () => {
    let state = setupFourPlayers()
    const hostId = state.hostId
    state = apply(state, { type: 'lockRoster' })
    expectReject(
      state,
      { type: 'renamePlayer', payload: { playerId: hostId, name: 'Late' } },
      'WRONG_STAGE',
    )
  })
})
