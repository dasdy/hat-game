import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createLocalGame,
  expireTurns,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import {
  fakeLocalStorage,
  apply,
  expectReject,
  confirmRecap,
  reachPlay,
  BASE_NOW,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localEngine play', () => {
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
      BASE_NOW + state.turnDurationsSec[0] * 1000 + 3000,
    ).state
    expect(state.turnScore).toBe(0)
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

    const timeout = BASE_NOW + state.turnDurationsSec[0] * 1000 + 2000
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
      deadline: BASE_NOW + state.turnDurationsSec[0] * 1000,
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
      deadline: BASE_NOW + state.turnDurationsSec[0] * 1000,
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
    expect(state.carryRemainingMs).toBe(state.turnDurationsSec[0] * 1000 - 2000)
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
