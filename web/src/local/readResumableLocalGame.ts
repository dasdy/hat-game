import {
  clearLocalGame,
  readLocalGame,
  type PersistedLocalGame,
} from './localGameStorage'
import { shouldDiscard } from './localReaper'

/** Returns a persisted Local game, or null after silently clearing an expired one. */
export function readResumableLocalGame(
  now = Date.now(),
): PersistedLocalGame | null {
  const game = readLocalGame()
  if (!game) {
    return null
  }
  if (shouldDiscard(game, now)) {
    clearLocalGame()
    return null
  }
  if (game.stage === 'finished') {
    return null
  }
  return game
}
