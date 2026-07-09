// Stage/turn/round transitions and the clock-driven advances (ADR 0006, 0009, 0010).
// Owns: resolving what happens after an entry leaves the hand (draw next or close
// the Turn into recap), refilling the Hat for the next round, finishing the game,
// and the two clock hooks the local turn clock calls (expireTurns on timeout,
// advanceIntermissions when an intermission elapses). Also owns handoffSafe (ADR
// 0007): whether the shared device may hand off now.
//
// ADR 0006/0010: a closed Turn enters a client-owned `recap` phase (issue 76);
// rotation advances only on the Describer's confirm (playCommands.handleConfirm
// TurnRecap). The pending boundary computed here says what confirm then does.

import type { LocalEngineState, RecapPendingBoundary } from './types'
import { TOTAL_ROUNDS } from './types'
import { drawEntry, inHandMs } from './hat'
import { enterRecap, missedRow } from './recap'
import { randomId, shuffle } from './util'
import { endTurn, zeroScores } from './rotation'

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

export type EntryBoundary = 'continue' | 'enterRecap'

/**
 * Classify the pending boundary when the active unit can no longer draw: rotate
 * to the next unit within the Round (`turnEnded` — entries remain, held or
 * restricted), open a scoreboard intermission (`roundEnded`), or finish the Game
 * (`finished`). The Penalty hold has not merged yet, so held Entries count as
 * remaining. Confirm re-evaluates once the hold merges (revisions may reopen it).
 */
export function pendingBoundary(state: LocalEngineState): RecapPendingBoundary {
  if (state.penaltyHold.length > 0 || state.hat.length > 0) {
    return 'turnEnded'
  }
  if (state.round >= TOTAL_ROUNDS) {
    return 'finished'
  }
  return 'roundEnded'
}

/**
 * After an entry leaves the describer's hand, either draw the next drawable
 * Entry and continue the Turn, or — when nothing remains for this unit to draw —
 * close the Turn into recap (rotation waits for the Describer's confirm, ADR
 * 0010). The in-hand outcome has already been appended to the turn log by the
 * caller.
 */
export function resolveEntryOutcome(
  state: LocalEngineState,
  now: number,
): {
  state: LocalEngineState
  boundary: EntryBoundary
} {
  const drawn = drawEntry(state, now)
  if (drawn.currentEntry != null) {
    return { state: drawn, boundary: 'continue' }
  }
  // Drawable-empty — enter recap immediately (reason: the Hat is empty for this unit). `now`
  // lets enterRecap capture the leftover Turn time for a possible Round carry-over (issue 75).
  return {
    state: enterRecap(drawn, 'hatEmpty', pendingBoundary(drawn), now),
    boundary: 'enterRecap',
  }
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
 * Clock hook: when an active turn's deadline has passed, log the in-hand Entry
 * as missed and close the Turn into recap (ADR 0010). The Entry is not returned
 * to the Hat here (issue 68): the Describer may reclassify it in recap (the
 * Guessers may have called it out right as the clock hit zero), so confirm is the
 * single authority that credits it or returns it to the Hat (no skip, no steal —
 * returnMissedEntriesToHat), mirroring neutral. Rotation waits for the Describer's
 * confirm; there is no server auto-confirm locally (ADR 0006), so the no-progress
 * reaper backstops a recap left open.
 */
export function expireTurns(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; changed: boolean } {
  if (
    state.stage !== 'play' ||
    state.intermissionUntil != null ||
    state.inRecap ||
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
      turnLog: [
        ...next.turnLog,
        missedRow(next.currentEntry, inHandMs(state, now)),
      ],
    }
  }
  next = enterRecap(next, 'timeout', pendingBoundary(next), now)
  return {
    state: { ...next, lastProgressAt: now },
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
