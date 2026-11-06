// Read projections: engine state to wire snapshot and event payload builders.
// Owns: toSnapshot (the full client view per active player), the TurnWire /
// Scoreboard / submission-progress builders reused inside command events, and
// engineToGameView (a GameView-shaped adapter for lobbyStartBlockReason).
//
// Turn recap (ADR 0010, issue 76): TurnWire reports the `recap` phase and
// toSnapshot carries the Describer-scoped recap summary. Client owns the clock
// (ADR 0006), so recapDeadline stays null — there is no server auto-confirm.
// No drawing state (Round 2 charades/drawing is honor-system).
//
// Secret Entry text (ADR 0002, 0012): scopedTurnWire only attaches the in-hand
// Entry when the requesting active player is the Describer; the recap log's text
// is likewise attached only for the Describer — never for another seat.

import type {
  EntryWire,
  Scoreboard,
  Snapshot,
  TurnRecapSummary,
  TurnWire,
} from '../../game/protocol'
import type { HatEntry, LocalEngineState } from './types'
import { activeTeamId } from './rotation'
import {
  turnGuessedTexts,
  turnLogWire,
  turnScoreFromLog,
  wordsReturningFromLog,
} from './recap'
import { buildGameStats } from './telemetry'

export function entryWire(entry: HatEntry): EntryWire {
  return { id: entry.id, text: entry.text }
}

export function submissionProgress(state: LocalEngineState) {
  const players = state.players.map((player) => {
    const count = (state.submissions[player.id] ?? []).length
    return {
      playerId: player.id,
      count,
      done: count >= state.entriesPerPlayer,
    }
  })
  const doneCount = players.filter((player) => player.done).length
  return {
    doneCount,
    totalPlayers: state.players.length,
    players,
  }
}

export function turnWire(state: LocalEngineState): TurnWire {
  const view: TurnWire = {
    phase: state.inRecap
      ? 'recap'
      : state.turnActive
        ? 'inProgress'
        : 'awaitingStart',
    teamId: activeTeamId(state),
    describerId: state.describerId,
  }
  if (state.turnActive && state.deadline != null) {
    view.deadline = state.deadline
  }
  // A pending Round carry-over surfaces the leftover time so the awaitingStart splash can tell
  // players the resumed Turn will run only that long (issue 75, ADR 0016).
  if (!state.turnActive && !state.inRecap && state.carryRemainingMs > 0) {
    view.carryRemainingMs = state.carryRemainingMs
  }
  // No recapDeadline: the client owns the clock (ADR 0006); recap waits for confirm.
  return view
}

/**
 * The recap summary for the active player. The per-Entry log (with Entry text) is
 * attached only for the Describer (ADR 0002); other seats see aggregate totals so
 * the Everyone tab stays passive during recap (ADR 0007).
 */
export function turnRecapSummary(
  state: LocalEngineState,
  activePlayerId: string,
): TurnRecapSummary {
  const summary: TurnRecapSummary = {
    reason: state.recapReason ?? undefined,
    turnScore: turnScoreFromLog(state),
    wordsReturning: wordsReturningFromLog(state),
  }
  if (activePlayerId === state.describerId) {
    summary.log = turnLogWire(state)
  }
  return summary
}

/** turnWire plus the in-hand Entry, but only for the Describer (ADR 0002). */
export function scopedTurnWire(
  state: LocalEngineState,
  activePlayerId: string,
): TurnWire {
  const view = turnWire(state)
  if (
    state.turnActive &&
    state.currentEntry != null &&
    activePlayerId === state.describerId
  ) {
    view.entry = entryWire(state.currentEntry)
  }
  return view
}

export function scoreboardWire(state: LocalEngineState): Scoreboard {
  let best = 0
  for (const score of Object.values(state.scores)) {
    if (score > best) {
      best = score
    }
  }
  const winners: string[] = []
  for (const teamId of state.teamOrder) {
    if ((state.scores[teamId] ?? 0) === best) {
      winners.push(teamId)
    }
  }
  return {
    cumulative: { ...state.scores },
    perRound: state.roundScores.map((round) => ({ ...round })),
    winners,
  }
}

export function toSnapshot(
  state: LocalEngineState,
  activePlayerId: string,
): Snapshot {
  const roster = state.players.map((player) => ({
    id: player.id,
    nickname: player.nickname,
    teamId: player.teamId,
    isHost: player.id === state.hostId,
    connected: true,
  }))
  const myEntries = state.submissions[activePlayerId] ?? []
  const snapshot: Snapshot = {
    id: state.id,
    joinCode: '',
    stage: state.stage,
    hostId: state.hostId,
    teams: state.teams,
    players: roster,
    entriesPerPlayer: state.entriesPerPlayer,
    turnDurationsSec: state.turnDurationsSec,
    intermissionDurationSec: state.intermissionDurationSec,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
    penaltyMode: state.penaltyMode,
    hatSize: state.hat.length,
    round: state.round,
    scores: state.scores,
  }
  if (state.stage === 'submission' || state.stage === 'configuration') {
    if (state.stage === 'submission') {
      snapshot.myEntries = [...myEntries]
      snapshot.submissionProgress = submissionProgress(state)
    }
  }
  if (state.stage === 'play' || state.stage === 'finished') {
    snapshot.myEntries = []
    snapshot.roundScores = state.roundScores.map((round) => ({ ...round }))
    if (state.intermissionUntil != null) {
      snapshot.intermissionDeadline = state.intermissionUntil
      snapshot.turn = undefined
    } else if (state.stage === 'play') {
      snapshot.turn = scopedTurnWire(state, activePlayerId)
      if (state.turnActive) {
        snapshot.turnScore = state.turnScore
        // Public guessed-this-Turn list (issue 73): got rows only, live Turn only (ADR 0002).
        snapshot.turnGuessed = turnGuessedTexts(state)
      }
      if (state.inRecap) {
        snapshot.turnRecap = turnRecapSummary(state, activePlayerId)
        // recapDeadline left unset: client owns the clock, no server auto-confirm (ADR 0006).
      }
    }
    if (state.stage === 'finished') {
      snapshot.scoreboard = scoreboardWire(state)
      // Fun-stats / awards payload, assembled only at the Finished Stage (issues 79, 80, ADR 0002).
      const stats = buildGameStats(state)
      if (stats) {
        snapshot.stats = stats
      }
      snapshot.turn = undefined
    }
  }
  return snapshot
}

/** Minimal GameView-shaped object for lobbyStartBlockReason. */
export function engineToGameView(state: LocalEngineState) {
  return {
    joinCode: '',
    stage: state.stage,
    teams: state.teams,
    players: state.players.map((player) => ({
      id: player.id,
      nickname: player.nickname,
      teamId: player.teamId,
      isHost: player.id === state.hostId,
      connected: true,
    })),
    hostId: state.hostId,
    youId: state.activePlayerId,
    seatedPlayerIds: state.players.map((player) => player.id),
    entriesPerPlayer: state.entriesPerPlayer,
    myEntries: state.submissions[state.activePlayerId] ?? [],
    submissionProgress:
      state.stage === 'submission' ? submissionProgress(state) : null,
    hatSize: state.hat.length,
    round: state.round,
    scores: state.scores,
    turn: null,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationsSec: state.turnDurationsSec,
    intermissionDurationSec: state.intermissionDurationSec,
    scoreboard: null,
    stats: null,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
    penaltyMode: state.penaltyMode,
    turnRecap: null,
    recapDeadline: null,
    turnPenaltyCount: 0,
    turnScore: 0,
  }
}
