// localStorage round-trip for the local game (ADR 0001, 0006).
// Owns: mapping LocalEngineState to/from the versioned PersistedLocalGame wire
// shape and the read/write helpers. fromPersisted supplies defaults for fields
// absent in older persisted payloads so restore stays backward-compatible.

import type { PersistedLocalGame } from '../localGameStorage'
import { readLocalGame, writeLocalGame } from '../localGameStorage'
import { emptyGameTelemetry } from './telemetry'
import type { LocalEngineState } from './types'

export function toPersisted(state: LocalEngineState): PersistedLocalGame {
  return {
    version: 2,
    id: state.id,
    stage: state.stage,
    createdAt: state.createdAt,
    lastProgressAt: state.lastProgressAt,
    hostId: state.hostId,
    activePlayerId: state.activePlayerId,
    rosterLocked: state.rosterLocked,
    teams: state.teams,
    players: state.players,
    entriesPerPlayer: state.entriesPerPlayer,
    turnDurationsSec: state.turnDurationsSec,
    intermissionDurationSec: state.intermissionDurationSec,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
    penaltyMode: state.penaltyMode,
    submissions: state.submissions,
    hat: state.hat,
    seq: state.seq,
    round: state.round,
    scores: state.scores,
    sealedEntries: state.sealedEntries,
    penaltyHold: state.penaltyHold,
    turnPenaltyCount: state.turnPenaltyCount,
    turnScore: state.turnScore,
    teamOrder: state.teamOrder,
    memberOrder: state.memberOrder,
    activeTeamIdx: state.activeTeamIdx,
    teamTurns: state.teamTurns,
    describerId: state.describerId,
    turnActive: state.turnActive,
    currentEntry: state.currentEntry,
    drawnAt: state.drawnAt,
    deadline: state.deadline,
    intermissionUntil: state.intermissionUntil,
    roundScores: state.roundScores,
    turnLog: state.turnLog,
    scoresAtTurnStart: state.scoresAtTurnStart,
    roundScoresAtTurnStart: state.roundScoresAtTurnStart,
    recapReason: state.recapReason,
    recapPendingBoundary: state.recapPendingBoundary,
    inRecap: state.inRecap,
    carryRemainingMs: state.carryRemainingMs,
    telemetry: state.telemetry,
  }
}

export function fromPersisted(raw: PersistedLocalGame): LocalEngineState {
  return {
    id: raw.id,
    seq: raw.seq,
    stage: raw.stage,
    createdAt: raw.createdAt,
    lastProgressAt: raw.lastProgressAt,
    hostId: raw.hostId,
    activePlayerId: raw.activePlayerId,
    rosterLocked: raw.rosterLocked,
    teams: raw.teams,
    players: raw.players,
    entriesPerPlayer: raw.entriesPerPlayer,
    turnDurationsSec: raw.turnDurationsSec,
    intermissionDurationSec: raw.intermissionDurationSec,
    playFormat: raw.playFormat,
    round2Mode: raw.round2Mode,
    penaltyMode: raw.penaltyMode ?? 'easy',
    submissions: raw.submissions,
    hat: raw.hat,
    round:
      raw.round ?? (raw.stage === 'play' || raw.stage === 'finished' ? 1 : 0),
    scores: raw.scores ?? {},
    sealedEntries: raw.sealedEntries ?? [],
    penaltyHold: raw.penaltyHold ?? [],
    turnPenaltyCount: raw.turnPenaltyCount ?? 0,
    turnScore: raw.turnScore ?? 0,
    teamOrder: raw.teamOrder ?? [],
    memberOrder: raw.memberOrder ?? {},
    activeTeamIdx: raw.activeTeamIdx ?? 0,
    teamTurns: raw.teamTurns ?? {},
    describerId: raw.describerId ?? '',
    turnActive: raw.turnActive ?? false,
    currentEntry: raw.currentEntry ?? null,
    drawnAt: raw.drawnAt ?? null,
    deadline: raw.deadline ?? null,
    intermissionUntil: raw.intermissionUntil ?? null,
    roundScores: raw.roundScores ?? [],
    turnLog: raw.turnLog ?? [],
    scoresAtTurnStart: raw.scoresAtTurnStart ?? null,
    roundScoresAtTurnStart: raw.roundScoresAtTurnStart ?? null,
    recapReason: raw.recapReason ?? null,
    recapPendingBoundary: raw.recapPendingBoundary ?? null,
    inRecap: raw.inRecap ?? false,
    carryRemainingMs: raw.carryRemainingMs ?? 0,
    telemetry: raw.telemetry ?? emptyGameTelemetry(),
  }
}

export function persistState(state: LocalEngineState): void {
  writeLocalGame(toPersisted(state))
}

export function restoreState(): LocalEngineState | null {
  const raw = readLocalGame()
  if (!raw) {
    return null
  }
  return fromPersisted(raw)
}
