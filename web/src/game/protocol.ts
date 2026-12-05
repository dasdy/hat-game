// Shared wire contract for online `/ws` and the local engine transport (ADR 0002, ADR 0006).
// Types here mirror the Go server (server/ws.go, server/game.go) and are the single reducer
// vocabulary for GameView. **Freeze policy:** extend this file only while landing online issues
// 01–06 (Configuration through Finished); treat the result as stable before heavy local-engine
// work in issues 14–15. When adding events or commands, update Go and TypeScript in the same
// change and mirror acceptance tests in both engines.

import type { DrawingTool, Stroke, StrokePoint } from '../drawing/types'

export type Stage = 'configuration' | 'submission' | 'play' | 'finished'

/** How Players are grouped during Play (ADR 0008). */
export type PlayFormat = 'teams' | 'freeForAll'

/** The Round 2 conveyance (issue 11, ADR 0005): gestures-only Charades or the shared Drawing canvas (default). */
export type Round2Mode = 'charades' | 'drawing'

/**
 * The penalty ruleset (issue 69, ADR 0014, amends 0009). Easy (default): the Describer's discard
 * deducts nothing and returns the Entry to the Hat immediately, redrawable this Turn — no Penalty
 * hold, no draw restriction, no recap row. Hard: ADR 0009 — −1, Penalty hold until the Turn
 * closes, then re-entry into the Hat unrestricted (ADR 0018). Frozen when the roster locks.
 */
export type PenaltyMode = 'easy' | 'hard'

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
export type TurnPhase = 'awaitingStart' | 'inProgress' | 'recap'

// `neutral` (issue 67): a Describer-set recap correction meaning no result — 0 Score, 0
// Penalty; the Entry re-enters the Hat with no draw restriction (ADR 0010, cross-ref ADR 0018).
export type TurnOutcome = 'got' | 'penalty' | 'missed' | 'neutral'

/** One row in the Turn recap log. `text` is Describer-only (ADR 0002). */
export interface TurnLogEntryWire {
  entryId: string
  text?: string
  outcome: TurnOutcome
  guesserId?: string
}

export interface TurnRecapSummary {
  reason?: 'timeout' | 'hatEmpty'
  turnScore: number
  wordsReturning: number
  log?: TurnLogEntryWire[]
}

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
  /** Server-owned recap auto-confirm deadline during `recap`. */
  recapDeadline?: number
  /**
   * Leftover Turn time (ms) a Round carry-over hands the same unit (issue 75, ADR 0016). Present
   * only in `awaitingStart` when a carry-over is pending: the same Describer keeps the Turn into the
   * next Round and resumes with this time instead of a full clock. The awaitingStart splash shows it.
   */
  carryRemainingMs?: number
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

/** How a stat callout's numeric `value` is formatted by the Finished UI (issues 79, 80). */
export type StatValueFormat = 'durationMs' | 'count'

/**
 * What a Finished-screen callout is about: a scoring participant (a Player, resolved to a nickname
 * client-side) or a literal Entry text. Entry text is public only at the Finished Stage — the whole
 * Game is over and every Entry is revealed (ADR 0002, 0012); it is never carried mid-game.
 */
export type StatSubject =
  | { kind: 'player'; playerId: string }
  | { kind: 'entry'; text: string }

/**
 * One award / fun-stat callout on the Finished screen (issues 79, 80). `code` selects the icon and
 * i18n label (`flow.finished.stats.<code>`); `subjects` holds one winner or several co-winners on a
 * tie. Extensible by design: a new stat is a new `code` plus its computation, never new layout.
 */
export interface StatCallout {
  code: string
  subjects: StatSubject[]
  value?: number
  valueFormat?: StatValueFormat
}

/**
 * The typed stats/awards payload attached to the Finished Stage (issues 79, 80). A flat, ordered
 * list the Finished screen renders as callout widgets; a callout is omitted entirely when no
 * confirmed data supports it (degenerate Games → empty list). Sibling of `Scoreboard`, carried
 * only where the scoreboard is (Finished only) so per-Entry text never leaks earlier.
 */
export interface GameStats {
  callouts: StatCallout[]
}

