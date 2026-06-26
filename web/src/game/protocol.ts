// Shared wire contract for online `/ws` and the local engine transport (ADR 0002, ADR 0006).
// Types here mirror the Go server (server/ws.go, server/game.go) and are the single reducer
// vocabulary for GameView. **Freeze policy:** extend this file only while landing online issues
// 01–06 (Configuration through Finished); treat the result as stable before heavy local-engine
// work in issues 14–15. When adding events or commands, update Go and TypeScript in the same
// change and mirror acceptance tests in both engines.

export type Stage = 'configuration' | 'submission' | 'play' | 'finished'

/** How Players are grouped during Play (ADR 0008). */
export type PlayFormat = 'teams' | 'freeForAll'

/** A Team as seen in the lobby snapshot and team deltas. */
export interface TeamWire {
  id: string
  name: string
}

/** A Player as seen in the roster. The secret rejoin token is never part of this view. */
export interface RosterPlayer {
  id: string
  nickname: string
  teamId: string
  isHost: boolean
  /** False while the seat is held without a live socket (dropped, awaiting reconnect). */
  connected: boolean
}

/** An author-private Entry during Submission (scoped to the author only). */
export interface EntryWire {
  id: string
  text: string
}

export interface SubmissionPlayerProgress {
  playerId: string
  count: number
  done: boolean
}

export interface SubmissionProgress {
  doneCount: number
  totalPlayers: number
  players: SubmissionPlayerProgress[]
}

/** The phase of the current Turn during Play. */
export type TurnPhase = 'awaitingStart' | 'inProgress'

/**
 * The current Turn. `entry` is the in-hand Entry and is present only in the Describer's
 * snapshot and events — never sent to guessers or watchers (hard invariant, ADR 0002).
 */
export interface TurnWire {
  phase: TurnPhase
  teamId: string
  describerId: string
  /** Server-owned deadline as unix milliseconds; present only while `inProgress`. */
  deadline?: number
  /** Describer-only: the Entry to convey this Turn. */
  entry?: EntryWire
}

/**
 * The final tally sent when a Game finishes: each Team's cumulative Score, the per-Round subtotals
 * (index 0 is Round 1), and the winning Team IDs (more than one on a tie — co-winners).
 */
export interface Scoreboard {
  cumulative: Record<string, number>
  perRound: Record<string, number>[]
  winners: string[]
}

/** The scoped full state sent on connect and on a resnapshot request. */
export interface Snapshot {
  id: string
  joinCode: string
  stage: Stage
  hostId: string
  playFormat?: PlayFormat
  teams: TeamWire[]
  players: RosterPlayer[]
  /** Seconds allowed for one Turn once the Describer taps Start. */
  turnDurationSec?: number
  /** Seconds of scoreboard pause between Rounds. */
  intermissionDurationSec?: number
  entriesPerPlayer?: number
  myEntries?: EntryWire[]
  submissionProgress?: SubmissionProgress
  hatSize?: number
  round?: number
  scores?: Record<string, number>
  turn?: TurnWire
  /** Per-Round subtotals, present throughout Play so the scoreboard can render at any point. */
  roundScores?: Record<string, number>[]
  /** Set during a between-Rounds intermission: the unix-millis deadline the next Round advances at. */
  intermissionDeadline?: number
  /** Set only once the Game is Finished: the final tally. */
  scoreboard?: Scoreboard
}

/** Every server→client message. `seq` is the per-Game monotonic sequence for gap detection. */
export interface Envelope {
  seq: number
  type: ServerEventType
  payload?: unknown
}

export type ServerEventType =
  | 'snapshot'
  | 'welcome'
  | 'error'
  | 'playerJoined'
  | 'playerRemoved'
  | 'playerDisconnected'
  | 'hostChanged'
  | 'gameEnded'
  | 'teamAdded'
  | 'teamRemoved'
  | 'teamRenamed'
  | 'playerTeamChanged'
  | 'settingsChanged'
  | 'stageChanged'
  | 'entrySubmitted'
  | 'turnStarted'
  | 'entryGuessed'
  | 'turnEnded'
  | 'roundEnded'
  | 'roundStarted'
  | 'seatsReclaimed'

/** Private ack delivered only to the joining connection; carries the secret rejoin token. */
export interface WelcomePayload {
  playerId: string
  rejoinToken: string
}

/** A new seat, or a held seat reclaimed by its rejoin token (folded as an in-place upsert). */
export interface PlayerJoinedPayload {
  player: RosterPlayer
  hostId: string
}

