// Turn recap: the provisional turn log and its scoring authority (ADR 0010).
// Owns: entering/clearing the recap phase, the per-Entry log builders, and the
// pure recompute passes that turn a (possibly revised) log back into Scores and
// the Penalty hold on confirm. Mirrors the online engine in server/play_recap.go
// — both engines must stay in parity on recap scoring/hat effects (issue 76).
//
// ADR 0006 difference from online: the client owns the clock, so recap carries
// no server auto-confirm deadline; it waits for the Describer's confirm and the
// no-progress reaper is the backstop.
//
// ADR 0002: Entry `text` lives in the log for the Describer's recap review only;
// view.ts scopes it to the Describer and never leaks it to another seat.

import type { TurnLogEntryWire, TurnOutcome } from '../../game/protocol'
import { activeTeamId } from './rotation'
import { syncSealedRestriction } from './hat'
import { SCORING, playerById } from './scoring'
import type {
  HatEntry,
  LocalEngineState,
  RecapPendingBoundary,
  TurnLogEntry,
} from './types'

/**
 * Stop the Turn clock and enter recap until the Describer confirms (ADR 0010). When the Hat
 * emptied while the clock still ran (reason hatEmpty), capture the leftover time so a Round
 * carry-over can resume the same unit with only that time (issue 75, ADR 0016); a timeout leaves
 * none. Confirm keeps this value only if it settles on a carry-over.
 */
export function enterRecap(
  state: LocalEngineState,
  reason: 'timeout' | 'hatEmpty',
  pending: RecapPendingBoundary,
  now: number,
): LocalEngineState {
  const carryRemainingMs =
    reason === 'hatEmpty' && state.deadline != null
      ? Math.max(0, state.deadline - now)
      : 0
  return {
    ...state,
    turnActive: false,
    currentEntry: null,
    deadline: null,
    inRecap: true,
    recapReason: reason,
    recapPendingBoundary: pending,
    carryRemainingMs,
  }
}

/** Reset the recap/turn-log fields once a Turn fully closes (confirm or next Start). */
export function clearRecapFields(state: LocalEngineState): LocalEngineState {
  return {
    ...state,
    inRecap: false,
    recapReason: null,
    recapPendingBoundary: null,
    turnLog: [],
    scoresAtTurnStart: null,
    roundScoresAtTurnStart: null,
  }
}

// The inHandMs argument is the interval the Entry spent in hand for this draw (fun-stats telemetry,
// issues 79, 80); it rides the log row so the confirm-time fold reads it against the confirmed
// outcome (view.ts scopes text but never surfaces inHandMs).

/** A "Got it" row (Describer conveyed the Entry); guesserId is only meaningful in FFA. */
export function gotRow(
  entry: HatEntry,
  guesserId: string,
  inHandMs: number,
): TurnLogEntry {
  return {
    entryId: entry.id,
    text: entry.text,
    outcome: 'got',
    inHandMs,
    ...(guesserId ? { guesserId } : {}),
  }
}

/** A "Penalty" row: the Entry is held out of the Hat until the Turn closes (ADR 0009). */
export function penaltyRow(entry: HatEntry, inHandMs: number): TurnLogEntry {
  return { entryId: entry.id, text: entry.text, outcome: 'penalty', inHandMs }
}

/**
 * A "Missed" row: the in-hand Entry at Turn timeout (issue 68). Editable in recap
 * (the Describer may mark it Got it / neutral / Hard Penalty); left as missed, the
 * Entry returns to the Hat on confirm (no steal).
 */
export function missedRow(entry: HatEntry, inHandMs: number): TurnLogEntry {
  return { entryId: entry.id, text: entry.text, outcome: 'missed', inHandMs }
}

/** Net Score earned this Turn per the current log (FFA aggregate: +2 Describer / +1 Guesser). */
export function turnScoreFromLog(state: LocalEngineState): number {
  let score = 0
  for (const row of state.turnLog) {
    if (row.outcome === 'got') {
      if (state.playFormat !== 'freeForAll') {
        score += SCORING.teamGotIt
      } else {
        score += SCORING.ffaDescriber
        if (row.guesserId && row.guesserId !== state.describerId) {
          score += SCORING.ffaGuesser
        }
      }
    } else if (row.outcome === 'penalty') {
      score += SCORING.penalty
    }
  }
  return score
}

