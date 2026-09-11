import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TEAMS,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
  MIN_TURN_DURATION_SEC,
} from '../game/lobbyBounds'
import {
  advanceIntermissions,
  createLocalGame,
  dispatch,
  expireTurns,
  fromPersisted,
  handoffSafe,
  persistState,
  restoreState,
  toPersisted,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import { sweepPlay } from './localTurnClock'
import { buildGameStats } from './engine/telemetry'
import { clearLocalGame, readLocalGame } from './localGameStorage'
import { readResumableLocalGame } from './readResumableLocalGame'
import type { PenaltyMode } from '../game/protocol'

function fakeLocalStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => {
      store.clear()
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key)
    },
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function apply(
  state: LocalEngineState,
  command: Parameters<typeof dispatch>[1],
  now?: number,
): LocalEngineState {
  const result = dispatch(state, command, now)
  if (!result.ok) {
    throw new Error(result.code)
  }
  return result.state
}

function expectReject(
  state: LocalEngineState,
  command: Parameters<typeof dispatch>[1],
  code: string,
  now?: number,
): void {
  const result = dispatch(state, command, now)
  expect(result.ok).toBe(false)
  if (!result.ok) {
    expect(result.code).toBe(code)
  }
}

/**
 * Confirm the Turn recap the Describer is currently in (ADR 0010). A closed Turn
 * now pauses in recap before rotation advances; the Describer holds the device,
 * so activate their seat and confirm.
 */
function confirmRecap(state: LocalEngineState, now?: number): LocalEngineState {
  expect(state.inRecap).toBe(true)
  const activated = apply(
    state,
    { type: 'activatePlayer', payload: { playerId: state.describerId } },
    now,
  )
  return apply(activated, { type: 'confirmTurnRecap' }, now)
}

function setupFourPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'B' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'C' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'D' },
  })
  const [host, b, c, d] = state.players
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: host.id, teamId: state.teams[0].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: b.id, teamId: state.teams[0].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: c.id, teamId: state.teams[1].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: d.id, teamId: state.teams[1].id },
  })
  return state
}

function reachPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
  penaltyMode: PenaltyMode = 'easy',
): LocalEngineState {
  let state = setupFourPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return { ...apply(state, { type: 'startPlay' }), penaltyMode }
}

function setupFFAPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'Guest' },
  })
  state = apply(state, {
    type: 'setPlayFormat',
    payload: { playFormat: 'freeForAll' },
  })
  return state
}

function setupThreeFFAPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'Theo' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'Iris' },
  })
  state = apply(state, {
    type: 'setPlayFormat',
    payload: { playFormat: 'freeForAll' },
  })
  return state
}

function reachThreePlayerFFAPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
  penaltyMode: PenaltyMode = 'easy',
): LocalEngineState {
  let state = setupThreeFFAPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return { ...apply(state, { type: 'startPlay' }), penaltyMode }
}

function reachFFAPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
  penaltyMode: PenaltyMode = 'easy',
): LocalEngineState {
  let state = setupFFAPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return { ...apply(state, { type: 'startPlay' }), penaltyMode }
}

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

describe('localEngine submission', () => {
  it('scopes entry text to the active player after activation', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'secret word' },
    })
    expect(state.submissions[guest.id]).toHaveLength(1)
    expect(state.submissions[state.hostId]).toHaveLength(0)
  })

  it('partial seal collects submitted entries into the hat', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'one' },
    })
    state = apply(state, { type: 'startPlay' })
    expect(state.stage).toBe('play')
    expect(state.hat).toHaveLength(1)
    expect(state.hat[0]?.text).toBe('one')
  })

  it('startPlay succeeds when the active player is not the host', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'secret' },
    })
    expect(state.activePlayerId).not.toBe(state.hostId)
    state = apply(state, { type: 'startPlay' })
    expect(state.stage).toBe('play')
    expect(state.hat).toHaveLength(1)
  })

  it('editEntry updates the text in place and keeps the id', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'Marie Curei' },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'Rubber duck' },
    })
    const first = state.submissions[state.hostId][0]
    state = apply(state, {
      type: 'editEntry',
      payload: { id: first.id, text: 'Marie Curie' },
    })
    expect(state.submissions[state.hostId]).toHaveLength(2)
    expect(state.submissions[state.hostId][0]).toEqual({
      id: first.id,
      text: 'Marie Curie',
    })
    expect(state.submissions[state.hostId][1].text).toBe('Rubber duck')
  })

  it('removeEntry deletes the entry and reopens all-submitted', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (let i = 0; i < state.entriesPerPlayer; i++) {
      state = apply(state, {
        type: 'submitEntry',
        payload: { text: `entry ${String(i)}` },
      })
    }
    const doneRow = toSnapshot(
      state,
      state.activePlayerId,
    ).submissionProgress?.players.find(
      (player) => player.playerId === state.hostId,
    )
    expect(doneRow?.done).toBe(true)

    const target = state.submissions[state.hostId][0]
    state = apply(state, {
      type: 'removeEntry',
      payload: { id: target.id },
    })
    expect(state.submissions[state.hostId]).toHaveLength(
      state.entriesPerPlayer - 1,
    )
    expect(
      state.submissions[state.hostId].some((entry) => entry.id === target.id),
    ).toBe(false)
    const reopened = toSnapshot(
      state,
      state.activePlayerId,
    ).submissionProgress?.players.find(
      (player) => player.playerId === state.hostId,
    )
    expect(reopened?.done).toBe(false)
  })

  it('scopes edits to the active player and rejects unknown ids', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'host word' },
    })
    const hostEntry = state.submissions[state.hostId][0]
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    // The guest seat cannot address the host's Entry.
    expectReject(
      state,
      { type: 'editEntry', payload: { id: hostEntry.id, text: 'nope' } },
      'ENTRY_NOT_FOUND',
    )
    expectReject(
      state,
      { type: 'removeEntry', payload: { id: hostEntry.id } },
      'ENTRY_NOT_FOUND',
    )
  })

  it('rejects edit/remove after the hat is sealed', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'before seal' },
    })
    const entry = state.submissions[state.hostId][0]
    state = apply(state, { type: 'startPlay' })
    expectReject(
      state,
      { type: 'editEntry', payload: { id: entry.id, text: 'too late' } },
      'WRONG_STAGE',
    )
    expectReject(
      state,
      { type: 'removeEntry', payload: { id: entry.id } },
      'WRONG_STAGE',
    )
  })

  it('rejects editing to blank text', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'keep me' },
    })
    const entry = state.submissions[state.hostId][0]
    expectReject(
      state,
      { type: 'editEntry', payload: { id: entry.id, text: '   ' } },
      'ENTRY_INVALID',
    )
  })
})

describe('localEngine persistence', () => {
  it('round-trips mid-submission through storage', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'saved' },
    })
    persistState(state)
    const raw = readLocalGame()
    expect(raw?.stage).toBe('submission')
    expect(raw?.submissions[state.hostId]).toHaveLength(1)
    const restored = restoreState()
    expect(restored?.stage).toBe('submission')
    expect(restored?.submissions[state.hostId]).toHaveLength(1)
    expect(fromPersisted(toPersisted(state)).submissions).toEqual(
      state.submissions,
    )
  })
})

const BASE_NOW = Date.parse('2026-06-24T12:00:00Z')

/**
 * Drive the active unit's Turn to a scoreboard intermission via the timeout path. Since issue 75
 * (ADR 0016) a Round ends into an intermission — next unit, full clock — only when the clock runs
 * out with no leftover time; a mid-Turn Hat exhaustion carries the leftover time over to the same
 * unit instead. Got-its every Entry but the last, times the Turn out with the final Entry in hand,
 * credits it in recap, and confirms — so the Hat empties under the timeout reason. `guesserId` is
 * the credited Guesser in Free-for-all (empty in Teams).
 */
