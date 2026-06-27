import { useEffect, useRef, type RefObject } from 'react'
import {
  STROKE_BATCH_INTERVAL_MS,
  STROKE_COMPRESSION_ENABLED,
  STROKE_MIN_DISTANCE,
} from './constants'
import { shouldSendPoint } from './strokeCompression'
import type { DrawingTool, Stroke, StrokePoint } from './types'

interface UseDrawingSurfaceOptions {
  canvasRef: RefObject<HTMLCanvasElement | null>
  active: boolean
  tool: DrawingTool
  color: string
  brushWidth: number
  onStrokeStart?: (stroke: Stroke) => void
  onStrokePoints?: (strokeId: string, points: StrokePoint[]) => void
  onStrokeEnd?: (stroke: Stroke) => void
  onFill?: (stroke: Stroke) => void
  /** Dev observability: every rAF sample before compression filter. */
  onRawSample?: (strokeId: string, point: StrokePoint) => void
  /** Bumps when the canvas is cleared externally; aborts in-progress pointer sessions. */
  drawingResetKey?: number
}

function normalizedPoint(
  event: PointerEvent,
  canvas: HTMLCanvasElement,
): StrokePoint | null {
  const rect = canvas.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) {
    return null
  }
  return {
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height,
  }
}

function createStrokeId(): string {
  return crypto.randomUUID()
}

