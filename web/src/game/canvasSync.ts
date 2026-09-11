import type { Stroke, StrokePoint } from '../drawing/types'
import { STROKE_COMPRESSION_ENABLED } from '../drawing/constants'
import { estimateStrokePointsPayloadBytes } from '../drawing/strokeCompression'
import { CanvasStore } from '../drawing/canvasStore'
import {
  emptyStrokeTrafficSnapshot,
  type StrokeTrafficSnapshot,
} from '../drawing/strokeTraffic'
import { logStrokeTraffic } from '../observability'
import type {
  Command,
  StrokeClearedPayload,
  StrokeEndedPayload,
  StrokeFilledPayload,
  StrokeFillPayload,
  StrokePointsPayload,
  StrokeStartedPayload,
  StrokeStartPayload,
  StrokeUndonePayload,
} from './protocol'

/**
 * The live Drawing canvas (issue 11, ADR 0005): the completed strokes for the in-hand Entry plus
 * the one being drawn. It is folded separately from GameView because strokes are high-frequency and
 * out-of-band — re-emitting the whole GameView per sample would be wasteful.
 */
export interface CanvasView {
  strokes: Stroke[]
  liveStroke: Stroke | null
  /** Bumps when the canvas is wiped (clear command or Entry boundary); forces surface replay. */
  clearNonce: number
}

export interface CanvasSyncHandlers {
  onCanvas: (canvas: CanvasView) => void
  onStrokeTraffic?: (snapshot: StrokeTrafficSnapshot) => void
}

type SendFn = (command: Command) => boolean

/**
 * Online Drawing canvas sync (issue 11, ADR 0005): optimistic outbound strokes, inbound relay
 * folding, and dev-only traffic counters.
 */
export class CanvasSync {
  private readonly store = new CanvasStore()
  private strokeTraffic = emptyStrokeTrafficSnapshot()
  private readonly handlers: CanvasSyncHandlers

  constructor(handlers: CanvasSyncHandlers) {
    this.handlers = handlers
  }

  getView(): CanvasView {
    return this.store.getView()
  }

  loadSnapshot(strokes: Stroke[], canvasGen?: number): void {
    this.store.loadSnapshot(strokes, canvasGen)
    this.emitCanvas()
  }

  // The three stroke methods relay one Drawing frame to the server and optimistically fold it into
  // the local canvas, so the Describer's own canvas updates without waiting for a round trip. The
  // server suppresses the echo back to the sender, so this optimistic apply is never doubled.
  strokeStart(stroke: Stroke, send: SendFn): void {
    this.store.strokeStart(stroke)
    this.emitCanvas()
    const payload: StrokeStartPayload = {
      id: stroke.id,
      color: stroke.color,
      width: stroke.width,
      point: stroke.points[0],
    }
    if (stroke.tool && stroke.tool !== 'pen') {
      payload.tool = stroke.tool
    }
    send({ type: 'strokeStart', payload })
  }

  strokePoints(strokeId: string, points: StrokePoint[], send: SendFn): void {
    if (points.length === 0) {
      return
    }
    this.store.strokePoints(strokeId, points)
    this.emitCanvas()
    const command = {
      type: 'strokePoints' as const,
      payload: { id: strokeId, points },
    }
    this.recordActualOutbound(strokeId, points, JSON.stringify(command).length)
    send(command)
  }

  /** Dev observability: counterfactual single-point message per raw rAF sample. */
  recordStrokeBaselineSample(strokeId: string, point: StrokePoint): void {
    if (!import.meta.env.DEV) {
      return
    }
    this.strokeTraffic.baseline.messages += 1
    this.strokeTraffic.baseline.points += 1
    this.strokeTraffic.baseline.bytes += estimateStrokePointsPayloadBytes(
      strokeId,
      [point],
    )
    this.emitStrokeTraffic()
  }

  strokeEnd(stroke: Stroke, send: SendFn): void {
    this.store.strokeEnd(stroke)
    this.emitCanvas()
    send({ type: 'strokeEnd', payload: { id: stroke.id } })
    logStrokeTraffic('outbound', this.strokeTraffic)
  }