function reachRoundIntermission(
  state: LocalEngineState,
  guesserId = '',
  now = BASE_NOW,
): LocalEngineState {
  const gotItCmd: Parameters<typeof dispatch>[1] = guesserId
    ? { type: 'gotIt', payload: { guesserId } }
    : { type: 'gotIt' }
  let s = apply(
    state,
    { type: 'activatePlayer', payload: { playerId: state.describerId } },
    now,
  )
  s = apply(s, { type: 'startTurn' }, now)
  while (s.hat.length > 0) {
    s = apply(s, gotItCmd, now)
  }
  const inHand = s.currentEntry
  if (!inHand) {
    throw new Error('reachRoundIntermission: no in-hand Entry to time out')
  }
  const timeout = (s.deadline ?? now) + 1000
  s = expireTurns(s, timeout).state
  s = apply(
    s,
    {
      type: 'reviseTurnOutcome',
      payload: {
        revisions: [
          {
            entryId: inHand.id,
            outcome: 'got',
            ...(guesserId ? { guesserId } : {}),
          },
        ],
      },
    },
    timeout,
  )
  return apply(s, { type: 'confirmTurnRecap' }, timeout)
}

describe('localEngine play', () => {
  it('arms the first player as describer in free-for-all', () => {
    const state = reachFFAPlay()
    const [host] = state.players
    expect(state.playFormat).toBe('freeForAll')
    expect(state.describerId).toBe(host.id)
    expect(state.teamOrder).toEqual(state.players.map((player) => player.id))
    const snapshot = toSnapshot(state, state.hostId)
    expect(snapshot.turn?.describerId).toBe(host.id)
    expect(snapshot.turn?.teamId).toBe(host.id)
  })

  it('rotates describers across teams in round-robin order', () => {
    let state = reachPlay()
    const [p0, p1, p2] = state.players
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id

    expect(state.describerId).toBe(p0.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: p0.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    let deadline = BASE_NOW + state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, deadline).state
    state = confirmRecap(state, deadline)

    expect(state.describerId).toBe(p2.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: p2.id } },
      deadline,
    )
    state = apply(state, { type: 'startTurn' }, deadline)
    deadline += state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, deadline).state
    state = confirmRecap(state, deadline)

    expect(state.describerId).toBe(p1.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(state.teamTurns[teamA]).toBe(1)
  })

  it('returns the in-hand entry to the hat on recap confirm, not at timeout (issue 68)', () => {
    let state = reachPlay()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    expect(state.hat).toHaveLength(1)
    expect(state.currentEntry).not.toBeNull()

    // At timeout the in-hand Entry is logged as missed and held out of the Hat until confirm — the
    // Describer may still reclassify it — so the Hat keeps only the one undrawn Entry.
    state = expireTurns(
      state,
      BASE_NOW + state.turnDurationSec * 1000 + 1000,
    ).state
    expect(state.turnActive).toBe(false)
    expect(state.hat).toHaveLength(1)
    expect(state.turnLog).toHaveLength(1)
    expect(state.turnLog[0].outcome).toBe('missed')

    // Left as missed, it returns to the Hat on confirm (no steal).
    state = confirmRecap(state)
    expect(state.hat).toHaveLength(2)
  })

  it('scopes entry text to the active describer in snapshots', () => {
    let state = reachPlay()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)

    const describerView = toSnapshot(state, describer)
    const guesserView = toSnapshot(state, guesser.id)
    expect(describerView.turn?.entry?.text).toBeTruthy()
    expect(guesserView.turn?.entry).toBeUndefined()
  })

  it('carries leftover time to the same unit when the hat empties mid-turn', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    // Emptying the Hat mid-Turn on a non-final Round carries the leftover time over to the same
    // unit (issue 75, ADR 0016): confirm advances the Round with no intermission and no rotation.
    state = confirmRecap(state, BASE_NOW + 2000)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(2)
    expect(state.scores[teamA]).toBe(2)
    // Same unit and Describer keep the Turn (awaitingStart) with the Hat refilled and time carried.
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(state.describerId).toBe(describer)
    expect(state.turnActive).toBe(false)
    expect(state.hat).toHaveLength(2)
    // 60s Turn, emptied 2s in -> ~58s carried, never reset to a full clock.
    expect(state.carryRemainingMs).toBe(state.turnDurationSec * 1000 - 2000)
  })

  it('skips intermission when startNextRound is sent early', () => {
    let state = reachPlay()
    const teamB = state.teams[1].id
    state = reachRoundIntermission(state)
    expect(state.intermissionUntil).not.toBeNull()

    const skipped = apply(state, { type: 'startNextRound' }, BASE_NOW + 2500)
    expect(skipped.intermissionUntil).toBeNull()
    expect(skipped.round).toBe(2)
    expect(skipped.teamOrder[skipped.activeTeamIdx]).toBe(teamB)

    const again = dispatch(skipped, { type: 'startNextRound' }, BASE_NOW + 2600)
    expect(again.ok).toBe(false)
    if (!again.ok) {
      expect(again.code).toBe('NOT_IN_INTERMISSION')
    }
  })

  it('rejects activatePlayer mid-turn', () => {
    let state = reachPlay()
    const describer = state.describerId
    const other = state.players.find((player) => player.id !== describer)
    if (!other) {
      throw new Error('expected other player')
    }
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    expect(handoffSafe(state)).toBe(false)
    const result = dispatch(
      state,
      { type: 'activatePlayer', payload: { playerId: other.id } },
      BASE_NOW,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('NOT_HANDOFF_SAFE')
    }
  })

  it('finishes after three rounds and excludes finished games from resume', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    let now = BASE_NOW

    // Rounds end via the timeout path so the rotation advances to the next unit each Round (a
    // mid-Turn Hat exhaustion would carry over to the same unit instead — issue 75, ADR 0016).
    for (let round = 1; round <= 3; round++) {
      state = reachRoundIntermission(state, '', now)
      if (round < 3) {
        state = advanceIntermissions(
          state,
          (state.intermissionUntil ?? 0) + 1000,
        ).state
        now += 20_000
      }
    }

    expect(state.stage).toBe('finished')
    expect(state.scores[teamA]).toBe(4)
    expect(state.scores[teamB]).toBe(2)
    persistState(state)
    expect(readResumableLocalGame()).toBeNull()
    clearLocalGame()
    expect(readLocalGame()).toBeNull()
  })

  it('round-trips mid-play through storage', () => {
    let state = reachPlay()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    persistState(state)
    const restored = restoreState()
    expect(restored?.stage).toBe('play')
    expect(restored?.turnActive).toBe(true)
    expect(restored?.hat).toHaveLength(1)
    expect(restored?.scores[state.teams[0].id]).toBe(0)
    expect(restored?.currentEntry?.text).toBeTruthy()
    expect(restored?.describerId).toBe(describer)
  })

  it('applies penalty −1 and holds the entry outside the hat mid-turn', () => {
    let state = reachPlay(undefined, 'hard')
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    const penalized = state.currentEntry
    expect(penalized).not.toBeNull()

    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(-1)
    expect(state.turnPenaltyCount).toBe(1)
    expect(state.penaltyHold).toHaveLength(1)
    expect(state.penaltyHold[0]?.text).toBe(penalized?.text)
    expect(state.hat).toHaveLength(0)
    expect(state.currentEntry).not.toBeNull()
    expect(state.turnActive).toBe(true)
  })

  it('tracks the running turnScore (+1 got, −1 penalty) and resets each turn', () => {
    let state = reachPlay(['one', 'two', 'three'], 'hard')
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    expect(state.turnScore).toBe(0)

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.turnScore).toBe(1)
    expect(toSnapshot(state, describer).turnScore).toBe(1)

    state = apply(state, { type: 'penalty' }, BASE_NOW + 2000)
    expect(state.turnScore).toBe(0)

    // Timing out the turn returns to a clean slate for the next describer.
    state = expireTurns(
      state,
      BASE_NOW + state.turnDurationSec * 1000 + 3000,
    ).state
    expect(state.turnScore).toBe(0)
  })

  it('reveals the guessed-this-Turn list to everyone but never the in-hand Entry (issue 73)', () => {
    let state = reachPlay(['one', 'two', 'three'], 'hard')
    const describer = state.describerId
    const other =
      state.players.map((p) => p.id).find((id) => id !== describer) ?? ''
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    // Before any Got it the guessed list is empty for every seat.
    expect(toSnapshot(state, describer).turnGuessed ?? []).toEqual([])
    expect(toSnapshot(state, other).turnGuessed ?? []).toEqual([])

    // Capture the in-hand Entry via the Describer's own (private) snapshot, then guess it.
    const inHand = toSnapshot(state, describer).turn?.entry?.text ?? ''
    expect(inHand).not.toBe('')
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)

    // The guessed Entry's text is now public — revealed to the Describer and to other seats alike.
    expect(toSnapshot(state, describer).turnGuessed).toEqual([inHand])
    const guesserView = toSnapshot(state, other)
    expect(guesserView.turnGuessed).toEqual([inHand])
    // ...but a non-Describer still never sees the NEW in-hand Entry (ADR 0002).
    expect(guesserView.turn?.entry).toBeUndefined()

    // A discard/Penalty is not a guess: it must not extend the list.
    state = apply(state, { type: 'penalty' }, BASE_NOW + 2000)
    expect(toSnapshot(state, describer).turnGuessed).toEqual([inHand])
  })

  it('merges penalty hold back into the hat when the turn ends', () => {
    let state = reachPlay(undefined, 'hard')
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.penaltyHold).toHaveLength(1)

    const timeout = BASE_NOW + state.turnDurationSec * 1000 + 2000
    state = expireTurns(state, timeout).state
    // Penalty hold merges into the Hat on recap confirm, not at timeout (ADR 0010).
    expect(state.penaltyHold).toHaveLength(1)
    state = confirmRecap(state, timeout)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(2)
    expect(state.turnPenaltyCount).toBe(0)
  })

  it('enters recap when hat is empty and only penalties remain, then rotates on confirm', () => {
    let state = reachPlay(['only'], 'hard')
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)

    // Drawable-empty with a held Penalty closes the Turn into recap, not straight to rotation.
    expect(state.inRecap).toBe(true)
    expect(state.turnActive).toBe(false)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)

    state = confirmRecap(state, BASE_NOW + 1000)
    expect(state.inRecap).toBe(false)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(1)
    expect(state.scores[teamA]).toBe(-1)
    expect(state.turnPenaltyCount).toBe(0)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('draws a returned (formerly penalized) entry for the active unit instead of entering recap', () => {
    // ADR 0018: a penalized Entry re-enters the Hat unrestricted, so the unit that penalized it can
    // draw it again — hitting it as the last Hat Entry continues the Turn, no drawable-empty recap.
    let state = reachPlay(['penalized', 'drawable'])
    const teamA = state.teams[0].id
    const describer = state.players[0].id
    const teamAIdx = state.teamOrder.indexOf(teamA)
    state = {
      ...state,
      activeTeamIdx: teamAIdx,
      turnActive: true,
      describerId: describer,
      activePlayerId: describer,
      deadline: BASE_NOW + state.turnDurationSec * 1000,
      turnScore: 1,
      scoresAtTurnStart: { ...state.scores },
      roundScoresAtTurnStart: { ...(state.roundScores[state.round - 1] ?? {}) },
      turnLog: [],
      hat: [{ id: 'p1', text: 'returned after penalty' }],
      currentEntry: { id: 'd1', text: 'drawable' },
      penaltyHold: [],
    }

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    // p1 is drawable by the active (penalizing) unit — Turn continues.
    expect(state.inRecap).toBe(false)
    expect(state.turnActive).toBe(true)
    expect(state.currentEntry?.id).toBe('p1')
  })

  it('empties the hat and ends the round even after a penalty', () => {
    // ADR 0018: a penalized Entry back in the Hat is drawable by the penalizing unit, so getting
    // the last Entry ends the Round normally — no spurious drawable-empty rotation. Mirrors Go
    // TestHatEmptyEndsRoundAfterPenalty.
    let state = reachPlay(['drawable', 'returned'], 'hard')
    const teamA = state.teams[0].id
    const describer = state.players[0].id
    const teamAIdx = state.teamOrder.indexOf(teamA)
    state = {
      ...state,
      activeTeamIdx: teamAIdx,
      turnActive: true,
      describerId: describer,
      activePlayerId: describer,
      deadline: BASE_NOW + state.turnDurationSec * 1000,
      turnScore: 0,
      scoresAtTurnStart: { ...state.scores },
      roundScoresAtTurnStart: { ...(state.roundScores[state.round - 1] ?? {}) },
      turnLog: [],
      hat: [{ id: 'p1', text: 'returned after penalty' }],
      currentEntry: { id: 'd1', text: 'drawable' },
      penaltyHold: [],
    }

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(false)
    expect(state.turnActive).toBe(true)
    expect(state.currentEntry?.id).toBe('p1')

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    expect(state.inRecap).toBe(true)
    expect(state.recapReason).toBe('hatEmpty')
    expect(state.recapPendingBoundary).toBe('roundEnded')

    state = confirmRecap(state, BASE_NOW + 2000)
    expect(state.inRecap).toBe(false)
    expect(state.round).toBe(2)
    expect(state.intermissionUntil).toBeNull()
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(state.describerId).toBe(describer)
    expect(state.scores[teamA]).toBe(2)
    expect(state.carryRemainingMs).toBe(state.turnDurationSec * 1000 - 2000)
  })

  it('ends turn after got it on last entry when penalty hold remains', () => {
    let state = reachPlay(['first', 'second'], 'hard')
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.turnActive).toBe(true)
    expect(state.currentEntry).not.toBeNull()

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    expect(state.inRecap).toBe(true)
    expect(state.turnActive).toBe(false)

    state = confirmRecap(state, BASE_NOW + 2000)
    expect(state.scores[teamA]).toBe(0)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(1)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('credits +2 describer and +1 guesser on attributed got it in FFA', () => {
    let state = reachFFAPlay()
    const [host, guest] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: host.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(
      state,
      { type: 'gotIt', payload: { guesserId: guest.id } },
      BASE_NOW + 1000,
    )
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[guest.id]).toBe(1)
    expect(state.turnScore).toBe(3)
  })

  it('rejects invalid FFA got it credit', () => {
    let state = reachFFAPlay()
    const [host] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: host.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)

    for (const guesserId of ['', host.id, 'nobody']) {
      const result = dispatch(
        state,
        { type: 'gotIt', payload: { guesserId } },
        BASE_NOW + 1000,
      )
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.code).toBe('INVALID_CREDIT')
      }
    }
    expect(state.currentEntry).not.toBeNull()
    expect(state.scores[host.id]).toBe(0)
  })

  it('advances FFA describer to the next player after turn timeout', () => {
    let state = reachThreePlayerFFAPlay()
    const [p0, p1] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: p0.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    const timeout = BASE_NOW + state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, timeout).state
    state = confirmRecap(state, timeout)
    expect(state.describerId).toBe(p1.id)
    expect(state.hat).toHaveLength(2)
  })

  it('carries the FFA turn to the same player when the hat empties mid-turn', () => {
    let state = reachThreePlayerFFAPlay(['only'])
    const [, p1] = state.players
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(
      state,
      { type: 'gotIt', payload: { guesserId: p1.id } },
      BASE_NOW + 1000,
    )
    // FFA parity with Teams (issue 75, ADR 0016): emptying the Hat mid-Turn carries over to the
    // SAME Describer into the next Round — not the next Player — with no intermission.
    state = confirmRecap(state, BASE_NOW + 1000)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(2)
    expect(state.describerId).toBe(describer)
    expect(state.carryRemainingMs).toBeGreaterThan(0)
  })

  it('finishes FFA games with player-ranked scoreboards', () => {
    let state = reachFFAPlay(['a', 'b'])
    const [host, guest] = state.players
    let now = BASE_NOW

    // Rounds end via the timeout path so the rotation advances to the next Player each Round
    // (a mid-Turn Hat exhaustion would carry over to the same Player — issue 75, ADR 0016).
    for (let round = 1; round <= 3; round++) {
      const guesser = state.players.find(
        (player) => player.id !== state.describerId,
      )
      if (!guesser) {
        throw new Error('expected guesser')
      }
      state = reachRoundIntermission(state, guesser.id, now)
      if (round < 3) {
        state = advanceIntermissions(
          state,
          (state.intermissionUntil ?? 0) + 1000,
        ).state
        now += 20_000
      }
    }

    expect(state.stage).toBe('finished')
    expect(state.scores[host.id]).toBe(10)
    expect(state.scores[guest.id]).toBe(8)
    const snapshot = toSnapshot(state, host.id)
    expect(snapshot.scoreboard?.winners).toEqual([host.id])
    expect(snapshot.scoreboard?.perRound).toHaveLength(3)
  })

  it('keeps Teams got it scoring at +1 to the active team', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(1)
    expect(state.turnScore).toBe(1)
  })
})

