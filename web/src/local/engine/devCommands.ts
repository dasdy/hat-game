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
import type {
  DescriberTelemetry,
  EngineResult,
  GameTelemetry,
  LocalEngineState,
} from './types'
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
 * forward exactly like a real Round boundary (startNextRound). In-hand, Penalty-hold, and recap
 * state are cleared first. Rejected on the final Round (use Jump to Finished).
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
  // Drop held Entries and clear recap before advancing. Penalized Entries carry no draw restriction
  // (ADR 0018), so the sealed pool is already pristine.
  let next: LocalEngineState = { ...state, penaltyHold: [] }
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
 * Seed representative FAKE fun-stats (issues 79, 80) and end the Game, so the Finished-screen stats
 * surface can be previewed without playing a full Game. Mirrors the server DevDemoFinished: fake
 * words are obviously invented and Describer awards key on real roster Player IDs so their subjects
 * resolve to real nicknames. DEV-gated — never reachable by real players.
 */
export function handleDevDemoFinished(
  state: LocalEngineState,
  now: number,
): EngineResult {
  if (state.stage !== 'play') {
    return err('WRONG_STAGE')
  }
  const scores = { ...state.scores }
  state.teamOrder.forEach((unitId, i) => {
    scores[unitId] = Math.max(12 - i * 3, 1)
  })
  const seeded: LocalEngineState = {
    ...state,
    scores,
    telemetry: demoTelemetry(state),
  }
  const next = clearRecapFields(finishState(seeded))
  const seq = bumpSeq(next)
  return ok({ ...next, seq }, [], now)
}

/** Build representative fake telemetry for the dev stats preview (mirrors Go seedDemoTelemetry). */
function demoTelemetry(state: LocalEngineState): GameTelemetry {
  const entries: GameTelemetry['entries'] = {
    космодром: {
      sumGuessMs: 2400,
      guessCount: 3,
      drawCount: 3,
      fastestGuessMs: 700,
      slowestGuessMs: 1100,
      unguessedEnd: 0,
    },
    бутерброд: {
      sumGuessMs: 34000,
      guessCount: 2,
      drawCount: 5,
      fastestGuessMs: 12000,
      slowestGuessMs: 22000,
      unguessedEnd: 0,
    },
    парасолька: {
      sumGuessMs: 9000,
      guessCount: 3,
      drawCount: 4,
      fastestGuessMs: 2000,
      slowestGuessMs: 4500,
      unguessedEnd: 0,
    },
  }
  const describers: Record<string, DescriberTelemetry> = {}
  state.players.slice(0, 3).forEach((player, i) => {
    if (i === 0) {
      // Best describer (9 got) and sharpest guesser, but not the quickest.
      describers[player.id] = {
        gotCount: 9,
        turnsDescribed: 3,
        sumGotMs: 45000,
        guessedCount: 6,
        sumGuessedMs: 0,
        penaltyCount: 0,
        minGotRemainingMs: 0,
      }
    } else if (i === 1) {
      // Most Turns described → hardest worker; clutchest buzzer-beater (700ms left).
      describers[player.id] = {
        gotCount: 3,
        turnsDescribed: 4,
        sumGotMs: 21000,
        guessedCount: 2,
        sumGuessedMs: 0,
        penaltyCount: 0,
        minGotRemainingMs: 700,
      }
    } else {
      // Lowest avg in-hand time (8000ms/got) → quickest describer.
      describers[player.id] = {
        gotCount: 5,
        turnsDescribed: 3,
        sumGotMs: 40000,
        guessedCount: 4,
        sumGuessedMs: 0,
        penaltyCount: 0,
        minGotRemainingMs: 0,
      }
    }
  })
  return { entries, describers }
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
