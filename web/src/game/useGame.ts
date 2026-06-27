import { useEffect, useMemo, useRef, useState } from 'react'
import type { Stroke, StrokePoint } from '../drawing/types'
import { GameConnection, type CanvasView, type GameView } from './connection'
import type { PlayFormat, UpdateSettingsPayload } from './protocol'

export type GameStatus =
  | 'connecting'
  | 'joined'
  | 'error'
  | 'ended'
  | 'closed'
  | 'superseded'

export interface GameActions {
  pickTeam: (teamId: string) => void
  assignTeam: (playerId: string, teamId: string) => void
  renameTeam: (teamId: string, name: string) => void
  addTeam: (name?: string) => void
  removeTeam: (teamId: string) => void
  updateSettings: (payload: UpdateSettingsPayload) => void
  setPlayFormat: (playFormat: PlayFormat) => void
  lockRoster: () => void
  submitEntry: (text: string) => void
  startPlay: () => void
  startTurn: () => void
  gotIt: (guesserId?: string) => void
  addPlayer: (nickname: string) => void
  removePlayer: (playerId: string) => void
  activatePlayer: (playerId: string) => void
  /** Drawing-canvas frames (issue 11); only the active Drawing Describer's are honored server-side. */
  strokeStart: (stroke: Stroke) => void
  strokePoint: (strokeId: string, point: StrokePoint) => void
  strokeEnd: (stroke: Stroke) => void
}

const emptyCanvas: CanvasView = { strokes: [], liveStroke: null }

export interface UseGameResult {
  status: GameStatus
  view: GameView | null
  errorCode: string | null
  actions: GameActions
  /** The live Drawing canvas for the in-hand Entry (issue 11). Empty outside a Drawing Turn. */
  canvas: CanvasView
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
  const connectionRef = useRef<GameConnection | null>(null)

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
    })
    connectionRef.current = connection
    connection.connect()
    return () => {
      connection.close()
      connectionRef.current = null
    }
  }, [gameId, nickname])

  const actions = useMemo<GameActions>(
    () => ({
      pickTeam: (teamId) => {
        connectionRef.current?.pickTeam(teamId)
      },
      assignTeam: (playerId, teamId) => {
        connectionRef.current?.assignTeam(playerId, teamId)
      },
      renameTeam: (teamId, name) => {
        connectionRef.current?.renameTeam(teamId, name)
      },
      addTeam: (name) => {
        connectionRef.current?.addTeam(name)
      },
      removeTeam: (teamId) => {
        connectionRef.current?.removeTeam(teamId)
      },
      updateSettings: (payload) => {
        connectionRef.current?.updateSettings(payload)
      },
      setPlayFormat: (playFormat) => {
        connectionRef.current?.setPlayFormat(playFormat)
      },
      lockRoster: () => {
        connectionRef.current?.lockRoster()
      },
      submitEntry: (text) => {
        connectionRef.current?.submitEntry(text)
      },
      startPlay: () => {
        connectionRef.current?.startPlay()
      },
      startTurn: () => {
        connectionRef.current?.startTurn()
      },
      gotIt: (guesserId) => {
        connectionRef.current?.gotIt(guesserId)
      },
      addPlayer: (nickname) => {
        connectionRef.current?.addPlayer(nickname)
      },
      removePlayer: (playerId) => {
        connectionRef.current?.removePlayer(playerId)
      },
      activatePlayer: (playerId) => {
        connectionRef.current?.activatePlayer(playerId)
      },
      strokeStart: (stroke) => {
        connectionRef.current?.strokeStart(stroke)
      },
      strokePoint: (strokeId, point) => {
        connectionRef.current?.strokePoint(strokeId, point)
      },
      strokeEnd: (stroke) => {
        connectionRef.current?.strokeEnd(stroke)
      },
    }),
    [],
  )

  const takeOver = useMemo(
    () => () => {
      setStatus('connecting')
      connectionRef.current?.connect()
    },
    [],
  )

  return { status, view, errorCode, actions, canvas, takeOver }
}
