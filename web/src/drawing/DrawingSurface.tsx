import { useCallback, useEffect, useRef } from 'react'
import { replayStrokes, setupCanvas } from './strokeRenderer'
import type { DrawingTool, Stroke, StrokePoint } from './types'
import { useDrawingSurface } from './useDrawingSurface'

interface DrawingSurfaceProps {
  strokes: Stroke[]
  liveStroke: Stroke | null
  readOnly?: boolean
  active?: boolean
  tool: DrawingTool
  color: string
  brushWidth: number
  replayNonce?: number
  onStrokeStart?: (stroke: Stroke) => void
  onStrokePoint?: (strokeId: string, point: StrokePoint) => void
  onStrokeEnd?: (stroke: Stroke) => void
  onFill?: (stroke: Stroke) => void
  className?: string
}

export default function DrawingSurface({
  strokes,
  liveStroke,
  readOnly = false,
  active = true,
  tool,
  color,
  brushWidth,
  replayNonce = 0,
  onStrokeStart,
  onStrokePoint,
  onStrokeEnd,
  onFill,
  className = '',
}: DrawingSurfaceProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) {
      return
    }
    const width = container.clientWidth
    const height = container.clientHeight
    if (width === 0 || height === 0) {
      return
    }
    const ctx = setupCanvas(canvas, width, height)
    replayStrokes(ctx, strokes, liveStroke, width, height)
  }, [liveStroke, strokes])

  useEffect(() => {
    redraw()
  }, [redraw, replayNonce])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const observer = new ResizeObserver(() => {
      redraw()
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
    }
  }, [redraw])

  useDrawingSurface({
    canvasRef,
    active: active && !readOnly,
    tool,
    color,
    brushWidth,
    onStrokeStart,
    onStrokePoint,
    onStrokeEnd,
    onFill,
  })

  const cursorClass =
    tool === 'fill'
      ? 'cursor-cell'
      : tool === 'eraser'
        ? 'cursor-grab'
        : 'cursor-crosshair'

  return (
    <div ref={containerRef} className={`relative min-h-0 flex-1 ${className}`}>
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 size-full ${
          readOnly
            ? 'pointer-events-none'
            : active
              ? `${cursorClass} touch-none`
              : 'pointer-events-none opacity-60'
        }`}
      />
    </div>
  )
}