// Easy penalty mode is the default (issue 69, ADR 0014): a discard is frictionless — no −1, no
// Penalty hold, no draw restriction, no recap row; the Entry returns to the Hat and is redrawable
// this Turn. These use reachPlay's default Easy mode.
describe('localEngine easy penalty mode', () => {
  function startEasyTurn(entries: string[]): LocalEngineState {
    let state = reachPlay(entries)
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    return apply(state, { type: 'startTurn' }, BASE_NOW)
  }

  it('defaults new games to Easy penalty mode', () => {
    expect(createLocalGame('Host').penaltyMode).toBe('easy')
  })

  it('discards with no deduction, no hold, no recap row, and returns the Entry to the Hat', () => {
    let state = startEasyTurn(['Marie Curie', 'Rubber duck'])
    const teamA = state.teams[0].id
    const discardedId = state.currentEntry?.id
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.scores[teamA] ?? 0).toBe(0)
    expect(state.turnScore).toBe(0)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.turnLog).toHaveLength(0)
    // Only the running discard tally advances (surfaced as "discarded" in the HUD/recap).
    expect(state.turnPenaltyCount).toBe(1)
    const backInPlay =
      state.hat.some((e) => e.id === discardedId) ||
      state.currentEntry?.id === discardedId
    expect(backInPlay).toBe(true)
  })

  it('redraws the same last Entry and continues the Turn on discard (no recap)', () => {
    let state = startEasyTurn(['only'])
    const id = state.currentEntry?.id
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(false)
    expect(state.turnActive).toBe(true)
    expect(state.currentEntry?.id).toBe(id)
    expect(state.turnPenaltyCount).toBe(1)
  })

  it('accepts hard and rejects an invalid penaltyMode in updateSettings', () => {
    let state = createLocalGame('Host')
    state = apply(state, {
      type: 'updateSettings',
      payload: { penaltyMode: 'hard' },
    })
    expect(state.penaltyMode).toBe('hard')
    expectReject(
      state,
      { type: 'updateSettings', payload: { penaltyMode: 'nonsense' } },
      'SETTINGS_BOUNDS',
    )
  })

  it('rejects a Penalty revision during recap in Easy mode', () => {
    let state = startEasyTurn(['Marie Curie'])
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    const entryId = state.turnLog[0].entryId
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId, outcome: 'penalty' }] },
      },
      'INVALID_OUTCOME',
    )
  })
})

