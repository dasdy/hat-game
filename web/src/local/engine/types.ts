// Local engine state shape and shared constants (ADR 0006).
// Owns: the canonical LocalEngineState type, entry/player value types, and the
// engine-wide tuning constants. Pure declarations — no runtime behavior — so
// every other engine module can depend on this without cycles.
//
// ADR 0006/0010: a closed Turn now enters a client-owned `recap` phase before
// rotation advances (issue 76), mirroring the online engine. There is no
// server recap timeout — the client owns the clock (ADR 0006), so recap carries
// no deadline and waits for the Describer's confirm (the no-progress reaper is
// the backstop). No drawing state (Round 2 charades/drawing is honor-system).

import type {
  Envelope,
  EntryWire,
  PenaltyMode,
  PlayFormat,
  Round2Mode,
  Stage,
  TeamWire,
  TurnOutcome,
} from '../../game/protocol'

export interface LocalPlayer {
  id: string
  nickname: string
  teamId: string
  isHost: boolean
}

/**
 * Hat pool entry. A hard-mode Penalty only holds an Entry out of the Hat for the current Turn
 * (Penalty hold); it re-enters unrestricted on Turn close (ADR 0018), so there is no per-Entry
 * draw restriction.
 */
export interface HatEntry {
  id: string
  text: string
}

/**
 * One provisional row of the current Turn's recap log (ADR 0010). Live Got it /
 * Penalty / timeout append rows here; the Describer can revise them in recap
 * before confirm. `text` is Describer-only — never surfaced to other seats (ADR
 * 0002); see toSnapshot scoping.
 */
export interface TurnLogEntry {
  entryId: string
  text: string
  outcome: TurnOutcome
  guesserId?: string
  /**
   * How long the Entry spent in the Describer's hand on this draw (ms), for fun-stats telemetry
   * (issues 79, 80). Client owns the clock (ADR 0006). Server-internal analogue keeps this off the
   * wire; here it lives on the state row and is never surfaced to non-Describer seats.
   */
  inHandMs?: number
  /**
   * Turn clock left (ms) at a LIVE Got it, for the Clutch award (issue 85). Only got rows recorded
   * during play carry a positive value; a recap-credited missed→got row keeps it unset. Client owns
   * the clock (ADR 0006); kept off the wire like `inHandMs`.
   */
  remainingMs?: number
}

/**
 * One Entry's guessing telemetry across the whole Game, keyed by Entry TEXT (issues 79, 80). Only
 * in-hand intervals ending in a confirmed Got it feed the guess metrics; Penalty-hold and inter-draw
 * Hat time are excluded because each interval is measured per draw. Mirrors the Go `entryTelemetry`.
 */
export interface EntryTelemetry {
  sumGuessMs: number
  guessCount: number
  drawCount: number
  fastestGuessMs: number | null
  slowestGuessMs: number | null
  unguessedEnd: number
}

/**
 * One Player's per-Player awards across the Game (issues 79, 80). Despite the name it also carries
 * the Player's guessing tally (`guessedCount`) so every Finished-screen award keys off one per-Player
 * record. Mirrors Go `describerTelemetry`.
 */
export interface DescriberTelemetry {
  gotCount: number
  turnsDescribed: number
  /** Σ in-hand ms of this Player's confirmed Got it — Quickest Describer. */
  sumGotMs: number
  /** Confirmed Got it credited to this Player as Guesser (FFA only) — Sharpest Guesser. */
  guessedCount: number
  /** Σ in-hand ms of this Player's confirmed Got it as Guesser (FFA only) — Lightning Guesser. */
  sumGuessedMs: number
  /**
   * Fumble tally — Butterfingers. Hard mode: penalties folded from the confirmed recap log (so recap
   * corrections adjust it); Easy mode: discards counted live at discard time (no log row). A Game is
   * one mode (frozen at roster lock), so the two sources never mix.
   */
  penaltyCount: number
  /**
   * Least Turn clock left (ms) at any confirmed Got it this Player described — Clutch (issue 85). 0
   * means unset (no positive live capture); folded from confirmed got rows so a recap revert stops
   * counting it. Mirrors Go `describerTelemetry.MinGotRemainingMs`.
   */
  minGotRemainingMs: number
}

