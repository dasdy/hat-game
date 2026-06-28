import type { CanvasView } from '../game/connection'
import type { Stroke, StrokePoint } from './types'

const EMPTY_CANVAS: CanvasView = {
  strokes: [],
  liveStroke: null,
  clearNonce: 0,
}

/** In-memory optimistic canvas state (issue 11, ADR 0005). Shared by local play; online uses GameConnection. */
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

  /** Wipes strokes and bumps clearNonce when the in-hand Entry leaves play. */
  clear(): void {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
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

  strokeUndo(): void {
    if (this.strokes.length === 0 || this.liveStroke !== null) {
      return
    }
    this.strokes = this.strokes.slice(0, -1)
  }

  strokeClear(): void {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
  }
}

export function emptyCanvasView(): CanvasView {
  return EMPTY_CANVAS
}
