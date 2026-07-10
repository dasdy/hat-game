import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import {
  GameConnection,
  type ConnectionHandlers,
  type CanvasView,
  type EndedReason,
} from './connection'
import type { Command } from './protocol'
import type { GameView } from './gameView'
import type { GameTransport, GameTransportHandlers } from './GameTransport'

/** WebSocket transport wrapping GameConnection (issue 40). */
export class WsTransport implements GameTransport {
  readonly connection: GameConnection
  private lastView: GameView | null = null

  constructor(
    gameId: string,
    nickname: string,
    handlers: GameTransportHandlers,
  ) {
    const connectionHandlers: ConnectionHandlers = {
      onState: (view) => {
        this.lastView = view
        handlers.onState(view)
      },
      onError: (code) => {
        handlers.onError?.(code)
      },
      onEnded: (reason: EndedReason) => {
        handlers.onEnded?.(reason)
      },
      onClosed: () => {
        handlers.onClosed?.()
      },
      onSuperseded: () => {
        handlers.onSuperseded?.()
      },
      onKicked: () => {
        handlers.onKicked?.()
      },
      onCanvas: (canvas: CanvasView) => {
        handlers.onCanvas?.(canvas)
      },
      onStrokeTraffic: (snapshot: StrokeTrafficSnapshot) => {
        handlers.onStrokeTraffic?.(snapshot)
      },
    }
    this.connection = new GameConnection(gameId, nickname, connectionHandlers)
  }

  connect(): void {
    this.connection.connect()
  }

  close(): void {
    this.connection.close()
  }

  retryConnection(): void {
    this.connection.retryConnection()
  }

  subscribe(): () => void {
    return () => undefined
  }

  getSnapshot(): GameView | null {
    return this.lastView
  }

  send(command: Command): boolean {
    return this.connection.sendCommand(command)
  }
}

export function createWsTransport(
  gameId: string,
  nickname: string,
  handlers: GameTransportHandlers,
): WsTransport {
  return new WsTransport(gameId, nickname, handlers)
}
