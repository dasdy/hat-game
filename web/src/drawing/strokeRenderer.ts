import { floodFillAt } from './floodFill'
import type { Stroke, StrokePoint } from './types'

export function denormalizePoint(
  point: StrokePoint,
  width: number,
  height: number,
): StrokePoint {
  return {
    x: point.x * width,
    y: point.y * height,
  }
}

export function ensureCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): { ctx: CanvasRenderingContext2D; resized: boolean } {
  const dpr = window.devicePixelRatio || 1
  const deviceWidth = Math.max(1, Math.floor(width * dpr))
  const deviceHeight = Math.max(1, Math.floor(height * dpr))
  const resized = canvas.width !== deviceWidth || canvas.height !== deviceHeight
  if (resized) {
    canvas.width = deviceWidth
    canvas.height = deviceHeight
    canvas.style.width = `${String(width)}px`
    canvas.style.height = `${String(height)}px`
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable')
  }
  if (resized) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  return { ctx, resized }
}

export function drawStrokePath(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  width: number,
  height: number,
): void {
  if (stroke.points.length === 0) {
    return
  }

  const isEraser = stroke.tool === 'eraser'
  const previousComposite = ctx.globalCompositeOperation
  if (isEraser) {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.strokeStyle = 'rgba(0,0,0,1)'
  } else {
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = stroke.color
  }

  ctx.lineWidth = stroke.width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()

  const first = denormalizePoint(stroke.points[0], width, height)
  ctx.moveTo(first.x, first.y)

  if (stroke.points.length === 1) {
    ctx.lineTo(first.x + 0.01, first.y + 0.01)
  } else if (stroke.points.length === 2) {
    const second = denormalizePoint(stroke.points[1], width, height)
    ctx.lineTo(second.x, second.y)
  } else {
    for (let index = 1; index < stroke.points.length - 1; index += 1) {
      const current = denormalizePoint(stroke.points[index], width, height)
      const next = denormalizePoint(stroke.points[index + 1], width, height)
      const midX = (current.x + next.x) / 2
      const midY = (current.y + next.y) / 2
      ctx.quadraticCurveTo(current.x, current.y, midX, midY)
    }
    const last = denormalizePoint(
      stroke.points[stroke.points.length - 1],
      width,
      height,
    )
    ctx.lineTo(last.x, last.y)
  }

  ctx.stroke()
  ctx.globalCompositeOperation = previousComposite
}

export function replayStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  width: number,
  height: number,
): void {
  if (stroke.tool === 'fill') {
    if (stroke.points[0]) {
      floodFillAt(ctx, stroke.points[0], stroke.color)
    }
    return
  }
  drawStrokePath(ctx, stroke, width, height)
}

export function replayStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  liveStroke: Stroke | null,
  width: number,
  height: number,
): void {
  ctx.clearRect(0, 0, width, height)
  for (const stroke of strokes) {
    replayStroke(ctx, stroke, width, height)
  }
  if (liveStroke && liveStroke.tool !== 'fill') {
    drawStrokePath(ctx, liveStroke, width, height)
  }
}
