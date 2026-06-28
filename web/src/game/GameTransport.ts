import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { CanvasView } from './canvasSync'
import type { Command } from './protocol'
import type { GameView } from './gameView'

export interface GameTransportHandlers {
  onState: (view: GameView) => void
  onError?: (code: string) => void
  onEnded?: () => void
  onClosed?: () => void
  onSuperseded?: () => void
  onCanvas?: (canvas: CanvasView) => void
  onStrokeTraffic?: (snapshot: StrokeTrafficSnapshot) => void
}

/** Narrow transport surface shared by WebSocket and local engine paths (ADR 0006). */
export interface GameTransport {
  connect?(): void
  close?(): void
  subscribe(handlers: GameTransportHandlers): () => void
  getSnapshot(): GameView | null
  send(command: Command): boolean
}
