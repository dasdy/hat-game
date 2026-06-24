import { useEffect, useState } from 'react'
import { GameConnection, type GameView } from './connection'

export type GameStatus = 'connecting' | 'joined' | 'error' | 'ended' | 'closed'

export interface UseGameResult {
  status: GameStatus
  view: GameView | null
  errorCode: string | null
}

/**
 * useGame opens a GameConnection for the given Game and nickname, folding the live state into
 * React state. It joins on connect; the returned status moves to "joined" once the server's
 * welcome ack arrives. The connection is torn down on unmount or when the inputs change.
 */
export function useGame(gameId: string, nickname: string): UseGameResult {
  const [view, setView] = useState<GameView | null>(null)
  const [status, setStatus] = useState<GameStatus>('connecting')
  const [errorCode, setErrorCode] = useState<string | null>(null)

  useEffect(() => {
    const connection = new GameConnection(gameId, nickname, {
      onState: (next) => {
        setView(next)
        if (next.youId) {
          setStatus('joined')
        }
      },
      onError: (code) => {
        setErrorCode(code)
        setStatus('error')
      },
      onEnded: () => {
        setStatus('ended')
      },
      onClosed: () => {
        setStatus((prev) =>
          prev === 'connecting' || prev === 'joined' ? 'closed' : prev,
        )
      },
    })
    connection.connect()
    return () => {
      connection.close()
    }
  }, [gameId, nickname])

  return { status, view, errorCode }
}
