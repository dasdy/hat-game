import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  advanceIntermissions,
  dispatch,
  expireTurns,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import {
  fakeLocalStorage,
  apply,
  confirmRecap,
  setupThreeFFAPlayers,
  reachThreePlayerFFAPlay,
  reachFFAPlay,
  BASE_NOW,
  reachRoundIntermission,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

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
    const timeout = BASE_NOW + state.turnDurationsSec[0] * 1000 + 1000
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
})