/** Game-wide fun-stats accumulator, folded from the confirmed recap log (issues 79, 80). */
export interface GameTelemetry {
  entries: Record<string, EntryTelemetry>
  describers: Record<string, DescriberTelemetry>
}

/**
 * What a closed Turn does once the Describer confirms recap (ADR 0010). Mirrors
 * the online pending boundary: `turnEnded` rotates to the next unit within the
 * Round (the online `continue` case), `roundEnded` opens the intermission, and
 * `finished` ends the Game.
 */
export type RecapPendingBoundary = 'turnEnded' | 'roundEnded' | 'finished'

export interface LocalEngineState {
  id: string
  seq: number
  stage: Stage
  createdAt: number
  lastProgressAt: number
  hostId: string
  activePlayerId: string
  rosterLocked: boolean
  teams: TeamWire[]
  players: LocalPlayer[]
  entriesPerPlayer: number
  turnDurationSec: number
  intermissionDurationSec: number
  playFormat: PlayFormat
  round2Mode: Round2Mode
  penaltyMode: PenaltyMode
  submissions: Record<string, EntryWire[]>
  hat: HatEntry[]
  round: number
  scores: Record<string, number>
  sealedEntries: HatEntry[]
  penaltyHold: HatEntry[]
  turnPenaltyCount: number
  turnScore: number
  teamOrder: string[]
  /**
   * Each Team's frozen Describer rotation order (Team ID → member Player IDs), shuffled once at
   * startPlay (issue 71, ADR 0015) and carried forward across Rounds. Teams format only; empty in
   * Free-for-all, where the rotation unit is itself the Describer.
   */
  memberOrder: Record<string, string[]>
  activeTeamIdx: number
  teamTurns: Record<string, number>
  describerId: string
  turnActive: boolean
  currentEntry: HatEntry | null
  /** When the current in-hand Entry was drawn (unix ms), to measure its in-hand interval at the
   * outcome for fun-stats telemetry (issues 79, 80). null between draws. Client owns the clock. */
  drawnAt: number | null
  deadline: number | null
  intermissionUntil: number | null
  /** Game-wide fun-stats accumulator, folded from the confirmed recap log at confirm (issues 79, 80). */
  telemetry: GameTelemetry
  roundScores: Record<string, number>[]
  /** Provisional per-Entry outcomes for the current Turn, authority for recap scoring (ADR 0010). */
  turnLog: TurnLogEntry[]
  /** Cumulative Scores snapshot at Turn start; recap recomputes from this baseline + the log. */
  scoresAtTurnStart: Record<string, number> | null
  /** Current Round's subtotal snapshot at Turn start; recap recomputes from this baseline + the log. */
  roundScoresAtTurnStart: Record<string, number> | null
  /** Why the Turn ended, surfaced in the recap summary; null outside recap. */
  recapReason: 'timeout' | 'hatEmpty' | null
  /** What confirm does with the closed Turn; null outside recap. */
  recapPendingBoundary: RecapPendingBoundary | null
  /** True while the Turn is in recap: rotation is paused until the Describer confirms (ADR 0010). */
  inRecap: boolean
  /**
   * Leftover Turn time (ms) carried into the next Round when the active unit empties the Hat
   * mid-Turn (issue 75, ADR 0016): the same unit keeps describing with only the time it had left.
   * Captured (deadline − now) when a Turn enters recap having emptied the Hat while the clock ran,
   * consumed by the next handleStartTurn (deadline offset instead of the full duration). 0 outside
   * a carry-over — a fresh Turn gets the full clock. Mirrors the online `CarryRemaining`.
   */
  carryRemainingMs: number
}

export type EngineResult =
  | { ok: true; state: LocalEngineState; events: Envelope[] }
  | { ok: false; code: string }

export const DEFAULT_ENTRIES = 5
export const DEFAULT_TURN_SEC = 60
export const DEFAULT_INTERMISSION_SEC = 8
export const TOTAL_ROUNDS = 3
