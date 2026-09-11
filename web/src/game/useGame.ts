import { useEffect, useMemo, useRef, useState } from 'react'
import { setCurrentGameId } from '../observability'
import type { CanvasView, EndedReason } from './connection'
import type { GameView } from './gameView'
import {
  bindGameActions,
  guardGameActions,
  type GameActions,
} from './gameActions'
import { bindDevActions, type DevActions } from './devActions'
import type { GameTransportHandlers } from './GameTransport'
import { createWsTransport, type WsTransport } from './WsTransport'
import {
  emptyStrokeTrafficSnapshot,
  type StrokeTrafficSnapshot,
} from '../drawing/strokeTraffic'

export type { GameActions } from './gameActions'
export type { EndedReason } from './connection'

export type GameStatus =
  | 'connecting'
  | 'joined'
  | 'error'
  | 'ended'
  | 'closed'
  | 'superseded'
  | 'kicked'

const emptyCanvas: CanvasView = { strokes: [], liveStroke: null, clearNonce: 0 }
const COMMAND_BLOCKED_MS = 3000

function noopSendFailed(): void {
  /* replaced once the transport effect runs */
}

export interface UseGameResult {
  status: GameStatus
  view: GameView | null
  errorCode: string | null
  endedReason: EndedReason | null
  commandBlocked: boolean
  actions: GameActions
  devActions: DevActions
  canvas: CanvasView
  strokeTraffic: StrokeTrafficSnapshot
  takeOver: () => void
  retryConnection: () => void
  clearError: () => void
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
  const [endedReason, setEndedReason] = useState<EndedReason | null>(null)
  const [commandBlocked, setCommandBlocked] = useState(false)
  const [canvas, setCanvas] = useState<CanvasView>(emptyCanvas)
  const [strokeTraffic, setStrokeTraffic] = useState<StrokeTrafficSnapshot>(
    emptyStrokeTrafficSnapshot(),
  )
  const transportRef = useRef<WsTransport | null>(null)
  const statusRef = useRef<GameStatus>('connecting')
  const commandBlockedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )
  const [actions, setActions] = useState<GameActions>(() =>
    guardGameActions(
      bindGameActions({ current: null }),
      () => false,
      noopSendFailed,
    ),
  )

  useEffect(() => {
    return () => {
      if (commandBlockedTimerRef.current !== null) {
        clearTimeout(commandBlockedTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    setCurrentGameId(gameId)
    return () => {
      setCurrentGameId(null)
    }
  }, [gameId])

  useEffect(() => {
    statusRef.current = status
  }, [status])

  useEffect(() => {
    const onBrowserOffline = () => {
      if (
        statusRef.current !== 'connecting' &&
        statusRef.current !== 'joined'
      ) {
        return
      }
      setStatus('closed')
    }
    const onBrowserOnline = () => {
      if (statusRef.current !== 'closed') {
        return
      }
      setStatus('connecting')
      transportRef.current?.retryConnection()
    }
    window.addEventListener('offline', onBrowserOffline)
    window.addEventListener('online', onBrowserOnline)
    return () => {
      window.removeEventListener('offline', onBrowserOffline)
      window.removeEventListener('online', onBrowserOnline)
    }
  }, [])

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
        // Fatal only before a seat is claimed; mid-game command errors stay inline (ADR 0019).
        setStatus((prev) => (prev === 'joined' ? prev : 'error'))
      },
      onEnded: (reason) => {
        setEndedReason(reason)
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
      onKicked: () => {
        setStatus('kicked')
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

  useEffect(() => {
    const onSendFailed = () => {
      setCommandBlocked(true)
      if (commandBlockedTimerRef.current !== null) {
        clearTimeout(commandBlockedTimerRef.current)
      }
      commandBlockedTimerRef.current = setTimeout(() => {
        setCommandBlocked(false)
        commandBlockedTimerRef.current = null
      }, COMMAND_BLOCKED_MS)
    }
    const base = bindGameActions(
      {
        get current() {
          return transportRef.current?.connection ?? null
        },
      },
      { onSendFailed },
    )
    setActions(guardGameActions(base, () => status === 'joined', onSendFailed))
  }, [status])

  const devActions = useMemo(
    () =>
      bindDevActions({
        get current() {
          return transportRef.current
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

  const retryConnection = useMemo(
    () => () => {
      setErrorCode(null)
      setStatus('connecting')
      transportRef.current?.retryConnection()
    },
    [],
  )

  const clearError = useMemo(
    () => () => {
      setErrorCode(null)
    },
    [],
  )

  return {
    status,
    view,
    errorCode,
    endedReason,
    commandBlocked,
    actions,
    devActions,
    canvas,
    strokeTraffic,
    takeOver,
    retryConnection,
    clearError,
  }
}