describe('localEngine turn recap', () => {
  /** Reach a live one-Entry Teams Turn with the Describer activated (recap is one tap away). */
  function reachSingleEntryTurn(
    penaltyMode: PenaltyMode = 'easy',
  ): LocalEngineState {
    let state = reachPlay(['Marie Curie'], penaltyMode)
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    return apply(state, { type: 'startTurn' }, BASE_NOW)
  }

  it('enters recap on timer expiry without advancing rotation', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    const timeout = BASE_NOW + state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, timeout).state

    // Rotation paused: still the same Describer / active unit until confirm.
    expect(state.inRecap).toBe(true)
    expect(state.describerId).toBe(describer)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(toSnapshot(state, describer).turn?.phase).toBe('recap')

    state = confirmRecap(state, timeout)
    expect(state.inRecap).toBe(false)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('enters recap when the Hat empties mid-Turn without advancing rotation', () => {
    let state = reachSingleEntryTurn()
    const describer = state.describerId
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    expect(state.recapReason).toBe('hatEmpty')
    expect(state.intermissionUntil).toBeNull()
    expect(state.describerId).toBe(describer)
  })

  it('recomputes score when a Got it is revised to a Penalty on confirm', () => {
    let state = reachSingleEntryTurn('hard')
    const teamA = state.teams[0].id
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(1)
    expect(state.inRecap).toBe(true)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'penalty' }] },
    })
    // Live Scores track the revised preview before confirm.
    expect(state.scores[teamA]).toBe(-1)

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(-1)
    // The penalized Entry returns to the Hat, so the Round continues (rotation advances).
    expect(state.hat).toHaveLength(1)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(1)
  })

  it('recomputes score when a Penalty is revised to a Got it on confirm', () => {
    let state = reachPlay(['first', 'second'], 'hard')
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    expect(state.inRecap).toBe(true)
    expect(state.scores[teamA]).toBe(0) // −1 penalty + 1 got

    const penaltyRowId = state.turnLog.find(
      (row) => row.outcome === 'penalty',
    )?.entryId
    expect(penaltyRowId).toBeTruthy()
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId: penaltyRowId ?? '', outcome: 'got' }] },
    })
    expect(state.scores[teamA]).toBe(2) // both Entries now Got it

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(2)
    // No Penalty rows left: nothing returns to the Hat.
    expect(state.penaltyHold).toHaveLength(0)
    // The Turn had entered recap as `turnEnded` (a Penalty was held) with the reason `hatEmpty`.
    // Revising it to Got it empties the Hat, so confirm re-evaluates the boundary and — because the
    // Hat emptied mid-Turn — carries the leftover time over to the same unit into Round 2 (issue 75,
    // ADR 0016), refilling the Hat rather than opening an intermission.
    expect(state.round).toBe(2)
    expect(state.hat).toHaveLength(2)
    expect(state.intermissionUntil).toBeNull()
    expect(state.turnActive).toBe(false)
    expect(state.carryRemainingMs).toBeGreaterThan(0)
  })

  it('finishes the Game when a final-Round Penalty revised to Got it empties the Hat', () => {
    let state = reachPlay(['first', 'second'], 'hard')
    let now = BASE_NOW
    // Fast-forward to the final Round: each Round, one Turn clears both Entries.
    for (let round = 1; round < 3; round += 1) {
      state = apply(
        state,
        { type: 'activatePlayer', payload: { playerId: state.describerId } },
        now,
      )
      state = apply(state, { type: 'startTurn' }, now)
      state = apply(state, { type: 'gotIt' }, now + 1000)
      state = apply(state, { type: 'gotIt' }, now + 2000)
      state = confirmRecap(state, now + 2000)
      state = advanceIntermissions(
        state,
        (state.intermissionUntil ?? 0) + 1000,
      ).state
      now += 20_000
    }
    expect(state.round).toBe(3)

    const teamA = state.teams[0].id
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      now,
    )
    state = apply(state, { type: 'startTurn' }, now)
    state = apply(state, { type: 'penalty' }, now + 1000)
    state = apply(state, { type: 'gotIt' }, now + 2000)
    expect(state.inRecap).toBe(true)

    const penaltyRowId = state.turnLog.find(
      (row) => row.outcome === 'penalty',
    )?.entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId: penaltyRowId ?? '', outcome: 'got' }] },
    })
    state = apply(state, { type: 'confirmTurnRecap' })
    // Empty Hat on the final Round: the Game finishes rather than stalling on a
    // rotation into a Turn that would fail HAT_EMPTY.
    expect(state.stage).toBe('finished')
    expect(state.hat).toHaveLength(0)
    expect(state.scores[teamA]).toBeGreaterThan(0)
  })

  it('revises the credited Guesser in FFA and rejects an invalid credit', () => {
    let state = reachThreePlayerFFAPlay(['word'])
    const [host, theo, iris] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: host.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(
      state,
      { type: 'gotIt', payload: { guesserId: theo.id } },
      BASE_NOW + 1000,
    )
    expect(state.inRecap).toBe(true)
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[theo.id]).toBe(1)

    const entryId = state.turnLog[0].entryId
    // Crediting the Describer themselves is invalid.
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: {
          revisions: [{ entryId, outcome: 'got', guesserId: host.id }],
        },
      },
      'INVALID_CREDIT',
    )

    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: {
        revisions: [{ entryId, outcome: 'got', guesserId: iris.id }],
      },
    })
    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[iris.id]).toBe(1)
    expect(state.scores[theo.id]).toBe(0)
  })

  it('reverses a Got it award and returns the Entry to the Hat on Got it→neutral', () => {
    let state = reachSingleEntryTurn()
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(1)
    expect(state.inRecap).toBe(true)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'neutral' }] },
    })
    // Live Scores track the reversed preview before confirm.
    expect(state.scores[teamA]).toBe(0)

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(0)
    // The neutral Entry returns to the Hat, so the Round continues (rotation advances).
    expect(state.hat).toHaveLength(1)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(1)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('reverses a Penalty −1 and returns the Entry unrestricted on Penalty→neutral', () => {
    let state = reachPlay(['Marie Curie'], 'hard')
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    expect(state.scores[teamA]).toBe(-1)
    expect(state.penaltyHold).toHaveLength(1)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'neutral' }] },
    })
    expect(state.scores[teamA]).toBe(0)

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(0)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(1)
    // Penalized Entries carry no draw restriction (ADR 0018); the Entry simply returns to the Hat.
    expect(state.hat.some((e) => e.id === entryId)).toBe(true)
  })

  it('reverses Describer and Guesser credit on an FFA Got it→neutral', () => {
    let state = reachThreePlayerFFAPlay(['word'])
    const [host, theo] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: host.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(
      state,
      { type: 'gotIt', payload: { guesserId: theo.id } },
      BASE_NOW + 1000,
    )
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[theo.id]).toBe(1)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'neutral' }] },
    })
    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[host.id]).toBe(0)
    expect(state.scores[theo.id]).toBe(0)
    expect(state.hat).toHaveLength(1)
  })

  it('scopes the recap log to the Describer only (ADR 0002)', () => {
    let state = reachSingleEntryTurn()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)

    const describerView = toSnapshot(state, describer)
    const guesserView = toSnapshot(state, guesser.id)
    expect(describerView.turn?.phase).toBe('recap')
    expect(describerView.turnRecap?.log).toHaveLength(1)
    expect(describerView.turnRecap?.log?.[0].text).toBe('Marie Curie')
    // Everyone tab stays passive: aggregate totals, never the Entry text.
    expect(guesserView.turnRecap).toBeTruthy()
    expect(guesserView.turnRecap?.log).toBeUndefined()
    // Client owns the clock (ADR 0006): no recap deadline locally.
    expect(describerView.recapDeadline).toBeUndefined()
    expect(describerView.turn?.recapDeadline).toBeUndefined()
  })

  it('rejects recap commands outside recap and from non-Describers', () => {
    let state = reachSingleEntryTurn()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    // In progress, not yet in recap.
    expectReject(state, { type: 'confirmTurnRecap' }, 'NOT_IN_RECAP')
    expectReject(
      state,
      { type: 'reviseTurnOutcome', payload: { revisions: [] } },
      'NOT_IN_RECAP',
    )

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    const entryId = state.turnLog[0].entryId
    // Only the Describer may confirm/revise (recap is Describer-scoped, ADR 0007).
    const asGuesser = { ...state, activePlayerId: guesser.id }
    expectReject(asGuesser, { type: 'confirmTurnRecap' }, 'NOT_DESCRIBER')

    // A "missed" row cannot be edited; an unknown Entry and a bad outcome are rejected.
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId, outcome: 'missed' }] },
      },
      'INVALID_OUTCOME',
    )
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId: 'nope', outcome: 'got' }] },
      },
      'ENTRY_NOT_FOUND',
    )
  })

  it('credits a missed row reclassified to Got it and ends the Round (issue 68)', () => {
    let state = reachSingleEntryTurn()
    const teamA = state.teamOrder[state.activeTeamIdx]
    const timeout = BASE_NOW + state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, timeout).state
    const missed = state.turnLog.find((row) => row.outcome === 'missed')
    expect(missed).toBeTruthy()

    // The Guessers called it out right as the clock hit zero: the Describer marks it Got it.
    state = apply(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: {
          revisions: [{ entryId: missed?.entryId ?? '', outcome: 'got' }],
        },
      },
      timeout,
    )
    state = confirmRecap(state, timeout)

    // The lone Entry was credited, so the Hat is empty and the Round ends into intermission.
    expect(state.scores[teamA]).toBe(1)
    expect(state.hat).toHaveLength(0)
    expect(state.intermissionUntil).not.toBeNull()
  })

  it('round-trips a mid-recap game through storage', () => {
    let state = reachSingleEntryTurn()
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    const restored = fromPersisted(toPersisted(state))
    expect(restored.inRecap).toBe(true)
    expect(restored.turnLog).toHaveLength(1)
    expect(restored.recapReason).toBe('hatEmpty')
    expect(restored.scoresAtTurnStart).not.toBeNull()
  })
})

