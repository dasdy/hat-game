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

/** Hat pool entry; draw restrictions are engine-internal (ADR 0009). */
export interface HatEntry {
  id: string
  text: string
  restrictedFromUnitId?: string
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
  deadline: number | null
  intermissionUntil: number | null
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