/** The scoped full state sent on connect and on a resnapshot request. */
export interface Snapshot {
  id: string
  joinCode: string
  stage: Stage
  hostId: string
  playFormat?: PlayFormat
  round2Mode?: Round2Mode
  penaltyMode?: PenaltyMode
  teams: TeamWire[]
  players: RosterPlayer[]
  /** Seconds allowed for one Turn once the Describer taps Start, one per Round (issue 85). */
  turnDurationsSec?: TurnDurationsSec
  /** Seconds of Turn recap auto-confirm backstop. */
  recapDurationSec?: number
  /** Seconds of scoreboard pause between Rounds. */
  intermissionDurationSec?: number
  entriesPerPlayer?: number
  myEntries?: EntryWire[]
  submissionProgress?: SubmissionProgress
  hatSize?: number
  round?: number
  scores?: Record<string, number>
  turn?: TurnWire
  /** Running net Score earned in the in-progress Turn, for a mid-Turn reconnect. */
  turnScore?: number
  /**
   * Text of the Entries guessed **this Turn** (issue 73). Public — a guessed Entry is no longer
   * secret (ADR 0002). Never includes Entries still in the Hat, in-hand, or in Penalty hold, nor
   * discarded/penalized Entries; resets each Turn.
   */
  turnGuessed?: string[]
  recapDeadline?: number
  turnRecap?: TurnRecapSummary
  /** Per-Round subtotals, present throughout Play so the scoreboard can render at any point. */
  roundScores?: Record<string, number>[]
  /** Set during a between-Rounds intermission: the unix-millis deadline the next Round advances at. */
  intermissionDeadline?: number
  /** Set only once the Game is Finished: the final tally. */
  scoreboard?: Scoreboard
  /** Set only once the Game is Finished: the fun-stats / awards payload (issues 79, 80). */
  stats?: GameStats
  /** The Drawing-canvas buffer for the in-hand Entry, present only during a Round 2 Drawing Turn (ADR 0005). */
  strokes?: Stroke[]
  /** Drawing-buffer generation; delayed relays from a previous Entry are ignored when this changes. */
  canvasGen?: number
}

