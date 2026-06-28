// Client idle reapers for Local games — mirrors server/reaper.go TTLs (issue 13).

import type { PersistedLocalGame } from './localGameStorage'

/** Matches server/reaper.go preplayTTL (15 minutes). */
export const PREPLAY_TTL_MS = 15 * 60 * 1000

/** Matches server/reaper.go noProgressTTL (5 minutes). */
export const NO_PROGRESS_TTL_MS = 5 * 60 * 1000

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