/** A seat whose socket dropped; held in the roster, marked disconnected. Host is unaffected. */
export interface PlayerDisconnectedPayload {
  playerId: string
}

/** A seat permanently removed from the roster during Configuration (issue 20). */
export interface PlayerRemovedPayload {
  playerId: string
}

/** The Host role moved to another connected Player after the dropped Host's grace window. */
export interface HostChangedPayload {
  hostId: string
}

export interface TeamAddedPayload {
  team: TeamWire
}

export interface TeamRemovedPayload {
  teamId: string
}

export interface TeamRenamedPayload {
  teamId: string
  name: string
}

export interface PlayerTeamChangedPayload {
  playerId: string
  teamId: string
}

export interface SettingsChangedPayload {
  entriesPerPlayer: number
  turnDurationSec: number
  playFormat: PlayFormat
}

export interface StageChangedPayload {
  stage: Stage
  hatSize?: number
  /** The per-player Entry quota, sent on the lock into Submission so the writer UI never flashes a 0 limit. */
  entriesPerPlayer?: number
  /** On the lock into Play: the opening Round, zeroed Scores, and the first Turn (awaiting Start). */
  round?: number
  scores?: Record<string, number>
  turn?: TurnWire
  /** On the transition into Finished: the final tally. */
  scoreboard?: Scoreboard
}

/** The Describer tapped Start: the clock is running and (for the Describer) the Entry is in hand. */
export interface TurnStartedPayload {
  turn: TurnWire
  hatSize: number
}

/** "Got it": +1 to the active Team and the next Entry drawn (Describer-only) while the Turn runs. */
export interface EntryGuessedPayload {
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
}

/** The Turn ended because the server clock expired; the in-hand Entry returned to the Hat. */
export interface TurnEndedPayload {
  reason: 'timeout'
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
}

/**
 * A non-final Round completed (the Hat emptied): a scoreboard intermission precedes the
 * auto-advance to the next Round. `round` is the Round that just finished.
 */
export interface RoundEndedPayload {
  round: number
  scores: Record<string, number>
  roundScores: Record<string, number>[]
  /** Unix-millis deadline the next Round auto-advances at. */
  intermissionDeadline: number
}

/** The server clock auto-advanced to the next Round: the Hat is refilled and the next Team is up. */
export interface RoundStartedPayload {
  round: number
  hatSize: number
  scores: Record<string, number>
  turn: TurnWire
}

export interface EntrySubmittedPayload {
  playerId: string
  count: number
  done: boolean
  entry?: EntryWire
}

export interface ErrorPayload {
  code: string
}

/** Client→server command. Validated against the Game's current stage before it takes effect. */
export interface Command {
  type: ClientCommandType
  payload?: unknown
}

export type ClientCommandType =
  | 'join'
  | 'requestSnapshot'
  | 'pickTeam'
  | 'assignTeam'
  | 'renameTeam'
  | 'addTeam'
  | 'removeTeam'
  | 'updateSettings'
  | 'setPlayFormat'
  | 'lockRoster'
  | 'submitEntry'
  | 'startPlay'
  | 'startTurn'
  | 'gotIt'
  | 'addPlayer'
  | 'removePlayer'
  | 'activatePlayer'
  | 'reclaimSeats'

export interface JoinPayload {
  nickname: string
  rejoinToken?: string
}

export interface PickTeamPayload {
  teamId: string
}

export interface AssignTeamPayload {
  playerId: string
  teamId: string
}

export interface RenameTeamPayload {
  teamId: string
  name: string
}

export interface AddTeamPayload {
  name?: string
}

export interface RemoveTeamPayload {
  teamId: string
}

export interface UpdateSettingsPayload {
  entriesPerPlayer?: number
  turnDurationSec?: number
}

export interface SetPlayFormatPayload {
  playFormat: PlayFormat
}

/** The credited Guesser for a Free-for-all "Got it" (issue 17); omitted in Teams. */
export interface GotItPayload {
  guesserId: string
}

export interface SubmitEntryPayload {
  text: string
}

export interface AddPlayerPayload {
  nickname: string
}

export interface RemovePlayerPayload {
  playerId: string
}

export interface ActivatePlayerPayload {
  playerId: string
}

export interface ReclaimSeatsPayload {
  rejoinTokens: string[]
  activePlayerId?: string
}

export interface SeatsReclaimedPayload {
  bound: { playerId: string; rejoinToken: string }[]
  failed: { token: string; code: string }[]
  activePlayerId: string
}
