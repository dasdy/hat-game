import { useEffect, useMemo, useRef, useState } from 'react'
import { setCurrentGameId } from '../observability'
import type { CanvasView, GameView } from './connection'
import { bindGameActions, type GameActions } from './gameActions'
import type { GameTransportHandlers } from './GameTransport'
import { createWsTransport, type WsTransport } from './WsTransport'
import {
  emptyStrokeTrafficSnapshot,
  type StrokeTrafficSnapshot,
} from '../drawing/strokeTraffic'

export type { GameActions } from './gameActions'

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
  canvas: CanvasView
  strokeTraffic: StrokeTrafficSnapshot
  takeOver: () => void
}

export type GameTransportFactory = (
  gameId: string,
  nickname: string,
  handlers: GameTransportHandlers,
) => WsTransport

/**
 * useGame opens a GameTransport for the given Game and nickname, folding live state into React.
 */
export function useGame(
  gameId: string,
  nickname: string,
  transportFactory: GameTransportFactory = createWsTransport,
): UseGameResult {
  const [view, setView] = useState<GameView | null>(null)
  const [status, setStatus] = useState<GameStatus>('connecting')
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [canvas, setCanvas] = useState<CanvasView>(emptyCanvas)
  const [strokeTraffic, setStrokeTraffic] = useState<StrokeTrafficSnapshot>(
    emptyStrokeTrafficSnapshot(),
  )
  const transportRef = useRef<WsTransport | null>(null)

  useEffect(() => {
    setCurrentGameId(gameId)
    return () => {
      setCurrentGameId(null)
    }
  }, [gameId])

  useEffect(() => {
    const transport = transportFactory(gameId, nickname, {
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
    transportRef.current = transport
    transport.connect()
    return () => {
      transport.close()
      transportRef.current = null
    }
  }, [gameId, nickname, transportFactory])

  const actions = useMemo(
    () =>
      bindGameActions({
        get current() {
          return transportRef.current?.connection ?? null
        },
      }),
    [],
  )

  const takeOver = useMemo(
    () => () => {
      setStatus('connecting')
      transportRef.current?.connect()
    },
    [],
  )

  return { status, view, errorCode, actions, canvas, strokeTraffic, takeOver }
}
