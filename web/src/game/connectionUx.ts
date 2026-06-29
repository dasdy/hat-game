import type { GameView } from './gameView'
import type { GameStatus } from './useGame'

export function isReconnecting(
  status: GameStatus,
  view: GameView | null,
): boolean {
  return status === 'closed' || (status === 'connecting' && view !== null)
}

export function isOnline(status: GameStatus): boolean {
  return status === 'joined'
}