describe('localEngine unhappy paths', () => {
  it('rejects configuration commands outside configuration', () => {
    const state = reachPlay()
    for (const command of [
      { type: 'addPlayer' as const, payload: { nickname: 'X' } },
      { type: 'lockRoster' as const },
      {
        type: 'renameTeam' as const,
        payload: { teamId: state.teams[0].id, name: 'X' },
      },
    ]) {
      expectReject(state, command, 'WRONG_STAGE')
    }

    const afterLock = apply(setupFourPlayers(), { type: 'lockRoster' })
    expectReject(
      afterLock,
      { type: 'addPlayer', payload: { nickname: 'X' } },
      'WRONG_STAGE',
    )
  })

  it('rejects invalid player and team names', () => {
    const state = createLocalGame('Host')
    for (const nickname of ['', '   ']) {
      expectReject(
        state,
        { type: 'addPlayer', payload: { nickname } },
        'NAME_INVALID',
      )
    }
    expectReject(
      state,
      {
        type: 'renameTeam',
        payload: { teamId: state.teams[0].id, name: '   ' },
      },
      'NAME_INVALID',
    )
  })

  it('rejects roster lock before teams are ready', () => {
    expectReject(
      createLocalGame('Host'),
      { type: 'lockRoster' },
      'ROSTER_NOT_READY',
    )
    let state = createLocalGame('Host')
    state = apply(state, { type: 'addPlayer', payload: { nickname: 'Guest' } })
    expectReject(state, { type: 'lockRoster' }, 'ROSTER_NOT_READY')
  })

  it('rejects team bounds and nonempty team removal', () => {
    let state = createLocalGame('Host')
    while (state.teams.length < MAX_TEAMS) {
      state = apply(state, { type: 'addTeam', payload: {} })
    }
    expectReject(state, { type: 'addTeam', payload: {} }, 'TEAM_BOUNDS')

    state = setupFourPlayers()
    while (state.teams.length > MIN_TEAMS) {
      const empty = state.teams[state.teams.length - 1]
      state = apply(state, {
        type: 'removeTeam',
        payload: { teamId: empty.id },
      })
    }
    expectReject(
      state,
      { type: 'removeTeam', payload: { teamId: state.teams[0].id } },
      'TEAM_BOUNDS',
    )

    const seated = apply(setupFourPlayers(), { type: 'addTeam', payload: {} })
    expectReject(
      seated,
      { type: 'removeTeam', payload: { teamId: seated.teams[0].id } },
      'TEAM_NOT_EMPTY',
    )
  })

  it('rejects unknown teams and players in configuration', () => {
    const state = setupFourPlayers()
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest')
    }
    expectReject(
      state,
      { type: 'pickTeam', payload: { teamId: 'no-such-team' } },
      'TEAM_NOT_FOUND',
    )
    expectReject(
      state,
      {
        type: 'assignTeam',
        payload: { playerId: guest.id, teamId: 'no-such-team' },
      },
      'TEAM_NOT_FOUND',
    )
    expectReject(
      state,
      {
        type: 'assignTeam',
        payload: { playerId: 'no-such-player', teamId: state.teams[0].id },
      },
      'PLAYER_NOT_FOUND',
    )
    expectReject(
      state,
      { type: 'removePlayer', payload: { playerId: 'no-such-player' } },
      'PLAYER_NOT_FOUND',
    )
    expectReject(
      state,
      { type: 'removePlayer', payload: { playerId: state.hostId } },
      'CANNOT_REMOVE_HOST',
    )
    expectReject(
      state,
      { type: 'renameTeam', payload: { teamId: 'no-such-team', name: 'X' } },
      'TEAM_NOT_FOUND',
    )
  })

  it('lets the host remove a guest from the lobby', () => {
    let state = createLocalGame('Host')
    state = apply(state, { type: 'addPlayer', payload: { nickname: 'Guest' } })
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest')
    }
    state = apply(state, {
      type: 'removePlayer',
      payload: { playerId: guest.id },
    })
    expect(state.players.some((player) => player.id === guest.id)).toBe(false)
  })

  it('rejects out-of-bounds lobby settings', () => {
    const state = createLocalGame('Host')
    for (const entriesPerPlayer of [
      MIN_ENTRIES_PER_PLAYER - 1,
      MAX_ENTRIES_PER_PLAYER + 1,
    ]) {
      expectReject(
        state,
        { type: 'updateSettings', payload: { entriesPerPlayer } },
        'SETTINGS_BOUNDS',
      )
    }
    expectReject(
      state,
      {
        type: 'updateSettings',
        payload: { turnDurationSec: MIN_TURN_DURATION_SEC - 1 },
      },
      'SETTINGS_BOUNDS',
    )
    expectReject(
      state,
      {
        type: 'updateSettings',
        payload: { turnDurationSec: MIN_TURN_DURATION_SEC + 7 },
      },
      'SETTINGS_BOUNDS',
    )
  })

  it('rejects submission commands outside submission', () => {
    const configured = setupFourPlayers()
    expectReject(
      configured,
      { type: 'submitEntry', payload: { text: 'too early' } },
      'WRONG_STAGE',
    )
    expectReject(configured, { type: 'startPlay' }, 'WRONG_STAGE')

    const submission = apply(configured, { type: 'lockRoster' })
    expectReject(submission, { type: 'startTurn' }, 'WRONG_STAGE')
    expectReject(submission, { type: 'gotIt' }, 'WRONG_STAGE')
    expectReject(submission, { type: 'penalty' }, 'WRONG_STAGE')
  })

  it('rejects invalid and over-limit entries', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (const text of ['', '   ']) {
      expectReject(
        state,
        { type: 'submitEntry', payload: { text } },
        'ENTRY_INVALID',
      )
    }
    for (let i = 0; i < state.entriesPerPlayer; i++) {
      state = apply(state, {
        type: 'submitEntry',
        payload: { text: `entry ${String(i)}` },
      })
    }
    expectReject(
      state,
      { type: 'submitEntry', payload: { text: 'one more' } },
      'ENTRY_LIMIT',
    )
  })

  it('rejects activatePlayer for unknown seats', () => {
    const state = setupFourPlayers()
    expectReject(
      state,
      { type: 'activatePlayer', payload: { playerId: 'no-such-player' } },
      'PLAYER_NOT_FOUND',
    )
  })

  it('rejects play commands for wrong actor, phase, or hat state', () => {
    let state = reachPlay()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    expectReject(state, { type: 'gotIt' }, 'TURN_NOT_ACTIVE', BASE_NOW)
    expectReject(state, { type: 'penalty' }, 'TURN_NOT_ACTIVE', BASE_NOW)

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: guesser.id } },
      BASE_NOW,
    )
    expectReject(state, { type: 'startTurn' }, 'NOT_DESCRIBER', BASE_NOW)
    expectReject(state, { type: 'gotIt' }, 'NOT_DESCRIBER', BASE_NOW)
    expectReject(state, { type: 'penalty' }, 'NOT_DESCRIBER', BASE_NOW)

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    expectReject(
      state,
      { type: 'startTurn' },
      'TURN_ALREADY_ACTIVE',
      BASE_NOW + 1,
    )

    // Past the Turn deadline: live scoring is rejected; expireTurns owns the close.
    const pastDeadline = (state.deadline ?? BASE_NOW) + 1
    expectReject(state, { type: 'gotIt' }, 'TURN_NOT_ACTIVE', pastDeadline)
    expectReject(state, { type: 'penalty' }, 'TURN_NOT_ACTIVE', pastDeadline)
    expect(state.turnActive).toBe(true)
    expect(state.currentEntry).not.toBeNull()
  })

  it('rejects gotIt after sweepPlay has expired the Turn', () => {
    let state = reachPlay()
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    const pastDeadline = (state.deadline ?? BASE_NOW) + 1
    const swept = sweepPlay(state, pastDeadline)
    expect(swept.changed).toBe(true)
    expectReject(
      swept.state,
      { type: 'gotIt' },
      'TURN_NOT_ACTIVE',
      pastDeadline,
    )
  })

  it('rejects startTurn when the hat is empty', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, { type: 'startPlay' })
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      BASE_NOW,
    )
    expectReject(state, { type: 'startTurn' }, 'HAT_EMPTY', BASE_NOW)
  })

  it('rejects unknown commands', () => {
    const state = createLocalGame('Host')
    expectReject(
      state,
      { type: 'bogus' } as unknown as Parameters<typeof dispatch>[1],
      'WRONG_STAGE',
    )
  })
})