  strokeFill(stroke: Stroke, send: SendFn): void {
    this.store.strokeFill(stroke)
    this.emitCanvas()
    send({
      type: 'strokeFill',
      payload: {
        id: stroke.id,
        color: stroke.color,
        point: stroke.points[0],
      } satisfies StrokeFillPayload,
    })
  }

  strokeUndo(send: SendFn): void {
    if (!this.store.strokeUndo()) {
      return
    }
    this.emitCanvas()
    send({ type: 'strokeUndo' })
  }

  strokeClear(send: SendFn): void {
    if (!this.store.strokeClear()) {
      return
    }
    if (
      this.strokeTraffic.actual.messages > 0 ||
      this.strokeTraffic.baseline.messages > 0
    ) {
      logStrokeTraffic('outbound', this.strokeTraffic)
    }
    this.resetStrokeTraffic()
    this.emitCanvas()
    send({ type: 'strokeClear' })
  }

  applyStrokeStarted(payload: StrokeStartedPayload): void {
    if (!this.store.applyStrokeStarted(payload)) {
      return
    }
    this.emitCanvas()
  }

  applyStrokePoints(payload: StrokePointsPayload): void {
    if (!this.store.applyStrokePoints(payload)) {
      return
    }
    this.recordActualInbound(payload.id, payload.points)
    this.emitCanvas()
  }

  applyStrokeEnded(payload: StrokeEndedPayload): void {
    if (!this.store.applyStrokeEnded(payload)) {
      return
    }
    this.emitCanvas()
  }

  applyStrokeFilled(payload: StrokeFilledPayload): void {
    if (!this.store.applyStrokeFilled(payload)) {
      return
    }
    this.emitCanvas()
  }

  applyStrokeUndone(payload: StrokeUndonePayload): void {
    if (!this.store.applyStrokeUndone(payload)) {
      return
    }
    this.emitCanvas()
  }

  applyStrokeCleared(payload?: StrokeClearedPayload): void {
    if (!this.store.applyStrokeCleared(payload)) {
      return
    }
    this.resetStrokeTraffic()
    this.emitCanvas()
  }

  /**
   * Wipes the canvas when the in-hand Entry leaves play (server buffer boundary).
   * `canvasGen` is the post-wipe server generation from turnStarted / entryGuessed / …
   */
  clearCanvas(canvasGen?: number): void {
    if (
      this.strokeTraffic.actual.messages > 0 ||
      this.strokeTraffic.baseline.messages > 0
    ) {
      logStrokeTraffic('outbound', this.strokeTraffic)
    }
    // Always run clear so an empty canvas still adopts / invalidates canvasGen.
    const wiped = this.store.clear(canvasGen)
    this.resetStrokeTraffic()
    if (wiped) {
      this.emitCanvas()
    }
  }

  private recordActualOutbound(
    _strokeId: string,
    points: StrokePoint[],
    bytes: number,
  ): void {
    if (!import.meta.env.DEV) {
      return
    }
    this.strokeTraffic.actual.messages += 1
    this.strokeTraffic.actual.points += points.length
    this.strokeTraffic.actual.bytes += bytes
    this.emitStrokeTraffic()
  }

  private recordActualInbound(strokeId: string, points: StrokePoint[]): void {
    if (!import.meta.env.DEV) {
      return
    }
    const bytes = estimateStrokePointsPayloadBytes(strokeId, points)
    this.strokeTraffic.actual.messages += 1
    this.strokeTraffic.actual.points += points.length
    this.strokeTraffic.actual.bytes += bytes
    for (const point of points) {
      this.strokeTraffic.baseline.messages += 1
      this.strokeTraffic.baseline.points += 1
      this.strokeTraffic.baseline.bytes += estimateStrokePointsPayloadBytes(
        strokeId,
        [point],
      )
    }
    this.emitStrokeTraffic()
  }

  private resetStrokeTraffic(): void {
    this.strokeTraffic = emptyStrokeTrafficSnapshot()
    this.emitStrokeTraffic()
  }

  private emitStrokeTraffic(): void {
    this.handlers.onStrokeTraffic?.({
      actual: { ...this.strokeTraffic.actual },
      baseline: { ...this.strokeTraffic.baseline },
      compressionEnabled: STROKE_COMPRESSION_ENABLED,
    })
  }

  private emitCanvas(): void {
    this.handlers.onCanvas(this.store.getView())
  }
}
