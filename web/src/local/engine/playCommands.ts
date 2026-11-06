// Play-stage command handlers (ADR 0006, 0008, 0009, 0010).
// Owns: sealing the Hat and starting Play, starting the next round out of
// intermission, starting a Turn (draw first Entry), the two in-turn outcomes —
// Got it (credit via scoring.ts) and Penalty (−1, hold entry) — and the Turn
// recap commands (revise outcomes, confirm). Live Got it / Penalty apply
// optimistically and append a provisional row to the turn log; when the Hat is
// drawable-empty the Turn closes into recap (flow.resolveEntryOutcome) and waits
// for the Describer's confirm, mirroring the online engine (issue 76).

import type { EntryWire, ReviseTurnOutcomePayload } from '../../game/protocol'
import { turnDurationSecForRound } from '../../game/turnDurations'
import { err, guardDescriber, guardPlay, guardSubmission, ok } from './guards'
import { finishState, resolveEntryOutcome, startNextRound } from './flow'
import { drawEntry, inHandMs, mergePenaltyHold } from './hat'
import {
  buildGameStats,
  captureUnguessedAtRoundEnd,
  creditDiscard,
  emptyGameTelemetry,
  foldTurnTelemetry,
} from './telemetry'
import {
  activeTeamId,
  endTurn,
  readyNextDescriber,
  rotationUnitIDs,
  teamMembers,
  zeroScores,
} from './rotation'
import {
  applyRevisions,
  clearRecapFields,
  gotRow,
  penaltyRow,
  rebuildPenaltyHoldFromLog,
  recomputeScoresFromLog,
  returnMissedEntriesToHat,
  returnNeutralEntriesToHat,
  turnLogWire,
  turnScoreFromLog,
  wordsReturningFromLog,
} from './recap'
import { SCORING, creditEntry } from './scoring'
import type {
  EngineResult,
  HatEntry,
  LocalEngineState,
  RecapPendingBoundary,
} from './types'
import { TOTAL_ROUNDS } from './types'
import { bumpSeq, randomId, shuffle } from './util'
import type { ShuffleFn } from './util'
import { entryWire, scopedTurnWire, scoreboardWire, turnWire } from './view'

export function handleStartPlay(
  state: LocalEngineState,
  now: number,
  // rotationShuffle randomizes the Turn-rotation order once, frozen for the whole Game (issue 71,
  // ADR 0015). Defaults to identity so the engine core stays deterministic; the transport injects
  // the real shuffle. Distinct from the Hat shuffle (util.shuffle) used just below.
  rotationShuffle: ShuffleFn = (items) => items,
): EngineResult {
  const stageErr = guardSubmission(state)
  if (stageErr) {
    return err(stageErr)
  }
  const allEntries: EntryWire[] = []
  for (const player of state.players) {
    allEntries.push(...(state.submissions[player.id] ?? []))
  }
  const sealedEntries = allEntries.map((entry) => ({
    id: randomId(),
    text: entry.text,
  }))
  const hat = shuffle([...sealedEntries])
  const teamOrder = rotationShuffle(rotationUnitIDs(state))
  // Freeze each Team's Describer order (Teams only; empty in FFA where the unit is the Describer).
  const memberOrder: Record<string, string[]> = {}
  if (state.playFormat !== 'freeForAll') {
    for (const team of state.teams) {
      memberOrder[team.id] = rotationShuffle(
        teamMembers(state, team.id).map((player) => player.id),
      )
    }
  }
  const teamTurns: Record<string, number> = {}
  const scores: Record<string, number> = {}
  for (const teamId of teamOrder) {
    teamTurns[teamId] = 0
    scores[teamId] = 0
  }
  const seq = bumpSeq(state)
  let next: LocalEngineState = {
    ...state,
    seq,
    stage: 'play',
    hat,
    sealedEntries,
    round: 1,
    scores,
    teamOrder,
    memberOrder,
    teamTurns,
    activeTeamIdx: 0,
    roundScores: [zeroScores({ ...state, teamOrder })],
    intermissionUntil: null,
    turnActive: false,
    currentEntry: null,
    drawnAt: null,
    deadline: null,
    describerId: '',
    // Fresh fun-stats telemetry for the new Game (issues 79, 80).
    telemetry: emptyGameTelemetry(),
  }
  next = readyNextDescriber(next)
  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'play',
          hatSize: hat.length,
          entriesPerPlayer: state.entriesPerPlayer,
          round: 1,
          scores,
          turn: turnWire(next),
        },
      },
    ],
    now,
  )
}

