// Stage/turn/round transitions and the clock-driven advances (ADR 0006, 0009, 0010).
// Owns: resolving what happens after an entry leaves the hand (draw next, end
// turn, end round into intermission, or finish), refilling the Hat for the next
// round, finishing the game, and the two clock hooks the local turn clock calls
// (expireTurns on timeout, advanceIntermissions when an intermission elapses).
// Also owns handoffSafe (ADR 0007): whether the shared device may hand off now.
//
// ADR 0006/0010 gap: no Turn recap. A closed Turn advances rotation immediately
// via `turnEnded`; there is no recap confirm/edit step (that is online-only).

import type { LocalEngineState } from './types'
import { TOTAL_ROUNDS } from './types'
import { drawEntry, mergePenaltyHold } from './hat'
import { endTurn, zeroScores } from './rotation'
import { randomId, shuffle } from './util'

/** Whether the shared device may hand off to another seat right now (ADR 0007). */
export function handoffSafe(state: LocalEngineState): boolean {
  if (state.stage === 'configuration' || state.stage === 'submission') {
    return true
  }
  if (state.stage === 'finished') {
    return true
  }
  return !state.turnActive
}

export function finishState(state: LocalEngineState): LocalEngineState {
  return {
    ...state,
    stage: 'finished',
    turnActive: false,
    currentEntry: null,
    describerId: '',
    deadline: null,
    intermissionUntil: null,
  }
}

export type GotItBoundary = 'continue' | 'turnEnded' | 'roundEnded' | 'finished'

/**
 * After an entry leaves the describer's hand, decide the next boundary: draw the
 * next entry and continue, end the turn (drawable-empty but entries remain), end
 * the round into an intermission, or finish the game after the final round.
 */
export function resolveEntryOutcome(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; boundary: GotItBoundary } {
  let next = drawEntry(state)
  if (next.currentEntry != null) {
    return { state: next, boundary: 'continue' }
  }
  // Drawable-empty — no in-hand Entry and nothing this unit may draw.
  if (next.penaltyHold.length > 0 || next.hat.length > 0) {
    next = endTurn(mergePenaltyHold(next))
    return {
      state: { ...next, turnPenaltyCount: 0, turnScore: 0 },
      boundary: 'turnEnded',
    }
  }
  if (next.round >= TOTAL_ROUNDS) {
    next = mergePenaltyHold(next)
    return { state: finishState(next), boundary: 'finished' }
  }
  next = mergePenaltyHold(next)
  next = {
    ...next,
    turnActive: false,
    deadline: null,
    intermissionUntil: now + next.intermissionDurationSec * 1000,
    turnPenaltyCount: 0,
    turnScore: 0,
  }
  return { state: next, boundary: 'roundEnded' }
}

/** Advance rotation, bump the round, and refill the Hat from sealed entries. */
export function startNextRound(state: LocalEngineState): LocalEngineState {
  let next = endTurn(state)
  next = {
    ...next,
    round: next.round + 1,
    roundScores: [...next.roundScores, zeroScores(next)],
    hat: shuffle([...next.sealedEntries]).map((entry) => ({
      id: randomId(),
      text: entry.text,
      ...(entry.restrictedFromUnitId
        ? { restrictedFromUnitId: entry.restrictedFromUnitId }
        : {}),
    })),
    intermissionUntil: null,
  }
  return next
}

/**
 * Clock hook: when an active turn's deadline has passed, return the in-hand
 * Entry to the Hat and end the turn (no skip, no steal — the timeout returns
 * the Entry to the Hat, ADR / CLAUDE non-obvious rules).
 */
export function expireTurns(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; changed: boolean } {
  if (
    state.stage !== 'play' ||
    state.intermissionUntil != null ||
    !state.turnActive ||
    state.deadline == null ||
    now <= state.deadline
  ) {
    return { state, changed: false }
  }
  let next = state
  if (next.currentEntry != null) {
    next = {
      ...next,
      hat: [...next.hat, next.currentEntry],
    }
  }
  next = endTurn(mergePenaltyHold(next))
  return {
    state: { ...next, lastProgressAt: now, turnPenaltyCount: 0, turnScore: 0 },
    changed: true,
  }
}

/** Clock hook: when the scoreboard intermission elapses, start the next round. */
export function advanceIntermissions(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; changed: boolean } {
  if (
    state.stage !== 'play' ||
    state.intermissionUntil == null ||
    now <= state.intermissionUntil
  ) {
    return { state, changed: false }
  }
  const next = startNextRound(state)
  return { state: { ...next, lastProgressAt: now }, changed: true }
}
