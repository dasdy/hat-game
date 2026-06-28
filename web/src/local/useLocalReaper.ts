import { useEffect } from 'react'
import { clearLocalGame, readLocalGame } from './localGameStorage'
import { shouldDiscard } from './localReaper'

const REAPER_INTERVAL_MS = 30_000

/** Sweeps the persisted Local game while the shell is mounted; discards on idle expiry. */
export function useLocalReaper(onDiscard: () => void): void {
  useEffect(() => {
    function sweep() {
      const game = readLocalGame()
      if (!game) {
        return
      }
      if (shouldDiscard(game, Date.now())) {
        clearLocalGame()
        onDiscard()
      }
    }

    sweep()
    const id = window.setInterval(sweep, REAPER_INTERVAL_MS)
    return () => {
      window.clearInterval(id)
    }
  }, [onDiscard])
}
