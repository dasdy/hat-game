import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { clearLocalGame, readLocalGame } from './localGameStorage'
import { readResumableLocalGame } from './readResumableLocalGame'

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
): LocalEngineState {
  let state = setupFourPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return apply(state, { type: 'startPlay' })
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
): LocalEngineState {
  let state = setupThreeFFAPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return apply(state, { type: 'startPlay' })
}

function reachFFAPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
): LocalEngineState {
  let state = setupFFAPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return apply(state, { type: 'startPlay' })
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

    expect(state.describerId).toBe(p1.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(state.teamTurns[teamA]).toBe(1)
  })

  it('returns the in-hand entry to the hat on turn timeout', () => {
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

    state = expireTurns(
      state,
      BASE_NOW + state.turnDurationSec * 1000 + 1000,
    ).state
    expect(state.hat).toHaveLength(2)
    expect(state.turnActive).toBe(false)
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

  it('ends the round when the hat empties mid-turn and auto-advances after intermission', () => {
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
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    expect(state.intermissionUntil).not.toBeNull()
    expect(state.round).toBe(1)
    expect(state.scores[teamA]).toBe(2)

    const beforeAdvance = advanceIntermissions(state, BASE_NOW)
    expect(beforeAdvance.changed).toBe(false)

    state = advanceIntermissions(
      state,
      (state.intermissionUntil ?? 0) + 1000,
    ).state
    expect(state.round).toBe(2)
    expect(state.hat).toHaveLength(2)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('skips intermission when startNextRound is sent early', () => {
    let state = reachPlay()
    const teamB = state.teams[1].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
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

    for (let round = 1; round <= 3; round++) {
      const describer = state.describerId
      state = apply(
        state,
        { type: 'activatePlayer', payload: { playerId: describer } },
        now,
      )
      state = apply(state, { type: 'startTurn' }, now)
      state = apply(state, { type: 'gotIt' }, now + 1000)
      state = apply(state, { type: 'gotIt' }, now + 2000)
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
    let state = reachPlay()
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
    let state = reachPlay(['one', 'two', 'three'])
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

  it('merges penalty hold back into the hat when the turn ends', () => {
    let state = reachPlay()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.penaltyHold).toHaveLength(1)

    state = expireTurns(
      state,
      BASE_NOW + state.turnDurationSec * 1000 + 2000,
    ).state
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(2)
    expect(state.turnPenaltyCount).toBe(0)
  })

  it('ends turn immediately when hat is empty and only penalties remain', () => {
    let state = reachPlay(['only'])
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

    expect(state.turnActive).toBe(false)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(1)
    expect(state.scores[teamA]).toBe(-1)
    expect(state.turnPenaltyCount).toBe(0)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('ends turn after got it on last entry when penalty hold remains', () => {
    let state = reachPlay(['first', 'second'])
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
    expect(state.turnActive).toBe(false)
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
    state = expireTurns(
      state,
      BASE_NOW + state.turnDurationSec * 1000 + 1000,
    ).state
    expect(state.describerId).toBe(p1.id)
    expect(state.hat).toHaveLength(2)
  })

  it('resumes FFA rotation at the next player after round boundary', () => {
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
    expect(state.intermissionUntil).not.toBeNull()
    state = advanceIntermissions(
      state,
      (state.intermissionUntil ?? 0) + 1000,
    ).state
    expect(state.round).toBe(2)
    expect(state.describerId).toBe(p1.id)
  })

  it('finishes FFA games with player-ranked scoreboards', () => {
    let state = reachFFAPlay(['a', 'b'])
    const [host, guest] = state.players
    let now = BASE_NOW

    for (let round = 1; round <= 3; round++) {
      const describer = state.describerId
      state = apply(
        state,
        { type: 'activatePlayer', payload: { playerId: describer } },
        now,
      )
      state = apply(state, { type: 'startTurn' }, now)
      const guesser = state.players.find((player) => player.id !== describer)
      if (!guesser) {
        throw new Error('expected guesser')
      }
      state = apply(
        state,
        { type: 'gotIt', payload: { guesserId: guesser.id } },
        now + 1000,
      )
      state = apply(
        state,
        { type: 'gotIt', payload: { guesserId: guesser.id } },
        now + 2000,
      )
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
