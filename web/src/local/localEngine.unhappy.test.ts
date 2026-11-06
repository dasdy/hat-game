import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TEAMS,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
  MIN_TURN_DURATION_SEC,
  MAX_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from '../game/lobbyBounds'
import { createLocalGame, dispatch } from './localEngine'
import { sweepPlay } from './localTurnClock'
import {
  fakeLocalStorage,
  apply,
  expectReject,
  setupFourPlayers,
  reachPlay,
  BASE_NOW,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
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
    // Each Round is validated on its own, and a partial set is rejected (issue 85).
    for (const turnDurationsSec of [
      [MIN_TURN_DURATION_SEC - 1, 60, 60],
      [60, MIN_TURN_DURATION_SEC + 7, 60],
      [60, 60, MAX_TURN_DURATION_SEC + TURN_DURATION_STEP_SEC],
      [60, 60],
      [60, 60, 60, 60],
      60,
    ]) {
      expectReject(
        state,
        { type: 'updateSettings', payload: { turnDurationsSec } },
        'SETTINGS_BOUNDS',
      )
    }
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