export function handleStartNextRound(
  state: LocalEngineState,
  now: number,
): EngineResult {
  if (state.stage !== 'play' || state.intermissionUntil == null) {
    return err('NOT_IN_INTERMISSION')
  }
  const next = startNextRound(state)
  return ok({ ...next, lastProgressAt: now }, [], now)
}

export function handleStartTurn(
  state: LocalEngineState,
  now: number,
): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.intermissionUntil != null) {
    return err('WRONG_STAGE')
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (state.turnActive) {
    return err('TURN_ALREADY_ACTIVE')
  }
  if (state.hat.length === 0) {
    return err('HAT_EMPTY')
  }
  // A carry-over Turn (issue 75, ADR 0016) resumes with only the leftover time the unit carried
  // across the Round boundary, never re-armed from the new Round's length (issue 85); the carry is
  // consumed here so the next Turn gets the current Round's full clock again.
  const durationMs =
    state.carryRemainingMs > 0
      ? state.carryRemainingMs
      : turnDurationSecForRound(state.turnDurationsSec, state.round) * 1000
  const deadline = now + durationMs
  // Snapshot Score baselines so recap can recompute from baseline + log, and clear
  // the provisional log/recap fields for the new Turn (ADR 0010).
  let next = drawEntry(
    {
      ...state,
      turnActive: true,
      deadline,
      carryRemainingMs: 0,
      turnPenaltyCount: 0,
      turnScore: 0,
      turnLog: [],
      scoresAtTurnStart: { ...state.scores },
      roundScoresAtTurnStart: { ...(state.roundScores[state.round - 1] ?? {}) },
      inRecap: false,
      recapReason: null,
      recapPendingBoundary: null,
    },
    now,
  )
  const seq = bumpSeq(next)
  next = { ...next, seq }
  const entry = next.currentEntry
  return ok(
    next,
    [
      {
        seq,
        type: 'turnStarted',
        payload: {
          hatSize: next.hat.length,
          turnScore: 0,
          turn: turnWire(next),
          ...(entry ? { entry: entryWire(entry) } : {}),
        },
      },
    ],
    now,
  )
}

export function handleGotIt(
  state: LocalEngineState,
  guesserId: string,
  now: number,
): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (!state.turnActive || state.currentEntry == null) {
    return err('TURN_NOT_ACTIVE')
  }
  // The client clock owns Turn end locally (ADR 0006). After deadline, live scoring is
  // rejected; the Describer credits a last-second call-out via the missed recap row instead.
  if (state.deadline != null && now > state.deadline) {
    return err('TURN_NOT_ACTIVE')
  }
  const entry = state.currentEntry
  const credit = creditEntry(state, state.describerId, guesserId)
  if ('error' in credit) {
    return err(credit.error)
  }
  let next: LocalEngineState = {
    ...state,
    scores: credit.scores,
    roundScores: credit.roundScores,
    turnScore: state.turnScore + credit.turnScoreDelta,
    turnLog: [
      ...state.turnLog,
      gotRow(
        entry,
        state.playFormat === 'freeForAll' ? guesserId : '',
        inHandMs(state, now),
        // Remaining clock at this live Got it (Clutch, issue 85); client owns the clock (ADR 0006).
        Math.max((state.deadline ?? now) - now, 0),
      ),
    ],
    currentEntry: null,
  }
  const { state: afterOutcome, boundary } = resolveEntryOutcome(next, now)
  next = afterOutcome
  const seq = bumpSeq(next)
  next = { ...next, seq }

  if (boundary === 'continue') {
    return ok(
      next,
      [
        {
          seq,
          type: 'entryGuessed',
          payload: {
            scores: next.scores,
            hatSize: next.hat.length,
            turnScore: next.turnScore,
            turn: scopedTurnWire(next, next.describerId),
            ...(next.currentEntry
              ? { entry: entryWire(next.currentEntry) }
              : {}),
          },
        },
      ],
      now,
    )
  }

  return ok(next, [recapEnteredEvent(next, seq)], now)
}

