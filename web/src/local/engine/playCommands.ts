// Play-stage command handlers (ADR 0006, 0008, 0009).
// Owns: sealing the Hat and starting Play, starting the next round out of
// intermission, starting a Turn (draw first Entry), and the two in-turn
// outcomes — Got it (credit via scoring.ts) and Penalty (−1, hold entry).
// After each outcome, flow.resolveEntryOutcome decides the boundary and the
// matching event is emitted.
//
// ADR 0006/0010 gap: Got it / Penalty apply immediately (no Turn recap). There
// is no provisional-until-confirm step; the local engine advances on turnEnded.

import type { EntryWire } from '../../game/protocol'
import { err, guardDescriber, guardPlay, guardSubmission, ok } from './guards'
import { resolveEntryOutcome, startNextRound } from './flow'
import { drawEntry, syncSealedRestriction } from './hat'
import {
  activeTeamId,
  readyNextDescriber,
  rotationUnitIDs,
  zeroScores,
} from './rotation'
import { SCORING, creditEntry } from './scoring'
import type { EngineResult, HatEntry, LocalEngineState } from './types'
import { bumpSeq, randomId, shuffle } from './util'
import { entryWire, scopedTurnWire, scoreboardWire, turnWire } from './view'

export function handleStartPlay(
  state: LocalEngineState,
  now: number,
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
  const teamOrder = rotationUnitIDs(state)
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
    teamTurns,
    activeTeamIdx: 0,
    roundScores: [zeroScores({ ...state, teamOrder })],
    intermissionUntil: null,
    turnActive: false,
    currentEntry: null,
    deadline: null,
    describerId: '',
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
  const deadline = now + state.turnDurationSec * 1000
  let next = drawEntry({
    ...state,
    turnActive: true,
    deadline,
    turnPenaltyCount: 0,
    turnScore: 0,
  })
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
  const credit = creditEntry(state, state.describerId, guesserId)
  if ('error' in credit) {
    return err(credit.error)
  }
  let next: LocalEngineState = {
    ...state,
    scores: credit.scores,
    roundScores: credit.roundScores,
    turnScore: state.turnScore + credit.turnScoreDelta,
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

  if (boundary === 'turnEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'turnEnded',
          payload: {
            reason: 'hatExhausted',
            scores: next.scores,
            hatSize: next.hat.length,
            turn: scopedTurnWire(next, next.describerId),
          },
        },
      ],
      now,
    )
  }

  if (boundary === 'roundEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'roundEnded',
          payload: {
            round: state.round,
            roundScores: next.roundScores.map((round) => ({ ...round })),
            intermissionDeadline: next.intermissionUntil ?? 0,
          },
        },
      ],
      now,
    )
  }

  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'finished',
          scoreboard: scoreboardWire(next),
        },
      },
    ],
    now,
  )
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
  const unitId = activeTeamId(state)
  const held: HatEntry = {
    ...state.currentEntry,
    restrictedFromUnitId: unitId,
  }
  let next = syncSealedRestriction(state, held.id, unitId)
  const roundIdx = state.round - 1
  next = {
    ...next,
    penaltyHold: [...next.penaltyHold, held],
    turnPenaltyCount: next.turnPenaltyCount + 1,
    turnScore: next.turnScore + SCORING.penalty,
    scores: {
      ...next.scores,
      [unitId]: (next.scores[unitId] ?? 0) + SCORING.penalty,
    },
    roundScores: next.roundScores.map((round, index) =>
      index === roundIdx
        ? { ...round, [unitId]: (round[unitId] ?? 0) + SCORING.penalty }
        : { ...round },
    ),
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

  if (boundary === 'turnEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'turnEnded',
          payload: {
            reason: 'hatExhausted',
            scores: next.scores,
            hatSize: next.hat.length,
            turn: scopedTurnWire(next, next.describerId),
          },
        },
      ],
      now,
    )
  }

  if (boundary === 'roundEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'roundEnded',
          payload: {
            round: state.round,
            roundScores: next.roundScores.map((round) => ({ ...round })),
            intermissionDeadline: next.intermissionUntil ?? 0,
          },
        },
      ],
      now,
    )
  }

  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'finished',
          scoreboard: scoreboardWire(next),
        },
      },
    ],
    now,
  )
}
