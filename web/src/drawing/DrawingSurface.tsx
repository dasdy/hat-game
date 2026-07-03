import { useCallback, useEffect, useMemo, useRef } from 'react'
import { buildBrushCursor } from './brushCursor'
import {
  drawStrokePath,
  ensureCanvas,
  replayStroke,
  replayStrokes,
} from './strokeRenderer'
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
  /** Bumps when the canvas is cleared; forces a full replay and aborts in-progress strokes. */
  clearNonce?: number
  onStrokeStart?: (stroke: Stroke) => void
  onStrokePoints?: (strokeId: string, points: StrokePoint[]) => void
  onStrokeEnd?: (stroke: Stroke) => void
  onFill?: (stroke: Stroke) => void
  onRawSample?: (strokeId: string, point: StrokePoint) => void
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
  clearNonce = 0,
  onStrokeStart,
  onStrokePoints,
  onStrokeEnd,
  onFill,
  onRawSample,
  className = '',
}: DrawingSurfaceProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const committedCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const renderedStrokeCountRef = useRef(0)
  const lastSizeRef = useRef({ width: 0, height: 0 })
  const lastReplayNonceRef = useRef(replayNonce)
  const lastClearNonceRef = useRef(clearNonce)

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

    committedCanvasRef.current ??= document.createElement('canvas')
    const committedCanvas = committedCanvasRef.current

    const sizeChanged =
      lastSizeRef.current.width !== width ||
      lastSizeRef.current.height !== height
    const replayForced = replayNonce !== lastReplayNonceRef.current
    if (replayForced) {
      lastReplayNonceRef.current = replayNonce
    }
    const clearForced = clearNonce !== lastClearNonceRef.current
    if (clearForced) {
      lastClearNonceRef.current = clearNonce
    }
    const needsFullReplay =
      sizeChanged ||
      replayForced ||
      clearForced ||
      strokes.length < renderedStrokeCountRef.current

    const { ctx: committedCtx, resized: committedResized } = ensureCanvas(
      committedCanvas,
      width,
      height,
    )
    if (sizeChanged) {
      lastSizeRef.current = { width, height }
    }

    if (needsFullReplay) {
      if (!committedResized) {
        committedCtx.clearRect(0, 0, width, height)
      }
      replayStrokes(committedCtx, strokes, null, width, height)
      renderedStrokeCountRef.current = strokes.length
    } else if (strokes.length > renderedStrokeCountRef.current) {
      for (
        let index = renderedStrokeCountRef.current;
        index < strokes.length;
        index += 1
      ) {
        replayStroke(committedCtx, strokes[index], width, height)
      }
      renderedStrokeCountRef.current = strokes.length
    }

    const { ctx: mainCtx, resized: mainResized } = ensureCanvas(
      canvas,
      width,
      height,
    )
    if (!mainResized) {
      mainCtx.clearRect(0, 0, width, height)
    }
    mainCtx.drawImage(committedCanvas, 0, 0, width, height)
    if (liveStroke && liveStroke.tool !== 'fill') {
      drawStrokePath(mainCtx, liveStroke, width, height)
    }
  }, [clearNonce, liveStroke, replayNonce, strokes])

  useEffect(() => {
    redraw()
  }, [clearNonce, redraw, replayNonce])

  // Release the off-screen committed-strokes canvas on unmount. Its lifetime is otherwise bounded
  // by the Turn, but zeroing the backing store and dropping the ref frees the pixels immediately
  // (issue 61) instead of waiting on GC of the detached element.
  useEffect(() => {
    return () => {
      const committed = committedCanvasRef.current
      if (committed) {
        committed.width = 0
        committed.height = 0
        committedCanvasRef.current = null
      }
    }
  }, [])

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
    onStrokePoints,
    onStrokeEnd,
    onFill,
    onRawSample,
    drawingResetKey: clearNonce,
  })

  const brushCursor = useMemo(() => {
    if (readOnly || !active) {
      return undefined
    }
    return buildBrushCursor({ tool, color, brushWidth })
  }, [active, brushWidth, color, readOnly, tool])

  return (
    <div ref={containerRef} className={`relative min-h-0 flex-1 ${className}`}>
      <canvas
        ref={canvasRef}
        style={brushCursor ? { cursor: brushCursor } : undefined}
        className={`absolute inset-0 size-full ${
          readOnly
            ? 'pointer-events-none'
            : active
              ? 'touch-none'
              : 'pointer-events-none opacity-60'
        }`}
      />
    </div>
  )
}