export function handlePenalty(
  state: LocalEngineState,
  now: number,
): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (!state.turnActive || state.currentEntry == null) {
    return err('TURN_NOT_ACTIVE')
  }
  if (state.deadline != null && now > state.deadline) {
    return err('TURN_NOT_ACTIVE')
  }
  let next: LocalEngineState
  if (state.penaltyMode === 'easy') {
    // Easy discard (issue 69, ADR 0014): return the Entry to the Hat immediately (reshuffled),
    // redrawable this Turn (possibly the same Entry twice) — no deduction, no Penalty hold, no draw
    // restriction, no recap row. Only the running discard tally advances (turnPenaltyCount), which
    // the HUD and recap relabel as "discarded". The fumble is credited live to the Describer's
    // Butterfingers tally here, since there is no log row to fold at confirm (mirrors server play.go).
    const returned: HatEntry = {
      id: state.currentEntry.id,
      text: state.currentEntry.text,
    }
    next = {
      ...state,
      hat: shuffle([...state.hat, returned]),
      turnPenaltyCount: state.turnPenaltyCount + 1,
      telemetry: creditDiscard(state.telemetry, state.describerId),
      currentEntry: null,
    }
  } else {
    const unitId = activeTeamId(state)
    // Hard mode: hold the Entry out of the Hat for the rest of the Turn; it re-enters unrestricted
    // on Turn close (ADR 0018) — no cross-Turn draw restriction, nothing mirrored to the sealed pool.
    const held: HatEntry = { ...state.currentEntry }
    const roundIdx = state.round - 1
    next = {
      ...state,
      penaltyHold: [...state.penaltyHold, held],
      turnPenaltyCount: state.turnPenaltyCount + 1,
      turnScore: state.turnScore + SCORING.penalty,
      scores: {
        ...state.scores,
        [unitId]: (state.scores[unitId] ?? 0) + SCORING.penalty,
      },
      roundScores: state.roundScores.map((round, index) =>
        index === roundIdx
          ? { ...round, [unitId]: (round[unitId] ?? 0) + SCORING.penalty }
          : { ...round },
      ),
      turnLog: [...state.turnLog, penaltyRow(held, inHandMs(state, now))],
      currentEntry: null,
    }
  }
  const { state: afterOutcome, boundary } = resolveEntryOutcome(next, now)
  next = afterOutcome
  const seq = bumpSeq(next)
  next = { ...next, seq }

  if (boundary === 'continue') {
    return ok(
      next,
      [
        {
          seq,
          type: 'entryPenalized',
          payload: {
            scores: next.scores,
            hatSize: next.hat.length,
            turnScore: next.turnScore,
            turn: scopedTurnWire(next, next.describerId),
            ...(next.currentEntry
              ? { entry: entryWire(next.currentEntry) }
              : {}),
          },
        },
      ],
      now,
    )
  }

  return ok(next, [recapEnteredEvent(next, seq)], now)
}

/** Build the Describer-scoped `turnRecap` event for a Turn that just entered recap (ADR 0010, 0002). */
function recapEnteredEvent(state: LocalEngineState, seq: number) {
  return {
    seq,
    type: 'turnRecap' as const,
    payload: {
      reason: state.recapReason ?? undefined,
      turn: scopedTurnWire(state, state.describerId),
      hatSize: state.hat.length,
      scores: { ...state.scores },
      turnScore: turnScoreFromLog(state),
      wordsReturning: wordsReturningFromLog(state),
      // Client owns the clock (ADR 0006): no server auto-confirm deadline locally.
      recapDeadline: 0,
      log: turnLogWire(state),
    },
  }
}