/** Every server→client message. `seq` is the per-Game monotonic sequence for gap detection. */
export interface Envelope {
  seq: number
  type: ServerEventType
  payload?: unknown
  /** Server wall clock (unix millis) stamped at send time; used to sync the countdown clock. */
  serverTime?: number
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
  | 'playerRenamed'
  | 'settingsChanged'
  | 'stageChanged'
  | 'entrySubmitted'
  | 'entryEdited'
  | 'entryRemoved'
  | 'turnStarted'
  | 'entryGuessed'
  | 'entryPenalized'
  | 'turnEnded'
  | 'turnRecap'
  | 'turnRecapRevised'
  | 'turnRecapConfirmed'
  | 'roundEnded'
  | 'roundStarted'
  | 'seatsReclaimed'
  // Drawing-canvas relay (issue 11, ADR 0005). Out-of-band: these carry the current sequence
  // value without advancing it, so they are handled outside the sequenced delta fold.
  | 'strokeStarted'
  | 'strokePoints'
  | 'strokeEnded'
  | 'strokeFilled'
  | 'strokeUndone'
  | 'strokeCleared'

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

/** A seat's display name changed during Configuration (self or own-device seat). */
export interface PlayerRenamedPayload {
  playerId: string
  nickname: string
}

/**
 * One Turn length in seconds per Round (issue 85): index 0 is Round 1. Each value is the full
 * clock for its Round, not an override of a shared base.
 */
export type TurnDurationsSec = readonly [number, number, number]

export interface SettingsChangedPayload {
  entriesPerPlayer: number
  turnDurationsSec: TurnDurationsSec
  playFormat: PlayFormat
  round2Mode: Round2Mode
  penaltyMode: PenaltyMode
}

/** A relayed stroke open: the first sample renders immediately so a tap shows as a dot (issue 11). */
export interface StrokeStartedPayload {
  id: string
  tool?: DrawingTool
  color: string
  width: number
  point: StrokePoint
  canvasGen?: number
}

/** Appended samples for an open relayed stroke (issue 11). */
export interface StrokePointsPayload {
  id: string
  points: StrokePoint[]
  canvasGen?: number
}

/** A relayed stroke close (issue 11). The samples are already applied, so only the id is sent. */
export interface StrokeEndedPayload {
  id: string
  canvasGen?: number
}

export interface StrokeFilledPayload {
  id: string
  tool: 'fill'
  color: string
  point: StrokePoint
  canvasGen?: number
}

export interface StrokeUndonePayload {
  id: string
  canvasGen?: number
}

export interface StrokeClearedPayload {
  canvasGen?: number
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
  /** On the transition into Finished: the fun-stats / awards payload (issues 79, 80). */
  stats?: GameStats
}

/** The Describer tapped Start: the clock is running and (for the Describer) the Entry is in hand. */
export interface TurnStartedPayload {
  turn: TurnWire
  hatSize: number
  /** Running net Score earned this Turn so far (issue: live turn HUD); 0 at Start. */
  turnScore: number
  /** Drawing-buffer generation after the Entry draw wipe; live clients adopt it before stroke relays. */
  canvasGen?: number
}

/** "Got it": +1 to the active Team and the next Entry drawn (Describer-only) while the Turn runs. */
export interface EntryGuessedPayload {
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
  /** Running net Score earned this Turn so far (FFA aggregate: +2 Describer / +1 Guesser). */
  turnScore: number
  /**
   * Text of the just-guessed Entry (issue 73). Public — a guessed Entry is no longer secret
   * (ADR 0002); clients append it to the Turn's guessed list.
   */
  guessedText?: string
  /** Drawing-buffer generation after the next-Entry wipe. */
  canvasGen?: number
}

/** Penalty: −1 to the active scoring unit; the next Entry drawn (Describer-only) while the Turn runs. */
export interface EntryPenalizedPayload {
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
  /** Running net Score earned this Turn so far. */
  turnScore: number
  /** Drawing-buffer generation after the next-Entry wipe. */
  canvasGen?: number
}

/** The Turn ended: clock expired or the Hat had no drawable Entries (only Penalty hold remained). */
export interface TurnEndedPayload {
  reason: 'timeout' | 'hatExhausted'
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
}

/** Turn entered recap (timeout or Hat empty). Log is Describer-only. */
export interface TurnRecapPayload {
  reason?: 'timeout' | 'hatEmpty'
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
  turnScore: number
  wordsReturning: number
  recapDeadline: number
  log?: TurnLogEntryWire[]
}

export interface TurnRecapConfirmedPayload {
  turn: TurnWire
  hatSize: number
  scores: Record<string, number>
  /** Present when the confirmed Turn ended the Game. */
  stage?: Stage
  scoreboard?: Scoreboard
  /** Present when the confirmed Turn ended the Game: the fun-stats / awards payload (issues 79, 80). */
  stats?: GameStats
  /** Present when the confirmed Turn ended a (non-final) Round: drives the intermission directly. */
  round?: number
  roundScores?: Record<string, number>[]
  intermissionDeadline?: number
}

export interface ReviseTurnOutcomePayload {
  revisions: {
    entryId: string
    outcome: TurnOutcome
    guesserId?: string
  }[]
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

/** An author edited one of their own not-yet-sealed Entries (issue 70). `entry` is
 * author-private and scoped away for non-authors, exactly like {@link EntrySubmittedPayload}. */
export interface EntryEditedPayload {
  playerId: string
  count: number
  done: boolean
  entry?: EntryWire
}

/** An author deleted one of their own not-yet-sealed Entries (issue 70). Carries only the
 * opaque Entry `id` (not secret text) plus recomputed progress. */
export interface EntryRemovedPayload {
  playerId: string
  id: string
  count: number
  done: boolean
}

export interface ErrorPayload {
  code: string
}

/** Client→server command. Validated against the Game's current stage before it takes effect. */
export interface Command {
  type: ClientCommandType | DevCommandType
  payload?: unknown
}

export type ClientCommandType =
  | 'join'
  | 'requestSnapshot'
  | 'pickTeam'
  | 'assignTeam'
  | 'renameTeam'
  | 'renamePlayer'
  | 'addTeam'
  | 'removeTeam'
  | 'updateSettings'
  | 'setPlayFormat'
  | 'resetAssignments'
  | 'shuffleAssignments'
  | 'lockRoster'
  | 'rematch'
  | 'submitEntry'
  | 'editEntry'
  | 'removeEntry'
  | 'startPlay'
  | 'startNextRound'
  | 'startTurn'
  | 'gotIt'
  | 'penalty'
  | 'confirmTurnRecap'
  | 'reviseTurnOutcome'
  | 'addPlayer'
  | 'removePlayer'
  | 'activatePlayer'
  | 'reclaimSeats'
  | 'strokeStart'
  | 'strokePoints'
  | 'strokeEnd'
  | 'strokeFill'
  | 'strokeUndo'
  | 'strokeClear'

// --- developer mode (issue 78, ADR 0017) ---
// Fast-forward shortcuts for hand-testing, kept OUT of the canonical ClientCommandType vocabulary
// (they are not in the Go commandHandlers map either — see protocolContract.test.ts). Online: the
// server honors them only when started with HAT_DEV_MODE, rejecting them as UNKNOWN_COMMAND
// otherwise. Local: handled by the client engine. The client dev surface is import.meta.env.DEV-
// gated, so real players never reach them.
export type DevCommandType =
  | 'devSkipTimer'
  | 'devJumpToRound'
  | 'devJumpToFinished'
  | 'devFillEntries'
  // Jump straight to Finished with representative FAKE fun-stats seeded (issues 79, 80) so the
  // Finished-screen stats surface can be previewed without playing a full Game. Distinct from
  // devJumpToFinished, which finishes the real Game with whatever real (usually empty) stats exist.
  | 'devDemoFinished'

export interface JoinPayload {
  nickname: string
  rejoinToken?: string
  /** Per-browser dedupe key for the first-join race (issue 19); see readOrCreateClientKey. */
  clientKey?: string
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

export interface RenamePlayerPayload {
  playerId: string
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
  /** All three Rounds at once; the engines reject a partial or out-of-bounds set. */
  turnDurationsSec?: TurnDurationsSec
  round2Mode?: Round2Mode
  penaltyMode?: PenaltyMode
}

/** Client→server drawing-canvas frames (issue 11). Only the active Drawing Describer's are honored. */
export interface StrokeStartPayload {
  id: string
  tool?: DrawingTool
  color: string
  width: number
  point: StrokePoint
}

export interface StrokePointsCommandPayload {
  id: string
  points: StrokePoint[]
}

export interface StrokeEndPayload {
  id: string
}

export interface StrokeFillPayload {
  id: string
  color: string
  point: StrokePoint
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

export interface EditEntryPayload {
  id: string
  text: string
}

export interface RemoveEntryPayload {
  id: string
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
