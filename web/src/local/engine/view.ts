// Read projections: engine state to wire snapshot and event payload builders.
// Owns: toSnapshot (the full client view per active player), the TurnWire /
// Scoreboard / submission-progress builders reused inside command events, and
// engineToGameView (a GameView-shaped adapter for lobbyStartBlockReason).
//
// ADR 0006 gaps surfaced here: TurnWire has no recap phase and the GameView
// adapter reports turnRecap/recapDeadline as null — local skips Turn recap
// (ADR 0010) and ships no drawing state.
//
// Secret Entry text (ADR 0002, 0012): scopedTurnWire only attaches the in-hand
// Entry when the requesting active player is the Describer; never for others.

import type {
  EntryWire,
  Scoreboard,
  Snapshot,
  TurnWire,
} from '../../game/protocol'
import type { HatEntry, LocalEngineState } from './types'
import { activeTeamId } from './rotation'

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
  // Phase model parity with online engine tracked in issue 39 / local issues 15–18.
  const view: TurnWire = {
    phase: state.turnActive ? 'inProgress' : 'awaitingStart',
    teamId: activeTeamId(state),
    describerId: state.describerId,
  }
  if (state.turnActive && state.deadline != null) {
    view.deadline = state.deadline
  }
  return view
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
    turnDurationSec: state.turnDurationSec,
    intermissionDurationSec: state.intermissionDurationSec,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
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
      }
    }
    if (state.stage === 'finished') {
      snapshot.scoreboard = scoreboardWire(state)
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
    turnDurationSec: state.turnDurationSec,
    intermissionDurationSec: state.intermissionDurationSec,
    scoreboard: null,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
    turnRecap: null,
    recapDeadline: null,
    turnPenaltyCount: 0,
    turnScore: 0,
  }
}
