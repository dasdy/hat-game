// Hat pool management (ADR 0009, 0018).
// Owns: removing the drawn entry into the describer's hand and merging the penalty
// hold back into the Hat once a turn closes. A penalized Entry sits in the Penalty
// hold (outside the Hat) for the current Turn and re-enters unrestricted (ADR 0018),
// so any Entry in the Hat is drawable — there is no per-entry draw restriction.

import type { LocalEngineState } from './types'
import { shuffle } from './util'

/**
 * Draw the next entry into the describer's hand, or clear the hand if the Hat is
 * empty. Stamps drawnAt with the draw time so the in-hand interval can be measured
 * at the outcome (fun-stats telemetry, issues 79, 80); clears it when the hand goes
 * empty.
 */
export function drawEntry(
  state: LocalEngineState,
  now: number,
): LocalEngineState {
  if (state.hat.length === 0) {
    return { ...state, currentEntry: null, drawnAt: null }
  }
  const [entry, ...hat] = state.hat
  return { ...state, hat, currentEntry: entry, drawnAt: now }
}

/**
 * How long (ms) the current in-hand Entry has been in hand, for fun-stats telemetry (issues 79,
 * 80). 0 when drawnAt is unset or the interval is non-positive. Mirrors Go `Game.inHandMs`.
 */
export function inHandMs(state: LocalEngineState, now: number): number {
  if (state.drawnAt == null) {
    return 0
  }
  return Math.max(0, now - state.drawnAt)
}

/** Fold any penalty-held entries back into the Hat (shuffled) at turn close. */
export function mergePenaltyHold(state: LocalEngineState): LocalEngineState {
  if (state.penaltyHold.length === 0) {
    return state
  }
  return {
    ...state,
    hat: shuffle([...state.hat, ...state.penaltyHold]),
    penaltyHold: [],
  }
}
