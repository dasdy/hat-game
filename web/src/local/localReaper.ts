// Client idle reapers for Local games — mirrors server/reaper.go TTLs (issue 13).

import type { PersistedLocalGame } from './localGameStorage'

/** Matches server/reaper.go preplayTTL (1 hour). */
export const PREPLAY_TTL_MS = 60 * 60 * 1000

/** Matches server/reaper.go noProgressTTL (1 hour). */
export const NO_PROGRESS_TTL_MS = 60 * 60 * 1000

export function isPreplayExpired(
  game: PersistedLocalGame,
  now: number,
): boolean {
  if (game.stage === 'play') {
    return false
  }
  return now - game.createdAt > PREPLAY_TTL_MS
}

export function isPlayStale(game: PersistedLocalGame, now: number): boolean {
  if (game.stage !== 'play') {
    return false
  }
  return now - game.lastProgressAt > NO_PROGRESS_TTL_MS
}

export function shouldDiscard(game: PersistedLocalGame, now: number): boolean {
  return isPreplayExpired(game, now) || isPlayStale(game, now)
}
