import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LocalEngineState } from './localEngine'
import {
  fakeLocalStorage,
  apply,
  expectReject,
  setupFourPlayers,
  reachPlay,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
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
