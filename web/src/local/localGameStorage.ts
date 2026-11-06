// Client-side persistence for one in-progress Local game (issues 13–14). Separate from online
// rejoin tokens in storage.ts — never mix hat.localGame with hat.rejoin.*.

import type {
  EntryWire,
  PenaltyMode,
  PlayFormat,
  Round2Mode,
  Stage,
  TeamWire,
  TurnDurationsSec,
} from '../game/protocol'
import type {
  GameTelemetry,
  RecapPendingBoundary,
  TurnLogEntry,
} from './engine/types'
import { hasLocalStorage } from '../safeStorage'

export const LOCAL_GAME_KEY = 'hat.localGame'

export type LocalStage = Stage

export interface LocalPlayerPersisted {
  id: string
  nickname: string
  teamId: string
  isHost: boolean
}

export interface PersistedLocalGameV1 {
  version: 1
  id: string
  stage: LocalStage
  createdAt: number
  lastProgressAt: number
  players: { id: string; nickname: string; isHost: boolean }[]
}

export interface PersistedLocalGameV2 {
  version: 2
  id: string
  stage: LocalStage
  createdAt: number
  lastProgressAt: number
  hostId: string
  activePlayerId: string
  rosterLocked: boolean
  teams: TeamWire[]
  players: LocalPlayerPersisted[]
  entriesPerPlayer: number
  turnDurationsSec: TurnDurationsSec
  intermissionDurationSec: number
  playFormat: PlayFormat
  round2Mode: Round2Mode
  /** Penalty ruleset (issue 69) — absent in games persisted before penalty modes; defaults to Easy. */
  penaltyMode?: PenaltyMode
  submissions: Record<string, EntryWire[]>
  hat: EntryWire[]
  seq: number
  /** Play fields (issue 15) — absent in games persisted before Play. */
  round?: number
  scores?: Record<string, number>
  sealedEntries?: EntryWire[]
  penaltyHold?: EntryWire[]
  turnPenaltyCount?: number
  turnScore?: number
  teamOrder?: string[]
  /** Frozen per-Team Describer order (issue 71) — absent in games persisted before the shuffle. */
  memberOrder?: Record<string, string[]>
  activeTeamIdx?: number
  teamTurns?: Record<string, number>
  describerId?: string
  turnActive?: boolean
  currentEntry?: EntryWire | null
  deadline?: number | null
  intermissionUntil?: number | null
  roundScores?: Record<string, number>[]
  /** Recap fields (issue 76) — absent in games persisted before Turn recap landed locally. */
  turnLog?: TurnLogEntry[]
  scoresAtTurnStart?: Record<string, number> | null
  roundScoresAtTurnStart?: Record<string, number> | null
  recapReason?: 'timeout' | 'hatEmpty' | null
  recapPendingBoundary?: RecapPendingBoundary | null
  inRecap?: boolean
  /** Round carry-over leftover time (issue 75) — absent in games persisted before it landed. */
  carryRemainingMs?: number
  /** When the in-hand Entry was drawn (issues 79, 80) — absent before fun-stats telemetry landed. */
  drawnAt?: number | null
  /** Fun-stats accumulator (issues 79, 80) — absent before it landed; defaults to empty on restore. */
  telemetry?: GameTelemetry
}

export type PersistedLocalGame = PersistedLocalGameV2

function parsePersisted(raw: string | null): PersistedLocalGame | null {
  if (!raw) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    const candidate = parsed as Record<string, unknown>
    if (candidate.version === 2) {
      return candidate as unknown as PersistedLocalGameV2
    }
    // v1 stub games from issue 13 are treated as absent — user starts fresh.
  } catch {
    // Corrupt payload — treat as absent.
  }
  return null
}

export function readLocalGame(): PersistedLocalGame | null {
  if (!hasLocalStorage()) {
    return null
  }
  return parsePersisted(localStorage.getItem(LOCAL_GAME_KEY))
}

export function writeLocalGame(game: PersistedLocalGame): void {
  if (!hasLocalStorage()) {
    return
  }
  localStorage.setItem(LOCAL_GAME_KEY, JSON.stringify(game))
}

export function clearLocalGame(): void {
  if (!hasLocalStorage()) {
    return
  }
  localStorage.removeItem(LOCAL_GAME_KEY)
}

export function hasLocalGame(): boolean {
  return readLocalGame() !== null
}
