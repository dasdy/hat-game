import { MIN_PLAYERS_PER_TEAM } from './lobbyBounds'
import {
  DEFAULT_TURN_DURATIONS_SEC,
  turnDurationSecForRound,
} from './turnDurations'
import type {
  EntryWire,
  GameStats,
  PenaltyMode,
  PlayFormat,
  RosterPlayer,
  Round2Mode,
  Scoreboard,
  SubmissionProgress,
  Stage,
  TeamWire,
  TurnDurationsSec,
  TurnWire,
  TurnRecapSummary,
} from './protocol'

/**
 * An author's own Submission Entry as held in the view. `pending` marks an Entry added
 * optimistically whose server echo hasn't confirmed it yet (issue 81); it is never on the wire
 * (`EntryWire` has no such field) and is cleared once the echo reconciles.
 */
export type MyEntry = EntryWire & { pending?: boolean }

/** The folded, render-ready view of a Game maintained from snapshot + events. */
export interface GameView {
  joinCode: string
  stage: Stage
  teams: TeamWire[]
  players: RosterPlayer[]
  hostId: string
  /** Active Player on this device (issue 10); drives scoped views and commands. */
  youId: string | null
  /** Every Player seat on this WebSocket (issue 10). */
  seatedPlayerIds: string[]
  entriesPerPlayer: number
  myEntries: MyEntry[]
  submissionProgress: SubmissionProgress | null
  hatSize: number
  round: number
  scores: Record<string, number>
  turn: TurnWire | null
  /** Penalties marked during the current in-progress Turn (issue 37). */
  turnPenaltyCount?: number
  /** Running net Score earned during the current in-progress Turn (live turn HUD). */
  turnScore?: number
  /**
   * Text of the Entries guessed **this Turn** (issue 73). Public — a guessed Entry is no longer
   * secret (ADR 0002). Never Entries in the Hat, in-hand, or Penalty hold, nor discarded/penalized
   * ones; resets each Turn. Absent/empty outside a live Turn (optional, like turnScore).
   */
  turnGuessed?: string[]
  roundScores: Record<string, number>[]
  intermissionDeadline: number | null
  turnDurationsSec: TurnDurationsSec
  intermissionDurationSec: number
  scoreboard: Scoreboard | null
  /** Set only once the Game is Finished: the fun-stats / awards payload (issues 79, 80). */
  stats: GameStats | null
  playFormat: PlayFormat
  round2Mode: Round2Mode
  penaltyMode: PenaltyMode
  /** Aggregate Turn recap view (log is Describer-only). */
  turnRecap: TurnRecapSummary | null
  recapDeadline: number | null
  /**
   * Server-minus-client clock skew in ms (serverTime − Date.now()), stamped onto the emitted view
   * by the online connection. Countdowns add it to Date.now() so server-owned deadlines render
   * correctly despite local clock drift (ADR 0002). Absent/0 for the local engine (client owns
   * its own clock).
   */
  clockOffsetMs?: number
}

export interface LobbyStartBlockReason {
  key: string
  params?: Record<string, string | number>
}

export const emptyGameView: GameView = {
  joinCode: '',
  stage: 'configuration',
  teams: [],
  players: [],
  hostId: '',
  youId: null,
  seatedPlayerIds: [],
  entriesPerPlayer: 5,
  myEntries: [],
  submissionProgress: null,
  hatSize: 0,
  round: 0,
  scores: {},
  turn: null,
  turnPenaltyCount: 0,
  turnScore: 0,
  turnGuessed: [],
  roundScores: [],
  intermissionDeadline: null,
  turnDurationsSec: DEFAULT_TURN_DURATIONS_SEC,
  intermissionDurationSec: 8,
  scoreboard: null,
  stats: null,
  playFormat: 'teams',
  round2Mode: 'drawing',
  penaltyMode: 'easy',
  turnRecap: null,
  recapDeadline: null,
  clockOffsetMs: 0,
}

/** Returns an i18n key when the roster cannot be locked yet, or null when start is allowed. */
export function lobbyStartBlockReason(
  view: GameView,
): LobbyStartBlockReason | null {
  if (view.stage !== 'configuration') {
    return null
  }
  if (view.playFormat === 'freeForAll') {
    if (view.players.length < MIN_PLAYERS_PER_TEAM) {
      return {
        key: 'flow.lobby.startBlockedFFA',
        params: { count: view.players.length },
      }
    }
    return null
  }
  const unassigned = view.players.filter((player) => player.teamId === '')
  if (unassigned.length > 0) {
    return {
      key: 'flow.lobby.startBlockedUnassigned',
      params: { count: unassigned.length },
    }
  }
  for (const team of view.teams) {
    const count = view.players.filter(
      (player) => player.teamId === team.id,
    ).length
    if (count < MIN_PLAYERS_PER_TEAM) {
      return {
        key: 'flow.lobby.startBlockedTeam',
        params: { team: team.name, count },
      }
    }
  }
  return null
}

/** Roster-wide submission progress merged with any known per-player counts. */
export function rosterSubmissionProgress(
  players: RosterPlayer[],
  existing: SubmissionProgress | null,
): SubmissionProgress {
  const byId = new Map(
    (existing?.players ?? []).map((player) => [player.playerId, player]),
  )
  const rosterPlayers = players.map((player) => {
    const known = byId.get(player.id)
    return known ?? { playerId: player.id, count: 0, done: false }
  })
  const doneCount = rosterPlayers.filter((player) => player.done).length
  return {
    doneCount,
    totalPlayers: players.length,
    players: rosterPlayers,
  }
}

/** True when every roster Player has submitted all N Entries during Submission. */
export function allPlayersSubmitted(view: GameView): boolean {
  if (view.stage !== 'submission' || view.players.length === 0) {
    return false
  }
  const progress = rosterSubmissionProgress(
    view.players,
    view.submissionProgress,
  )
  return progress.doneCount === progress.totalPlayers
}

/** Whether this client may send Host commands (ADR 0007 shared-device Host seat). */
/** The current Round's full Turn length: the timer dial's full circle (issue 85). */
export function currentTurnDurationSec(view: GameView): number {
  return turnDurationSecForRound(view.turnDurationsSec, view.round)
}

export function canHostCommands(view: GameView): boolean {
  if (!view.hostId) {
    return false
  }
  if (view.youId === view.hostId) {
    return true
  }
  return view.seatedPlayerIds.includes(view.hostId)
}

/** Keep each player's isHost flag consistent with the authoritative hostId. */
export function reconcileHost(view: GameView): GameView {
  return {
    ...view,
    players: view.players.map((player) => ({
      ...player,
      isHost: player.id === view.hostId,
    })),
  }
}
