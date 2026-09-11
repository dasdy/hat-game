import type { CanvasView } from '../game/canvasSync'
import type { Stroke, StrokePoint } from './types'
import type {
  StrokeClearedPayload,
  StrokeEndedPayload,
  StrokeFilledPayload,
  StrokePointsPayload,
  StrokeStartedPayload,
  StrokeUndonePayload,
} from '../game/protocol'

/** In-memory optimistic canvas state (issue 11, ADR 0005). Shared by local play and online CanvasSync. */
export class CanvasStore {
  private strokes: Stroke[] = []
  private liveStroke: Stroke | null = null
  private clearNonce = 0
  private canvasGen = 0

  /**
   * Returns the current view. The `strokes` array is the store's own reference, not a copy: every
   * mutator below replaces it wholesale (`this.strokes = [...]`) rather than mutating in place, so
   * consumers can treat it as immutable and we avoid copying the array on every stroke frame (this
   * is the drawing hot path). Do not mutate the returned arrays.
   */
  getView(): CanvasView {
    return {
      strokes: this.strokes,
      liveStroke: this.liveStroke,
      clearNonce: this.clearNonce,
    }
  }

  loadSnapshot(strokes: Stroke[], canvasGen?: number): void {
    this.strokes = strokes
    this.liveStroke = null
    // Force DrawingSurface to full-replay even when the replacement is equal-or-longer:
    // otherwise old pixels can remain after a reconnect snapshot (concurrency hardening).
    this.clearNonce += 1
    if (canvasGen != null) {
      this.canvasGen = canvasGen
    }
  }

  private acceptsRelay(canvasGen: number | undefined): boolean {
    return canvasGen == null || canvasGen === this.canvasGen
  }

  private hasStroke(id: string): boolean {
    return (
      this.liveStroke?.id === id ||
      this.strokes.some((stroke) => stroke.id === id)
    )
  }

  /** Wipes strokes and bumps clearNonce (Entry boundary, local clear, or relayed clear). Returns whether state changed. */
  clear(): boolean {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return false
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
    return true
  }

  strokeStart(stroke: Stroke): void {
    this.liveStroke = stroke
  }

  strokePoints(strokeId: string, points: StrokePoint[]): void {
    if (points.length === 0) {
      return
    }
    if (this.liveStroke?.id === strokeId) {
      this.liveStroke = {
        ...this.liveStroke,
        points: [...this.liveStroke.points, ...points],
      }
    }
  }

  strokeEnd(stroke: Stroke): void {
    if (this.liveStroke?.id === stroke.id) {
      this.strokes = [...this.strokes, stroke]
      this.liveStroke = null
    }
  }

  strokeFill(stroke: Stroke): void {
    this.strokes = [...this.strokes, stroke]
  }

  strokeUndo(): boolean {
    if (this.strokes.length === 0 || this.liveStroke !== null) {
      return false
    }
    this.strokes = this.strokes.slice(0, -1)
    return true
  }

  strokeClear(): boolean {
    return this.clear()
  }

  applyStrokeStarted(payload: StrokeStartedPayload): boolean {
    if (!this.acceptsRelay(payload.canvasGen) || this.hasStroke(payload.id)) {
      return false
    }
    this.liveStroke = {
      id: payload.id,
      tool: payload.tool,
      color: payload.color,
      width: payload.width,
      points: [payload.point],
    }
    return true
  }

  applyStrokePoints(payload: StrokePointsPayload): boolean {
    if (!this.acceptsRelay(payload.canvasGen)) {
      return false
    }
    if (this.liveStroke?.id !== payload.id) {
      return false
    }
    this.liveStroke = {
      ...this.liveStroke,
      points: [...this.liveStroke.points, ...payload.points],
    }
    return true
  }

  applyStrokeEnded(payload: StrokeEndedPayload): boolean {
    if (!this.acceptsRelay(payload.canvasGen)) {
      return false
    }
    if (this.liveStroke?.id !== payload.id) {
      return false
    }
    this.strokes = [...this.strokes, this.liveStroke]
    this.liveStroke = null
    return true
  }

  applyStrokeFilled(payload: StrokeFilledPayload): boolean {
    if (!this.acceptsRelay(payload.canvasGen) || this.hasStroke(payload.id)) {
      return false
    }
    this.strokes = [
      ...this.strokes,
      {
        id: payload.id,
        tool: 'fill',
        color: payload.color,
        width: 0,
        points: [payload.point],
      },
    ]
    return true
  }

  applyStrokeUndone(payload: StrokeUndonePayload): boolean {
    if (!this.acceptsRelay(payload.canvasGen)) {
      return false
    }
    this.strokes = this.strokes.filter((stroke) => stroke.id !== payload.id)
    return true
  }

  applyStrokeCleared(payload?: StrokeClearedPayload): boolean {
    if (payload && !this.acceptsRelay(payload.canvasGen)) {
      return false
    }
    return this.clear()
  }
}

/** A fresh empty view. Returns a new object each call so independent consumers never alias state. */
export function emptyCanvasView(): CanvasView {
  return { strokes: [], liveStroke: null, clearNonce: 0 }
}