describe('rotation shuffle at Play start (issue 71)', () => {
  // A known permutation so the frozen order is assertable; the engine core defaults to identity.
  const reverseShuffle = <T>(items: T[]): T[] => [...items].reverse()

  function startPlayReversed(state: LocalEngineState): LocalEngineState {
    const result = dispatch(
      state,
      { type: 'startPlay' },
      BASE_NOW,
      reverseShuffle,
    )
    if (!result.ok) {
      throw new Error(result.code)
    }
    return result.state
  }

  function reachTeamsReversed(): LocalEngineState {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (const text of ['a', 'b']) {
      state = apply(state, { type: 'submitEntry', payload: { text } })
    }
    return startPlayReversed(state)
  }

  it("shuffles Team order and each Team's Describer order", () => {
    const state = reachTeamsReversed()
    const [host, b, c, d] = state.players
    const team0 = state.teams[0].id
    const team1 = state.teams[1].id

    // Natural order [team0, team1] with members [host,b] and [c,d] reverses to:
    expect(state.teamOrder).toEqual([team1, team0])
    expect(state.memberOrder[team0]).toEqual([b.id, host.id])
    expect(state.memberOrder[team1]).toEqual([d.id, c.id])
    // Order is a permutation of all units/members.
    expect([...state.teamOrder].sort()).toEqual([team0, team1].sort())
    // Opening Turn: first unit is team1, first Describer is that Team's first member.
    expect(state.teamOrder[state.activeTeamIdx]).toBe(team1)
    expect(state.describerId).toBe(d.id)
  })

  it('freezes the shuffled order stably across all three Rounds', () => {
    let state = reachTeamsReversed()
    const [host, b, c, d] = state.players
    const team0 = state.teams[0].id
    const team1 = state.teams[1].id
    const frozenTeamOrder = [...state.teamOrder]
    const frozenMember0 = [...state.memberOrder[team0]]
    const frozenMember1 = [...state.memberOrder[team1]]

    // Each Round is one Describer's Turn (drains the 2-Entry Hat); pointers carry forward through
    // the frozen order: team1(d) -> team0(b) -> team1(c).
    const expectedDescribers = [d.id, b.id, c.id]
    let now = BASE_NOW
    for (let round = 1; round <= 3; round++) {
      expect(state.teamOrder).toEqual(frozenTeamOrder)
      expect(state.memberOrder[team0]).toEqual(frozenMember0)
      expect(state.memberOrder[team1]).toEqual(frozenMember1)
      expect(state.describerId).toBe(expectedDescribers[round - 1])

      // Timeout-path Round end so the rotation advances to the next unit each Round (a mid-Turn
      // Hat exhaustion would carry over to the same unit — issue 75, ADR 0016).
      state = reachRoundIntermission(state, '', now)
      if (round < 3) {
        state = advanceIntermissions(
          state,
          (state.intermissionUntil ?? 0) + 1000,
        ).state
        now += 20_000
      }
    }

    expect(state.stage).toBe('finished')
    // team1 described in Rounds 1 and 3 (+2 each), team0 in Round 2 (+2).
    expect(state.scores[team1]).toBe(4)
    expect(state.scores[team0]).toBe(2)
    // host is unused in the intentionally-reduced play-through above.
    expect(host.id).toBeTruthy()
  })

  it('shuffles Player order in Free-for-all', () => {
    let state = setupThreeFFAPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (const text of ['a', 'b']) {
      state = apply(state, { type: 'submitEntry', payload: { text } })
    }
    state = startPlayReversed(state)
    const [host, theo, iris] = state.players

    expect(state.teamOrder).toEqual([iris.id, theo.id, host.id])
    expect([...state.teamOrder].sort()).toEqual(
      [host.id, theo.id, iris.id].sort(),
    )
    // FFA has no within-unit Describer order: the active Player is the Describer.
    expect(state.memberOrder).toEqual({})
    expect(state.describerId).toBe(iris.id)
  })

  it('resolves a Describer after reloading a Teams game persisted before memberOrder', () => {
    // A Teams game persisted mid-Play before the issue-71 shuffle landed has teamOrder but no
    // memberOrder; on reload it restores as {}. Without a roster fallback in readyNextDescriber
    // the next Turn resolves no Describer and the game hangs on a held Turn.
    let state = reachPlay()
    const [, , c] = state.players
    const legacy = toPersisted(state)
    delete legacy.memberOrder
    state = fromPersisted(legacy)
    expect(state.memberOrder).toEqual({})

    // End Round 1 via the timeout path and auto-advance into Round 2, where the next unit's
    // Describer must resolve from roster order despite the missing memberOrder (a mid-Turn Hat
    // exhaustion would carry over to the same unit — issue 75, ADR 0016).
    state = reachRoundIntermission(state, '', BASE_NOW)
    state = advanceIntermissions(
      state,
      (state.intermissionUntil ?? 0) + 1000,
    ).state

    expect(state.stage).toBe('play')
    expect(state.round).toBe(2)
    // Round 2 resumes on the next unit (team1); its Describer resolves via the roster fallback.
    expect(state.describerId).toBe(c.id)
  })
})

