import { useEffect, useMemo, useRef, useState } from 'react'
import { setCurrentGameId } from '../observability'
import {
  bindGameActions,
  GameConnection,
  type CanvasView,
  type GameActions,
  type GameView,
} from './connection'
import {
  emptyStrokeTrafficSnapshot,
  type StrokeTrafficSnapshot,
} from '../drawing/strokeTraffic'

export type { GameActions } from './connection'

export type GameStatus =
  | 'connecting'
  | 'joined'
  | 'error'
  | 'ended'
  | 'closed'
  | 'superseded'

const emptyCanvas: CanvasView = { strokes: [], liveStroke: null, clearNonce: 0 }

export interface UseGameResult {
  status: GameStatus
  view: GameView | null
  errorCode: string | null
  actions: GameActions
  /** The live Drawing canvas for the in-hand Entry (issue 11). Empty outside a Drawing Turn. */
  canvas: CanvasView
  /** Dev-only stroke traffic counters for the in-hand Entry (issue 36). */
  strokeTraffic: StrokeTrafficSnapshot
  /** Reconnect this tab after it was superseded by another tab (issue 19); reclaims the seat here. */
  takeOver: () => void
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
  const [canvas, setCanvas] = useState<CanvasView>(emptyCanvas)
  const [strokeTraffic, setStrokeTraffic] = useState<StrokeTrafficSnapshot>(
    emptyStrokeTrafficSnapshot(),
  )
  const connectionRef = useRef<GameConnection | null>(null)

  useEffect(() => {
    setCurrentGameId(gameId)
    return () => {
      setCurrentGameId(null)
    }
  }, [gameId])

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
      onSuperseded: () => {
        setStatus('superseded')
      },
      onCanvas: setCanvas,
      onStrokeTraffic: setStrokeTraffic,
    })
    connectionRef.current = connection
    connection.connect()
    return () => {
      connection.close()
      connectionRef.current = null
    }
  }, [gameId, nickname])

  // bindGameActions defers reading connectionRef.current until a command handler runs.
  // eslint-disable-next-line react-hooks/refs -- stable ref object passed for deferred binding
  const actions = useMemo(() => bindGameActions(connectionRef), [])

  const takeOver = useMemo(
    () => () => {
      setStatus('connecting')
      connectionRef.current?.connect()
    },
    [],
  )

  return { status, view, errorCode, actions, canvas, strokeTraffic, takeOver }
}
