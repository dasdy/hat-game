// Game creation and Configuration-stage roster scaffolding (ADR 0006, 0007).
// Owns: the initial LocalEngineState (createLocalGame), the empty Play-field
// reset used before Play begins, and default team naming. Persistence lives in
// persistence.ts; runtime command mutations live in the command modules.

import type { TeamWire } from '../../game/protocol'
import { DEFAULT_TURN_DURATIONS_SEC } from '../../game/turnDurations'
import type { LocalEngineState } from './types'
import { DEFAULT_ENTRIES, DEFAULT_INTERMISSION_SEC } from './types'
import { emptyGameTelemetry } from './telemetry'
import { bumpSeq, randomId } from './util'

/**
 * The Play-only fields, reset to their pre-Play defaults. Used by
 * createLocalGame so a fresh game starts with an empty Play substate.
 */
export function emptyPlayFields(): Pick<
  LocalEngineState,
  | 'sealedEntries'
  | 'penaltyHold'
  | 'turnPenaltyCount'
  | 'turnScore'
  | 'teamOrder'
  | 'memberOrder'
  | 'activeTeamIdx'
  | 'teamTurns'
  | 'describerId'
  | 'turnActive'
  | 'currentEntry'
  | 'drawnAt'
  | 'deadline'
  | 'intermissionUntil'
  | 'roundScores'
  | 'turnLog'
  | 'scoresAtTurnStart'
  | 'roundScoresAtTurnStart'
  | 'recapReason'
  | 'recapPendingBoundary'
  | 'inRecap'
  | 'carryRemainingMs'
  | 'telemetry'
> {
  return {
    sealedEntries: [],
    penaltyHold: [],
    turnPenaltyCount: 0,
    turnScore: 0,
    teamOrder: [],
    memberOrder: {},
    activeTeamIdx: 0,
    teamTurns: {},
    describerId: '',
    turnActive: false,
    currentEntry: null,
    drawnAt: null,
    deadline: null,
    intermissionUntil: null,
    roundScores: [],
    turnLog: [],
    scoresAtTurnStart: null,
    roundScoresAtTurnStart: null,
    recapReason: null,
    recapPendingBoundary: null,
    inRecap: false,
    carryRemainingMs: 0,
    telemetry: emptyGameTelemetry(),
  }
}

/**
 * A Finished Game sent back to Configuration for a rematch: the same Players, Teams (with every
 * assignment), Host and lobby settings, with Entries, Scores, Play state and telemetry cleared so
 * the group writes fresh Entries. The pre-Play reaper clock restarts from now. Mirrors the Go
 * Game.ResetForRematch (server/domain/lifecycle.go).
 */
export function rematchState(
  state: LocalEngineState,
  now: number,
): LocalEngineState {
  return {
    ...state,
    seq: bumpSeq(state),
    stage: 'configuration',
    createdAt: now,
    lastProgressAt: now,
    rosterLocked: false,
    submissions: {},
    hat: [],
    round: 0,
    scores: {},
    ...emptyPlayFields(),
  }
}

export function defaultTeams(): TeamWire[] {
  return [
    { id: randomId(), name: 'Team 1' },
    { id: randomId(), name: 'Team 2' },
  ]
}

export function nextDefaultTeamName(teams: TeamWire[]): string {
  const taken = new Set(teams.map((team) => team.name))
  for (let n = 1; ; n++) {
    const name = `Team ${String(n)}`
    if (!taken.has(name)) {
      return name
    }
  }
}

export function createLocalGame(
  hostNickname: string,
  now = Date.now(),
): LocalEngineState {
  const hostId = randomId()
  const trimmed = hostNickname.trim() || 'Host'
  return {
    id: randomId(),
    seq: 0,
    stage: 'configuration',
    createdAt: now,
    lastProgressAt: now,
    hostId,
    activePlayerId: hostId,
    rosterLocked: false,
    teams: defaultTeams(),
    players: [
      {
        id: hostId,
        nickname: trimmed,
        teamId: '',
        isHost: true,
      },
    ],
    entriesPerPlayer: DEFAULT_ENTRIES,
    turnDurationsSec: DEFAULT_TURN_DURATIONS_SEC,
    intermissionDurationSec: DEFAULT_INTERMISSION_SEC,
    playFormat: 'teams',
    // Mirrors registry.Create: Drawing is the default Round 2 mode.
    round2Mode: 'drawing',
    penaltyMode: 'easy',
    submissions: {},
    hat: [],
    round: 0,
    scores: {},
    ...emptyPlayFields(),
  }
}
