// Local engine state shape and shared constants (ADR 0006).
// Owns: the canonical LocalEngineState type, entry/player value types, and the
// engine-wide tuning constants. Pure declarations — no runtime behavior — so
// every other engine module can depend on this without cycles.
//
// ADR 0006 intentional gaps reflected here: there is no turnRecap/recapDeadline
// field (local advances straight through `turnEnded`) and no drawing state
// (Round 2 charades/drawing is honor-system; no stroke buffer in the local v1).

import type {
  Envelope,
  EntryWire,
  PlayFormat,
  Round2Mode,
  Stage,
  TeamWire,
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
  submissions: Record<string, EntryWire[]>
  hat: HatEntry[]
  round: number
  scores: Record<string, number>
  sealedEntries: HatEntry[]
  penaltyHold: HatEntry[]
  turnPenaltyCount: number
  turnScore: number
  teamOrder: string[]
  activeTeamIdx: number
  teamTurns: Record<string, number>
  describerId: string
  turnActive: boolean
  currentEntry: HatEntry | null
  deadline: number | null
  intermissionUntil: number | null
  roundScores: Record<string, number>[]
}

export type EngineResult =
  | { ok: true; state: LocalEngineState; events: Envelope[] }
  | { ok: false; code: string }

export const DEFAULT_ENTRIES = 5
export const DEFAULT_TURN_SEC = 60
export const DEFAULT_INTERMISSION_SEC = 8
export const TOTAL_ROUNDS = 3