describe('developer mode (issue 78)', () => {
  const DEV_NOW = Date.parse('2026-06-24T12:00:00Z')

  function totalScore(state: LocalEngineState): number {
    return Object.values(state.scores).reduce((sum, value) => sum + value, 0)
  }

  function startTurnAsDescriber(state: LocalEngineState): LocalEngineState {
    const activated = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      DEV_NOW,
    )
    return apply(activated, { type: 'startTurn' }, DEV_NOW)
  }

  it('devSkipTimer ends the Turn into a timeout recap like a real expiry', () => {
    let state = startTurnAsDescriber(reachPlay(['a', 'b', 'c']))
    expect(state.currentEntry).not.toBeNull()

    state = apply(state, { type: 'devSkipTimer' }, DEV_NOW)

    expect(state.turnActive).toBe(false)
    expect(state.inRecap).toBe(true)
    expect(state.recapReason).toBe('timeout')
    expect(state.turnLog).toHaveLength(1)
    expect(state.turnLog[0].outcome).toBe('missed')
  })

  it('devSkipTimer rejects when no Turn is in progress', () => {
    expectReject(reachPlay(), { type: 'devSkipTimer' }, 'TURN_NOT_ACTIVE')
  })

  it('devJumpToRound advances a Round, carries Scores, and refills the Hat', () => {
    let state = startTurnAsDescriber(reachPlay(['a', 'b', 'c']))
    state = apply(state, { type: 'gotIt' }, DEV_NOW)
    const scoreBefore = totalScore(state)
    expect(scoreBefore).toBe(1)

    state = apply(state, { type: 'devJumpToRound' }, DEV_NOW)

    expect(state.round).toBe(2)
    expect(state.hat).toHaveLength(3)
    expect(totalScore(state)).toBe(scoreBefore)
    expect(state.roundScores).toHaveLength(2)
    expect(state.currentEntry).toBeNull()
    expect(state.turnActive).toBe(false)
  })

  it('devJumpToRound clears Penalty hold and draw restrictions', () => {
    let state = startTurnAsDescriber(reachPlay(['a', 'b', 'c'], 'hard'))
    state = apply(state, { type: 'penalty' }, DEV_NOW)
    expect(state.penaltyHold.length).toBeGreaterThan(0)

    state = apply(state, { type: 'devJumpToRound' }, DEV_NOW)

    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(3)
  })

  it('devJumpToRound is rejected on the final Round', () => {
    const state = { ...reachPlay(), round: 3 }
    expectReject(state, { type: 'devJumpToRound' }, 'DEV_AT_FINAL_ROUND')
  })

  it('devJumpToFinished ends the Game with Scores intact', () => {
    let state = startTurnAsDescriber(reachPlay(['a', 'b', 'c']))
    state = apply(state, { type: 'gotIt' }, DEV_NOW)

    state = apply(state, { type: 'devJumpToFinished' }, DEV_NOW)

    expect(state.stage).toBe('finished')
    expect(totalScore(state)).toBe(1)
  })

  it('devJumpToFinished is rejected outside Play', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    expectReject(state, { type: 'devJumpToFinished' }, 'WRONG_STAGE')
  })

  it('devFillEntries tops up only missing Entries during Submission', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    // The active seat types one real Entry; every other seat has none.
    state = apply(state, { type: 'submitEntry', payload: { text: 'real' } })

    state = apply(state, { type: 'devFillEntries' })

    const perPlayer = state.entriesPerPlayer
    for (const player of state.players) {
      expect(state.submissions[player.id]).toHaveLength(perPlayer)
    }
    // The real Entry is preserved (fill appends, never overwrites).
    expect(state.submissions[state.activePlayerId][0].text).toBe('real')
  })

  it('devFillEntries is rejected outside Submission', () => {
    expectReject(reachPlay(), { type: 'devFillEntries' }, 'WRONG_STAGE')
  })
})

