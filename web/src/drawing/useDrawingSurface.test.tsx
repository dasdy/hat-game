import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STROKE_BATCH_INTERVAL_MS } from './constants'
import {
  dispatchPointer,
  installDrawingTestGlobals,
  mockCanvasRect,
  restoreDrawingTestGlobals,
  stubCanvasPointerCapture,
} from './drawingTestSetup'
import type { DrawingTool, Stroke, StrokePoint } from './types'
import { useDrawingSurface } from './useDrawingSurface'

interface HarnessProps {
  active?: boolean
  tool?: DrawingTool
  color?: string
  brushWidth?: number
  drawingResetKey?: number
  onStrokeStart?: (stroke: Stroke) => void
  onStrokePoints?: (strokeId: string, points: StrokePoint[]) => void
  onStrokeEnd?: (stroke: Stroke) => void
  onFill?: (stroke: Stroke) => void
}

function Harness({
  active = true,
  tool = 'pen',
  color = '#ff5a5f',
  brushWidth = 5,
  drawingResetKey = 0,
  onStrokeStart = vi.fn(),
  onStrokePoints = vi.fn(),
  onStrokeEnd = vi.fn(),
  onFill = vi.fn(),
}: HarnessProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useDrawingSurface({
    canvasRef,
    active,
    tool,
    color,
    brushWidth,
    onStrokeStart,
    onStrokePoints,
    onStrokeEnd,
    onFill,
    drawingResetKey,
  })

  return <canvas ref={canvasRef} data-testid="canvas" />
}

const CANVAS_W = 400
const CANVAS_H = 300

function setupCanvas(canvas: HTMLCanvasElement) {
  mockCanvasRect(canvas, CANVAS_W, CANVAS_H)
  return stubCanvasPointerCapture(canvas)
}

describe('useDrawingSurface', () => {
  beforeEach(() => {
    installDrawingTestGlobals()
    vi.useFakeTimers()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    restoreDrawingTestGlobals()
  })

  it('captures a pen drag and batches stroke points before ending', () => {
    const onStrokeStart = vi.fn()
    const onStrokePoints = vi.fn()
    const onStrokeEnd = vi.fn()

    const { getByTestId } = render(
      <Harness
        onStrokeStart={onStrokeStart}
        onStrokePoints={onStrokePoints}
        onStrokeEnd={onStrokeEnd}
      />,
    )
    const canvas = getByTestId('canvas') as HTMLCanvasElement
    setupCanvas(canvas)

    dispatchPointer(canvas, 'pointerdown', 50, 50)
    expect(onStrokeStart).toHaveBeenCalledOnce()
    const startedStroke = onStrokeStart.mock.calls[0][0] as Stroke
    expect(startedStroke.id).toBe('test-stroke-1')

    dispatchPointer(canvas, 'pointermove', 200, 150)
    act(() => {
      vi.runOnlyPendingTimers()
    })
    act(() => {
      vi.advanceTimersByTime(STROKE_BATCH_INTERVAL_MS)
    })
    expect(onStrokePoints).toHaveBeenCalled()
    const batchedPoints = onStrokePoints.mock.calls[0][1] as StrokePoint[]
    expect(batchedPoints.length).toBeGreaterThan(0)

    dispatchPointer(canvas, 'pointerup', 200, 150)
    act(() => {
      vi.advanceTimersByTime(STROKE_BATCH_INTERVAL_MS)
    })

    expect(onStrokeEnd).toHaveBeenCalledOnce()
    const endedStroke = onStrokeEnd.mock.calls[0][0] as Stroke
    expect(endedStroke.points.length).toBeGreaterThanOrEqual(2)
  })

  it('calls onFill for the fill tool without starting a stroke session', () => {
    const onStrokeStart = vi.fn()
    const onFill = vi.fn()

    const { getByTestId } = render(
      <Harness tool="fill" onStrokeStart={onStrokeStart} onFill={onFill} />,
    )
    const canvas = getByTestId('canvas') as HTMLCanvasElement
    const { setPointerCapture } = setupCanvas(canvas)

    dispatchPointer(canvas, 'pointerdown', 100, 100)

    expect(onFill).toHaveBeenCalledOnce()
    const fillStroke = onFill.mock.calls[0][0] as Stroke
    expect(fillStroke.tool).toBe('fill')
    expect(onStrokeStart).not.toHaveBeenCalled()
    expect(setPointerCapture).not.toHaveBeenCalled()
  })

  it('ignores pointer input when inactive', () => {
    const onStrokeStart = vi.fn()

    const { getByTestId } = render(
      <Harness active={false} onStrokeStart={onStrokeStart} />,
    )
    const canvas = getByTestId('canvas') as HTMLCanvasElement
    setupCanvas(canvas)

    dispatchPointer(canvas, 'pointerdown', 50, 50)
    dispatchPointer(canvas, 'pointermove', 200, 150)
    dispatchPointer(canvas, 'pointerup', 200, 150)

    expect(onStrokeStart).not.toHaveBeenCalled()
  })

  it('aborts an in-progress stroke when drawingResetKey changes', () => {
    const onStrokeStart = vi.fn()
    const onStrokeEnd = vi.fn()

    const { getByTestId, rerender } = render(
      <Harness
        drawingResetKey={0}
        onStrokeStart={onStrokeStart}
        onStrokeEnd={onStrokeEnd}
      />,
    )
    const canvas = getByTestId('canvas') as HTMLCanvasElement
    setupCanvas(canvas)

    dispatchPointer(canvas, 'pointerdown', 50, 50)
    expect(onStrokeStart).toHaveBeenCalledOnce()

    rerender(
      <Harness
        drawingResetKey={1}
        onStrokeStart={onStrokeStart}
        onStrokeEnd={onStrokeEnd}
      />,
    )

    dispatchPointer(canvas, 'pointerup', 50, 50)
    expect(onStrokeEnd).not.toHaveBeenCalled()

    dispatchPointer(canvas, 'pointerdown', 100, 100)
    expect(onStrokeStart).toHaveBeenCalledTimes(2)
    const secondStroke = onStrokeStart.mock.calls[1][0] as Stroke
    expect(secondStroke.id).toBe('test-stroke-2')
  })
})