/**
 * Text of the Entries guessed this Turn (issue 73), in order. Public — a guessed Entry is no
 * longer secret (ADR 0002); this never includes Hat, in-hand, or penalized/missed Entries, and it
 * resets with the Turn log each Turn. Mirrors the online `turnGuessedForSnapshot` (server/snapshot.go).
 */
export function turnGuessedTexts(state: LocalEngineState): string[] {
  return state.turnLog
    .filter((row) => row.outcome === 'got')
    .map((row) => row.text)
}

/** How many Entries head back to the Hat (penalized, missed, or neutral) when the Turn closes. */
export function wordsReturningFromLog(state: LocalEngineState): number {
  return state.turnLog.filter(
    (row) =>
      row.outcome === 'penalty' ||
      row.outcome === 'missed' ||
      row.outcome === 'neutral',
  ).length
}

/** The Describer-scoped recap log for the wire (text included; scoped by view.ts, ADR 0002). */
export function turnLogWire(state: LocalEngineState): TurnLogEntryWire[] {
  return state.turnLog.map((row) => ({
    entryId: row.entryId,
    text: row.text,
    outcome: row.outcome,
    ...(row.guesserId ? { guesserId: row.guesserId } : {}),
  }))
}

/** Locate an Entry's full record (for rebuilding the Penalty hold) across every pool. */
export function findSealedEntry(
  state: LocalEngineState,
  entryId: string,
): HatEntry {
  const pools = [state.sealedEntries, state.hat, state.penaltyHold]
  for (const pool of pools) {
    const found = pool.find((entry) => entry.id === entryId)
    if (found) {
      return found
    }
  }
  return { id: entryId, text: '' }
}

/**
 * Recompute Scores from the Turn-start baseline plus the (possibly revised) log,
 * so revisions correct the optimistic live totals without double-counting.
 */
export function recomputeScoresFromLog(state: LocalEngineState): {
  scores: Record<string, number>
  roundScores: Record<string, number>[]
} {
  if (state.scoresAtTurnStart == null || state.roundScoresAtTurnStart == null) {
    return { scores: state.scores, roundScores: state.roundScores }
  }
  const roundIdx = state.round - 1
  const scores = { ...state.scoresAtTurnStart }
  const round = { ...state.roundScoresAtTurnStart }
  const describer = state.describerId
  const unit = activeTeamId(state)
  for (const row of state.turnLog) {
    if (row.outcome === 'got') {
      if (state.playFormat !== 'freeForAll') {
        scores[unit] = (scores[unit] ?? 0) + SCORING.teamGotIt
        round[unit] = (round[unit] ?? 0) + SCORING.teamGotIt
      } else {
        scores[describer] = (scores[describer] ?? 0) + SCORING.ffaDescriber
        round[describer] = (round[describer] ?? 0) + SCORING.ffaDescriber
        if (
          row.guesserId &&
          row.guesserId !== describer &&
          playerById(state, row.guesserId) != null
        ) {
          scores[row.guesserId] =
            (scores[row.guesserId] ?? 0) + SCORING.ffaGuesser
          round[row.guesserId] =
            (round[row.guesserId] ?? 0) + SCORING.ffaGuesser
        }
      }
    } else if (row.outcome === 'penalty') {
      scores[unit] = (scores[unit] ?? 0) + SCORING.penalty
      round[unit] = (round[unit] ?? 0) + SCORING.penalty
    }
  }
  const roundScores = state.roundScores.map((existing, index) =>
    index === roundIdx ? round : { ...existing },
  )
  return { scores, roundScores }
}

/**
 * Rebuild the Penalty hold from the confirmed log so revisions settle which
 * Entries return under a draw restriction (ADR 0009). Also carries the
 * restriction onto the sealed copy so it survives the next Round's refill.
 */
export function rebuildPenaltyHoldFromLog(state: LocalEngineState): {
  penaltyHold: HatEntry[]
  sealedEntries: HatEntry[]
} {
  const unit = activeTeamId(state)
  let sealedEntries = state.sealedEntries
  const penaltyHold: HatEntry[] = []
  for (const row of state.turnLog) {
    if (row.outcome !== 'penalty') {
      continue
    }
    const found = findSealedEntry(state, row.entryId)
    penaltyHold.push({
      ...found,
      text: row.text,
      restrictedFromUnitId: unit,
    })
    sealedEntries = syncSealedRestriction(
      { ...state, sealedEntries },
      found.id,
      unit,
    ).sealedEntries
  }
  return { penaltyHold, sealedEntries }
}