export function useDrawingSurface({
  canvasRef,
  active,
  tool,
  color,
  brushWidth,
  onStrokeStart,
  onStrokePoints,
  onStrokeEnd,
  onFill,
  onRawSample,
  drawingResetKey = 0,
}: UseDrawingSurfaceOptions): void {
  const drawingRef = useRef(false)
  const strokeRef = useRef<Stroke | null>(null)
  const pointerIdRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)
  const pendingPointRef = useRef<StrokePoint | null>(null)
  const lastSentPointRef = useRef<StrokePoint | null>(null)
  const outboundBatchRef = useRef<StrokePoint[]>([])
  const batchTimerRef = useRef<number | null>(null)

  const onStrokeStartRef = useRef(onStrokeStart)
  const onStrokePointsRef = useRef(onStrokePoints)
  const onStrokeEndRef = useRef(onStrokeEnd)
  const onFillRef = useRef(onFill)
  const onRawSampleRef = useRef(onRawSample)

  useEffect(() => {
    onStrokeStartRef.current = onStrokeStart
    onStrokePointsRef.current = onStrokePoints
    onStrokeEndRef.current = onStrokeEnd
    onFillRef.current = onFill
    onRawSampleRef.current = onRawSample
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (rafRef.current != null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (batchTimerRef.current != null) {
      window.clearInterval(batchTimerRef.current)
      batchTimerRef.current = null
    }
    if (
      canvas &&
      pointerIdRef.current != null &&
      canvas.hasPointerCapture(pointerIdRef.current)
    ) {
      canvas.releasePointerCapture(pointerIdRef.current)
    }
    pointerIdRef.current = null
    drawingRef.current = false
    strokeRef.current = null
    pendingPointRef.current = null
    lastSentPointRef.current = null
    outboundBatchRef.current = []
  }, [canvasRef, drawingResetKey])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !active) {
      return
    }

    const flushOutboundBatch = () => {
      const stroke = strokeRef.current
      const batch = outboundBatchRef.current
      if (!stroke || batch.length === 0) {
        outboundBatchRef.current = []
        return
      }
      onStrokePointsRef.current?.(stroke.id, batch)
      outboundBatchRef.current = []
    }

    const stopBatchTimer = () => {
      if (batchTimerRef.current != null) {
        window.clearInterval(batchTimerRef.current)
        batchTimerRef.current = null
      }
    }

    const startBatchTimer = () => {
      if (batchTimerRef.current != null) {
        return
      }
      /* eslint-disable @typescript-eslint/no-unnecessary-condition -- compile-time toggle */
      if (!STROKE_COMPRESSION_ENABLED) {
        return
      }
      /* eslint-enable @typescript-eslint/no-unnecessary-condition */
      batchTimerRef.current = window.setInterval(
        flushOutboundBatch,
        STROKE_BATCH_INTERVAL_MS,
      )
    }

    const relayPoint = (point: StrokePoint) => {
      const stroke = strokeRef.current
      if (!stroke) {
        return
      }
      onRawSampleRef.current?.(stroke.id, point)

      // STROKE_COMPRESSION_ENABLED is a compile-time toggle; one branch is dead per build.
      /* eslint-disable @typescript-eslint/no-unnecessary-condition -- compile-time toggle */
      if (STROKE_COMPRESSION_ENABLED) {
        if (
          shouldSendPoint(point, lastSentPointRef.current, STROKE_MIN_DISTANCE)
        ) {
          outboundBatchRef.current.push(point)
          lastSentPointRef.current = point
        }
        return
      }
      onStrokePointsRef.current?.(stroke.id, [point])
      /* eslint-enable @typescript-eslint/no-unnecessary-condition */
    }

    const flushPendingPoint = () => {
      rafRef.current = null
      const stroke = strokeRef.current
      const point = pendingPointRef.current
      if (!stroke || !point) {
        return
      }
      stroke.points.push(point)
      relayPoint(point)
      pendingPointRef.current = null
    }

    const schedulePoint = (point: StrokePoint) => {
      pendingPointRef.current = point
      if (rafRef.current != null) {
        return
      }
      rafRef.current = window.requestAnimationFrame(flushPendingPoint)
    }

    const finishStroke = () => {
      if (rafRef.current != null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (pendingPointRef.current && strokeRef.current) {
        const point = pendingPointRef.current
        strokeRef.current.points.push(point)
        relayPoint(point)
        pendingPointRef.current = null
      }
      stopBatchTimer()
      flushOutboundBatch()
      const stroke = strokeRef.current
      if (stroke && stroke.points.length > 0) {
        onStrokeEndRef.current?.(stroke)
      }
      strokeRef.current = null
      drawingRef.current = false
      lastSentPointRef.current = null
      outboundBatchRef.current = []
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || drawingRef.current) {
        return
      }
      const point = normalizedPoint(event, canvas)
      if (!point) {
        return
      }
      event.preventDefault()

      if (tool === 'fill') {
        onFillRef.current?.({
          id: createStrokeId(),
          tool: 'fill',
          color,
          width: brushWidth,
          points: [point],
        })
        return
      }

      canvas.setPointerCapture(event.pointerId)
      pointerIdRef.current = event.pointerId
      const stroke: Stroke = {
        id: createStrokeId(),
        tool: tool === 'eraser' ? 'eraser' : 'pen',
        color: tool === 'eraser' ? '#000000' : color,
        width: brushWidth,
        points: [point],
      }
      strokeRef.current = stroke
      drawingRef.current = true
      lastSentPointRef.current = null
      outboundBatchRef.current = []
      onStrokeStartRef.current?.(stroke)
      startBatchTimer()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (
        tool === 'fill' ||
        !drawingRef.current ||
        !strokeRef.current ||
        !event.isPrimary
      ) {
        return
      }
      const point = normalizedPoint(event, canvas)
      if (!point) {
        return
      }
      event.preventDefault()
      schedulePoint(point)
    }

    const onPointerUp = (event: PointerEvent) => {
      if (tool === 'fill' || !drawingRef.current || !event.isPrimary) {
        return
      }
      event.preventDefault()
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId)
      }
      pointerIdRef.current = null
      finishStroke()
    }

    const onPointerCancel = (event: PointerEvent) => {
      if (tool === 'fill' || !drawingRef.current || !event.isPrimary) {
        return
      }
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId)
      }
      pointerIdRef.current = null
      finishStroke()
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerCancel)

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
      if (rafRef.current != null) {
        window.cancelAnimationFrame(rafRef.current)
      }
      stopBatchTimer()
      drawingRef.current = false
      strokeRef.current = null
      pointerIdRef.current = null
      pendingPointRef.current = null
      lastSentPointRef.current = null
      outboundBatchRef.current = []
    }
  }, [active, brushWidth, canvasRef, color, tool])
}
