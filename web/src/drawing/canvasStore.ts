import type { CanvasView } from '../game/canvasSync'
import type { Stroke, StrokePoint } from './types'
import type {
  StrokeEndedPayload,
  StrokeFilledPayload,
  StrokePointsPayload,
  StrokeStartedPayload,
  StrokeUndonePayload,
} from '../game/protocol'

const EMPTY_CANVAS: CanvasView = {
  strokes: [],
  liveStroke: null,
  clearNonce: 0,
}

/** In-memory optimistic canvas state (issue 11, ADR 0005). Shared by local play and online CanvasSync. */
export class CanvasStore {
  private strokes: Stroke[] = []
  private liveStroke: Stroke | null = null
  private clearNonce = 0

  getView(): CanvasView {
    return {
      strokes: this.strokes,
      liveStroke: this.liveStroke,
      clearNonce: this.clearNonce,
    }
  }

  loadSnapshot(strokes: Stroke[]): void {
    this.strokes = strokes
    this.liveStroke = null
  }

  /** Wipes strokes and bumps clearNonce when the in-hand Entry leaves play. Returns whether state changed. */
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
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return false
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
    return true
  }

  applyStrokeStarted(payload: StrokeStartedPayload): void {
    this.liveStroke = {
      id: payload.id,
      tool: payload.tool,
      color: payload.color,
      width: payload.width,
      points: [payload.point],
    }
  }

  applyStrokePoints(payload: StrokePointsPayload): boolean {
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
    if (this.liveStroke?.id !== payload.id) {
      return false
    }
    this.strokes = [...this.strokes, this.liveStroke]
    this.liveStroke = null
    return true
  }

  applyStrokeFilled(payload: StrokeFilledPayload): void {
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
  }

  applyStrokeUndone(payload: StrokeUndonePayload): void {
    this.strokes = this.strokes.filter((stroke) => stroke.id !== payload.id)
  }

  applyStrokeCleared(): boolean {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return false
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
    return true
  }
}

export function emptyCanvasView(): CanvasView {
  return EMPTY_CANVAS
}