/**
 * Re-enter every neutral-outcome Entry into the Hat unrestricted (issue 67): a neutralized
 * Got it / Penalty sits in no live pool that returns to the Hat, so confirm recovers it from
 * the sealed copy and clears any restriction a live Penalty stamped. Mirrors the online
 * `returnNeutralEntriesToHat` (server/play_recap.go).
 */
export function returnNeutralEntriesToHat(state: LocalEngineState): {
  hat: HatEntry[]
  sealedEntries: HatEntry[]
} {
  let sealedEntries = state.sealedEntries
  const hat = [...state.hat]
  for (const row of state.turnLog) {
    if (row.outcome !== 'neutral') {
      continue
    }
    const found = findSealedEntry({ ...state, sealedEntries }, row.entryId)
    hat.push({ id: found.id, text: row.text })
    sealedEntries = syncSealedRestriction(
      { ...state, sealedEntries },
      found.id,
      '',
    ).sealedEntries
  }
  return { hat, sealedEntries }
}

/**
 * Re-enter every missed-outcome Entry into the Hat (issue 68): the in-hand Entry at Turn timeout
 * is no longer returned to the Hat eagerly, so a row still marked missed at confirm returns here
 * (no steal). A missed row the Describer revised to Got it is scored instead and never reaches
 * this pass. Unlike returnNeutralEntriesToHat, a timeout does not undo a Penalty, so the Entry's
 * existing draw restriction is preserved from the sealed copy. Mirrors the online
 * `returnMissedEntriesToHat` (server/play_recap.go).
 */
export function returnMissedEntriesToHat(state: LocalEngineState): {
  hat: HatEntry[]
} {
  const hat = [...state.hat]
  for (const row of state.turnLog) {
    if (row.outcome !== 'missed') {
      continue
    }
    const found = findSealedEntry(state, row.entryId)
    hat.push({
      id: found.id,
      text: row.text,
      ...(found.restrictedFromUnitId
        ? { restrictedFromUnitId: found.restrictedFromUnitId }
        : {}),
    })
  }
  return { hat }
}

export type ReviseResult =
  | { ok: true; turnLog: TurnLogEntry[] }
  | { ok: false; code: string }

/** Apply Describer revisions to the log rows, validating each (mirrors Go ReviseTurnOutcome). */
export function applyRevisions(
  state: LocalEngineState,
  revisions: { entryId: string; outcome: TurnOutcome; guesserId?: string }[],
): ReviseResult {
  const isFFA = state.playFormat === 'freeForAll'
  const turnLog = state.turnLog.map((row) => ({ ...row }))
  for (const rev of revisions) {
    if (
      rev.outcome !== 'got' &&
      rev.outcome !== 'penalty' &&
      rev.outcome !== 'neutral'
    ) {
      return { ok: false, code: 'INVALID_OUTCOME' }
    }
    // Easy mode has no Penalty as a recap outcome (issue 69, ADR 0014): discards return to the Hat
    // live and leave no row, so a Penalty row can neither exist nor be assigned here.
    if (rev.outcome === 'penalty' && state.penaltyMode === 'easy') {
      return { ok: false, code: 'INVALID_OUTCOME' }
    }
    const row = turnLog.find((entry) => entry.entryId === rev.entryId)
    if (!row) {
      return { ok: false, code: 'ENTRY_NOT_FOUND' }
    }
    // A missed row (the in-hand Entry at timeout, issue 68) is editable to got/penalty/neutral;
    // only missed itself is never a revision target (rejected above), so a row that stays missed
    // returns to the Hat on confirm.
    if (rev.outcome === 'got' && isFFA) {
      if (
        !rev.guesserId ||
        rev.guesserId === state.describerId ||
        playerById(state, rev.guesserId) == null
      ) {
        return { ok: false, code: 'INVALID_CREDIT' }
      }
      row.guesserId = rev.guesserId
    }
    if (rev.outcome !== 'got') {
      // Non-Got outcomes (Penalty / neutral) carry no Guesser credit; clear any
      // stale id (mirrors the online applyRevision, which sets GuesserID = "").
      delete row.guesserId
    }
    row.outcome = rev.outcome
  }
  return { ok: true, turnLog }
}