/**
 * Revise per-Entry outcomes during recap (`reviseTurnOutcome`, ADR 0010). Validates
 * each revision, then recomputes the live Scores from the baseline + revised log so
 * the running scoreboard tracks the preview before confirm. Penalty hold is rebuilt
 * on confirm, not here (matches the online engine).
 */
export function handleReviseTurnOutcome(
  state: LocalEngineState,
  revisions: ReviseTurnOutcomePayload['revisions'],
  now: number,
): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (!state.inRecap) {
    return err('NOT_IN_RECAP')
  }
  const revised = applyRevisions(state, revisions)
  if (!revised.ok) {
    return err(revised.code)
  }
  const withLog = { ...state, turnLog: revised.turnLog }
  const { scores, roundScores } = recomputeScoresFromLog(withLog)
  let next: LocalEngineState = { ...withLog, scores, roundScores }
  const seq = bumpSeq(next)
  next = { ...next, seq }
  return ok(
    next,
    [{ ...recapEnteredEvent(next, seq), type: 'turnRecapRevised' as const }],
    now,
  )
}

/**
 * Confirm recap (`confirmTurnRecap`, ADR 0010): recompute Scores from the confirmed
 * log, rebuild the Penalty hold, merge it into the Hat, then advance rotation. A
 * Round/Game boundary reverts to a plain rotation when revised Penalties put Entries
 * back in the Hat (the Round isn't over) — mirrors the online engine.
 */