describe('localEngine fun-stats telemetry (issues 79, 80)', () => {
  function startedTurn(
    state: LocalEngineState,
    now = BASE_NOW,
  ): LocalEngineState {
    const s = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      now,
    )
    return apply(s, { type: 'startTurn' }, now)
  }

  it('records per-Entry guess intervals and Describer awards at confirm', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд']))
    const describer = state.describerId
    const first = state.currentEntry?.text ?? ''
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 700)
    const second = state.currentEntry?.text ?? ''
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 3000)
    // The Hat emptied mid-Turn → recap; the fold happens on confirm.
    state = confirmRecap(state, BASE_NOW + 3000)

    expect(state.telemetry.entries[first]).toMatchObject({
      guessCount: 1,
      sumGuessMs: 700,
      fastestGuessMs: 700,
      slowestGuessMs: 700,
    })
    // Second Entry was drawn at +700 and guessed at +3000 → 2300ms in hand.
    expect(state.telemetry.entries[second].sumGuessMs).toBe(2300)
    expect(state.telemetry.describers[describer]).toMatchObject({
      gotCount: 2,
      turnsDescribed: 1,
    })
  })

  it('folds the CONFIRMED outcome, not the live one (missed → got correction)', () => {
    let state = startedTurn(reachPlay(['only']))
    const describer = state.describerId
    const entryId = state.currentEntry?.id ?? ''
    // Time out with the Entry in hand → an editable missed recap row.
    const timeout = (state.deadline ?? BASE_NOW) + 1000
    state = expireTurns(state, timeout).state
    state = apply(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId, outcome: 'got' }] },
      },
      timeout,
    )
    state = apply(state, { type: 'confirmTurnRecap' }, timeout)

    expect(state.telemetry.entries.only.guessCount).toBe(1)
    expect(state.telemetry.describers[describer]).toMatchObject({
      gotCount: 1,
      sumGotMs: 61000,
    })
  })

  it('excludes a penalized (held) Entry from the guess metrics', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд'], 'hard'))
    const penalized = state.currentEntry?.text ?? ''
    state = apply(state, { type: 'penalty' }, BASE_NOW + 900)
    // End the Turn; the other Entry times out as a missed row.
    const timeout = (state.deadline ?? BASE_NOW) + 1000
    state = expireTurns(state, timeout).state
    state = apply(state, { type: 'confirmTurnRecap' }, timeout)

    expect(state.telemetry.entries[penalized]).toMatchObject({
      guessCount: 0,
      drawCount: 1,
    })
  })

  it('counts Easy discards live in the Describer Butterfingers tally', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд'])) // Easy default
    const describer = state.describerId
    // Two discards: the Entry returns to the Hat and is redrawable, each fumble counting once.
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 2000)
    expect(state.telemetry.describers[describer].penaltyCount).toBe(2)
  })

  it('folds a Hard penalty into Butterfingers and drops one reverted to Got it', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд'], 'hard'))
    const describer = state.describerId
    const penalizedId = state.currentEntry?.id ?? ''
    state = apply(state, { type: 'penalty' }, BASE_NOW + 900)
    const timeout = (state.deadline ?? BASE_NOW) + 1000
    state = expireTurns(state, timeout).state
    // Confirm as-is: the Hard penalty folds into the fumble tally.
    const folded = apply(state, { type: 'confirmTurnRecap' }, timeout)
    expect(folded.telemetry.describers[describer].penaltyCount).toBe(1)

    // Reverting the penalty to Got it before confirm drops the fumble (folds from the CONFIRMED log).
    const reverted = apply(
      apply(
        state,
        {
          type: 'reviseTurnOutcome',
          payload: { revisions: [{ entryId: penalizedId, outcome: 'got' }] },
        },
        timeout,
      ),
      { type: 'confirmTurnRecap' },
      timeout,
    )
    expect(reverted.telemetry.describers[describer].penaltyCount).toBe(0)
  })

  it('builds the new player awards (Word Machine, Lightning Guesser, Butterfingers)', () => {
    const base = reachPlay(['a', 'b'])
    const [p0, p1] = base.players
    // p0: most words (3) + fastest guesser (avg 500ms); p1: most fumbles (3).
    const state: LocalEngineState = {
      ...base,
      telemetry: {
        entries: {},
        describers: {
          [p0.id]: {
            gotCount: 3,
            turnsDescribed: 1,
            sumGotMs: 3000,
            guessedCount: 2,
            sumGuessedMs: 1000,
            penaltyCount: 0,
            minGotRemainingMs: 0,
          },
          [p1.id]: {
            gotCount: 1,
            turnsDescribed: 2,
            sumGotMs: 5000,
            guessedCount: 1,
            sumGuessedMs: 4000,
            penaltyCount: 3,
            minGotRemainingMs: 0,
          },
        },
      },
    }
    const callouts = buildGameStats(state)?.callouts ?? []
    const byCode = Object.fromEntries(callouts.map((c) => [c.code, c]))
    expect(byCode.wordMachine.subjects[0]).toMatchObject({
      kind: 'player',
      playerId: p0.id,
    })
    expect(byCode.wordMachine.value).toBe(3)
    expect(byCode.lightningGuesser.subjects[0]).toMatchObject({
      playerId: p0.id,
    })
    expect(byCode.lightningGuesser.value).toBe(500)
    expect(byCode.butterfingers.subjects[0]).toMatchObject({
      playerId: p1.id,
    })
    expect(byCode.butterfingers.value).toBe(3)
  })

  it('builds Clutch (min remaining) and Tough Cookie (most attempts)', () => {
    const base = reachPlay(['a', 'b', 'c'])
    const [p0, p1] = base.players
    const entry = (drawCount: number) => ({
      sumGuessMs: 0,
      guessCount: 0,
      drawCount,
      fastestGuessMs: null,
      slowestGuessMs: null,
      unguessedEnd: 0,
    })
    const describer = (gotCount: number, minGotRemainingMs: number) => ({
      gotCount,
      turnsDescribed: 1,
      sumGotMs: 0,
      guessedCount: 0,
      sumGuessedMs: 0,
      penaltyCount: 0,
      minGotRemainingMs,
    })
    const state: LocalEngineState = {
      ...base,
      telemetry: {
        entries: { a: entry(3), b: entry(5), c: entry(4) },
        describers: {
          [p0.id]: describer(3, 500), // clutchest buzzer-beater
          [p1.id]: describer(2, 4000),
        },
      },
    }
    const callouts = buildGameStats(state)?.callouts ?? []
    const byCode = Object.fromEntries(callouts.map((c) => [c.code, c]))
    expect(byCode.clutch.subjects[0]).toMatchObject({ playerId: p0.id })
    expect(byCode.clutch.value).toBe(500)
    expect(byCode.toughCookie.subjects[0]).toMatchObject({
      kind: 'entry',
      text: 'b',
    })
    expect(byCode.toughCookie.value).toBe(5)
  })

  it('captures the least remaining clock at a live Got it for Clutch', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд']))
    const describer = state.describerId
    const deadline = state.deadline ?? 0
    // Looser got first (more time left), then the tighter one empties the Hat into recap.
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 500)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 3000)
    const confirmed = apply(
      state,
      { type: 'confirmTurnRecap' },
      BASE_NOW + 3000,
    )
    expect(confirmed.telemetry.describers[describer].minGotRemainingMs).toBe(
      deadline - (BASE_NOW + 3000),
    )
  })

  it('surfaces stats on the Finished snapshot', () => {
    let state = reachPlay(['космодром', 'бутерброд'])
    let now = BASE_NOW
    for (let round = 1; round <= 3; round++) {
      state = reachRoundIntermission(state, '', now)
      if (round < 3) {
        state = advanceIntermissions(
          state,
          (state.intermissionUntil ?? 0) + 1000,
        ).state
        now += 20_000
      }
    }
    expect(state.stage).toBe('finished')
    const snapshot = toSnapshot(state, state.hostId)
    expect(snapshot.stats?.callouts.length).toBeGreaterThan(0)
    // Best Describer is a per-Player award and resolves against the roster.
    const best = snapshot.stats?.callouts.find(
      (c) => c.code === 'bestDescriber',
    )
    expect(best?.subjects[0].kind).toBe('player')
  })

  it('omits stats before the Finished stage (secrecy boundary)', () => {
    const state = startedTurn(reachPlay(['космодром']))
    const snapshot = toSnapshot(state, state.describerId)
    expect(snapshot.stats).toBeUndefined()
  })

  it('round-trips telemetry through persistence and defaults old payloads to empty', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд']))
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 500)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1500)
    state = confirmRecap(state, BASE_NOW + 1500)

    const restored = fromPersisted(toPersisted(state))
    expect(restored.telemetry).toEqual(state.telemetry)

    // A pre-telemetry persisted payload upcasts to empty maps, not undefined.
    const legacy = { ...toPersisted(state) }
    delete (legacy as { telemetry?: unknown }).telemetry
    const upcast = fromPersisted(legacy)
    expect(upcast.telemetry).toEqual({ entries: {}, describers: {} })
  })
})
