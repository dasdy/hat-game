import { useEffect, useRef, type RefObject } from 'react'
import type { DrawingTool, Stroke, StrokePoint } from './types'

interface UseDrawingSurfaceOptions {
  canvasRef: RefObject<HTMLCanvasElement | null>
  active: boolean
  tool: DrawingTool
  color: string
  brushWidth: number
  onStrokeStart?: (stroke: Stroke) => void
  onStrokePoint?: (strokeId: string, point: StrokePoint) => void
  onStrokeEnd?: (stroke: Stroke) => void
  onFill?: (stroke: Stroke) => void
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
  onStrokePoint,
  onStrokeEnd,
  onFill,
}: UseDrawingSurfaceOptions): void {
  const drawingRef = useRef(false)
  const strokeRef = useRef<Stroke | null>(null)
  const rafRef = useRef<number | null>(null)
  const pendingPointRef = useRef<StrokePoint | null>(null)

  const onStrokeStartRef = useRef(onStrokeStart)
  const onStrokePointRef = useRef(onStrokePoint)
  const onStrokeEndRef = useRef(onStrokeEnd)
  const onFillRef = useRef(onFill)

  useEffect(() => {
    onStrokeStartRef.current = onStrokeStart
    onStrokePointRef.current = onStrokePoint
    onStrokeEndRef.current = onStrokeEnd
    onFillRef.current = onFill
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !active) {
      return
    }

    const flushPendingPoint = () => {
      rafRef.current = null
      const stroke = strokeRef.current
      const point = pendingPointRef.current
      if (!stroke || !point) {
        return
      }
      stroke.points.push(point)
      onStrokePointRef.current?.(stroke.id, point)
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
        strokeRef.current.points.push(pendingPointRef.current)
        pendingPointRef.current = null
      }
      const stroke = strokeRef.current
      if (stroke && stroke.points.length > 0) {
        onStrokeEndRef.current?.(stroke)
      }
      strokeRef.current = null
      drawingRef.current = false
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
      const stroke: Stroke = {
        id: createStrokeId(),
        tool: tool === 'eraser' ? 'eraser' : 'pen',
        color: tool === 'eraser' ? '#000000' : color,
        width: brushWidth,
        points: [point],
      }
      strokeRef.current = stroke
      drawingRef.current = true
      onStrokeStartRef.current?.(stroke)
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
      finishStroke()
    }

    const onPointerCancel = (event: PointerEvent) => {
      if (tool === 'fill' || !drawingRef.current || !event.isPrimary) {
        return
      }
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId)
      }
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
      drawingRef.current = false
      strokeRef.current = null
      pendingPointRef.current = null
    }
  }, [active, brushWidth, canvasRef, color, tool])
}