export function handleConfirmTurnRecap(
  state: LocalEngineState,
  now: number,
): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (!state.inRecap) {
    return err('NOT_IN_RECAP')
  }
  // Fold the CONFIRMED (post-revision) Turn log into the fun-stats telemetry before it is cleared
  // (issues 79, 80). Reading the final log is what makes a recap correction update the tallies.
  const foldedTelemetry = foldTurnTelemetry(state)
  const { scores, roundScores } = recomputeScoresFromLog(state)
  // Penalized Entries carry no draw restriction (ADR 0018), so recap no longer touches the sealed
  // pool — it settles only Entry membership (penalty hold, neutral/missed returns) and scores.
  const { penaltyHold } = rebuildPenaltyHoldFromLog(state)
  const neutral = returnNeutralEntriesToHat(state)
  const missed = returnMissedEntriesToHat({ ...state, hat: neutral.hat })
  const confirmedRound = state.round
  // Capture before clearRecapFields: a Round boundary reached because the unit emptied the Hat
  // while the clock still ran (reason hatEmpty) carries the leftover time into the next Round for
  // the same unit (issue 75, ADR 0016). A Round that ends via timeout has no leftover and takes the
  // intermission path. carryRemainingMs is zeroed for every non-carry outcome; the carry branch
  // restores the captured value.
  const emptiedMidTurn = state.recapReason === 'hatEmpty'
  const carriedMs = state.carryRemainingMs
  let next = clearRecapFields({
    ...state,
    scores,
    roundScores,
    penaltyHold,
    hat: missed.hat,
    turnPenaltyCount: 0,
    turnScore: 0,
    carryRemainingMs: 0,
    telemetry: foldedTelemetry,
  })
  next = mergePenaltyHold(next)
  // Recompute the boundary from the settled Hat in both directions: the predicted
  // recapPendingBoundary was made before revisions, so a revised Penalty→Got it can
  // empty the Hat (upgrade turnEnded → roundEnded/finished) and a revised Got it→Penalty
  // (or a neutral outcome, issue 67) can refill it (downgrade back to turnEnded). Easy-mode
  // discards already returned to the Hat live, so this settled Hat reflects them too. A final
  // in-hand Entry left missed also returns here, while one marked Got it in recap leaves the
  // Hat for good (issue 68). Mirrors the online engine (server/registry/turn_close.go).
  let pending: RecapPendingBoundary
  if (next.hat.length > 0) {
    pending = 'turnEnded'
  } else if (next.round >= TOTAL_ROUNDS) {
    pending = 'finished'
  } else {
    pending = 'roundEnded'
  }

  if (pending === 'finished') {
    // Record any Entries still unguessed as the Game ends (issue 79); a no-op in normal play (the
    // Hat is empty), then finish and assemble the fun-stats payload (issues 79, 80).
    next = { ...next, telemetry: captureUnguessedAtRoundEnd(next) }
    next = finishState(next)
    const stats = buildGameStats(next)
    const seq = bumpSeq(next)
    next = { ...next, seq }
    return ok(
      next,
      [
        {
          seq,
          type: 'turnRecapConfirmed',
          payload: {
            turn: turnWire(next),
            hatSize: next.hat.length,
            scores: { ...next.scores },
            stage: 'finished',
            scoreboard: scoreboardWire(next),
            ...(stats ? { stats } : {}),
          },
        },
      ],
      now,
    )
  }

  // Mid-Turn Hat exhaustion on a non-final Round carries over instead of opening an intermission
  // (issue 75, ADR 0016): the same unit and Describer keep the Turn, the Hat refills, and the Turn
  // re-arms awaiting Start so the Describer resumes under the new Round's rules with the leftover
  // time (carriedMs, consumed by the next handleStartTurn). No intermission — the clock is
  // continuous across the boundary. Mirrors the online engine (server/registry/turn_close.go).
  if (pending === 'roundEnded' && emptiedMidTurn) {
    // Record any Entries still unguessed as this Round closes, before the Hat refills (issue 79).
    next = { ...next, telemetry: captureUnguessedAtRoundEnd(next) }
    next = {
      ...next,
      round: next.round + 1,
      roundScores: [...next.roundScores, zeroScores(next)],
      hat: shuffle([...next.sealedEntries]).map((entry) => ({
        id: randomId(),
        text: entry.text,
      })),
      turnActive: false,
      currentEntry: null,
      deadline: null,
      intermissionUntil: null,
      carryRemainingMs: carriedMs,
    }
    const seq = bumpSeq(next)
    next = { ...next, seq }
    return ok(
      next,
      [
        {
          seq,
          type: 'turnRecapConfirmed',
          payload: {
            turn: turnWire(next),
            hatSize: next.hat.length,
            scores: { ...next.scores },
            round: next.round,
            roundScores: next.roundScores.map((round) => ({ ...round })),
          },
        },
      ],
      now,
    )
  }

  if (pending === 'roundEnded') {
    // Record any Entries still unguessed as this Round closes (issue 79); a no-op in normal play.
    next = { ...next, telemetry: captureUnguessedAtRoundEnd(next) }
    next = {
      ...next,
      turnActive: false,
      currentEntry: null,
      deadline: null,
      intermissionUntil: now + next.intermissionDurationSec * 1000,
    }
    const seq = bumpSeq(next)
    next = { ...next, seq }
    return ok(
      next,
      [
        {
          seq,
          type: 'turnRecapConfirmed',
          payload: {
            turn: turnWire(next),
            hatSize: next.hat.length,
            scores: { ...next.scores },
            round: confirmedRound,
            roundScores: next.roundScores.map((round) => ({ ...round })),
            intermissionDeadline: next.intermissionUntil ?? 0,
          },
        },
      ],
      now,
    )
  }

  next = endTurn(next)
  const seq = bumpSeq(next)
  next = { ...next, seq }
  return ok(
    next,
    [
      {
        seq,
        type: 'turnRecapConfirmed',
        payload: {
          turn: turnWire(next),
          hatSize: next.hat.length,
          scores: { ...next.scores },
        },
      },
    ],
    now,
  )
}
