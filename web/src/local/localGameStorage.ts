// Client-side persistence for one in-progress Local game (issue 13). Separate from online
// rejoin tokens in storage.ts — never mix hat.localGame with hat.rejoin.*.

import { hasLocalStorage } from '../safeStorage'

export const LOCAL_GAME_KEY = 'hat.localGame'

export type LocalStage = 'configuration' | 'submission' | 'play'

export interface LocalPlayer {
  id: string
  nickname: string
  isHost: boolean
}

export interface PersistedLocalGame {
  version: 1
  id: string
  stage: LocalStage
  createdAt: number
  lastProgressAt: number
  players: LocalPlayer[]
}

function parsePersisted(raw: string | null): PersistedLocalGame | null {
  if (!raw) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    const candidate = parsed as Record<string, unknown>
    if (
      candidate.version === 1 &&
      typeof candidate.id === 'string' &&
      typeof candidate.stage === 'string' &&
      typeof candidate.createdAt === 'number' &&
      typeof candidate.lastProgressAt === 'number' &&
      Array.isArray(candidate.players)
    ) {
      return candidate as unknown as PersistedLocalGame
    }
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
