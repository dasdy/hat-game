// Developer-mode fast-forward handlers for the Local engine (issue 78, ADR 0017).
// Owns: the client-side counterparts of the server dev commands (server/dev.go). Each composes the
// same engine primitives the real clock uses, so a dev shortcut is indistinguishable from the
// genuine transition — no bespoke paths, no divergence from the timeout / round-boundary rules.
// Reachable only from the import.meta.env.DEV-gated dev surface, so real players never hit them.
// Gibberish Entries are fake, so no Entry-text secrecy concern (ADR 0002/0012).

import type { EntryWire } from '../../game/protocol'
import { expireTurns, finishState, startNextRound } from './flow'
import { err, guardSubmission, ok } from './guards'
import { clearRecapFields } from './recap'
import type { EngineResult, LocalEngineState } from './types'
import { TOTAL_ROUNDS } from './types'
import { bumpSeq, randomId } from './util'
import { randomDevWord } from './devWords'

/**
 * Force the in-progress Turn to end exactly as if its clock ran out, by reusing the timeout path
 * (expireTurns) with a deadline pushed into the past. Identical events/Entry-return behavior to a
 * real expiry: the in-hand Entry becomes an editable missed recap row (issue 68, ADR 0010).
 */
export function handleDevSkipTimer(
  state: LocalEngineState,
  now: number,
): EngineResult {
  if (state.stage !== 'play' || !state.turnActive || state.deadline == null) {
    return err('TURN_NOT_ACTIVE')
  }
  const expired = expireTurns(state, state.deadline + 1)
  if (!expired.changed) {
    return err('TURN_NOT_ACTIVE')
  }
  return ok(expired.state, [], now)
}

/**
 * Discard the current Round's in-progress state and jump to the start of the next Round: cumulative
 * Scores carry forward, the Hat refills from a pristine sealed pool, and rotation pointers carry
 * forward exactly like a real Round boundary (startNextRound). In-hand, Penalty-hold, recap, and
 * Penalty draw restrictions are cleared first. Rejected on the final Round (use Jump to Finished).
 */
export function handleDevJumpToRound(
  state: LocalEngineState,
  now: number,
): EngineResult {
  if (state.stage !== 'play') {
    return err('WRONG_STAGE')
  }
  if (state.round >= TOTAL_ROUNDS) {
    return err('DEV_AT_FINAL_ROUND')
  }
  // Drop held Entries and strip every Penalty draw restriction (including on the sealed pool, so
  // the refill is pristine), then clear recap before advancing.
  let next: LocalEngineState = {
    ...state,
    penaltyHold: [],
    sealedEntries: state.sealedEntries.map((entry) => ({
      id: entry.id,
      text: entry.text,
    })),
  }
  next = clearRecapFields(next)
  next = startNextRound(next)
  const seq = bumpSeq(next)
  return ok({ ...next, seq }, [], now)
}

/**
 * End the Game immediately with the current Scores, for testing the end screen. Play stage only
 * (that is where cumulative Scores exist); reuses finishState so the Finished state matches a real
 * Game-over.
 */
export function handleDevJumpToFinished(
  state: LocalEngineState,
  now: number,
): EngineResult {
  if (state.stage !== 'play') {
    return err('WRONG_STAGE')
  }
  const next = clearRecapFields(finishState(state))
  const seq = bumpSeq(next)
  return ok({ ...next, seq }, [], now)
}

/**
 * Top up every seated Player's Submissions to entriesPerPlayer with generated themed words, filling
 * only the missing Entries (any real Entries a Player already typed are left untouched). Generated
 * Entries use the same draft shape as handleSubmitEntry, so seal-on-Start / partial seal is
 * unchanged. Submission stage only.
 */
export function handleDevFillEntries(
  state: LocalEngineState,
  now: number,
): EngineResult {
  const stageErr = guardSubmission(state)
  if (stageErr) {
    return err(stageErr)
  }
  const submissions = { ...state.submissions }
  for (const player of state.players) {
    const existing = submissions[player.id] ?? []
    if (existing.length >= state.entriesPerPlayer) {
      continue
    }
    const additions: EntryWire[] = []
    for (let i = existing.length; i < state.entriesPerPlayer; i++) {
      additions.push({ id: randomId(), text: randomDevWord() })
    }
    submissions[player.id] = [...existing, ...additions]
  }
  const seq = bumpSeq(state)
  return ok({ ...state, seq, submissions }, [], now)
}
