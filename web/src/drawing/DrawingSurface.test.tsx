import { cleanup, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DrawingSurface from './DrawingSurface'
import {
  dispatchPointer,
  installDrawingTestGlobals,
  mockCanvasRect,
  restoreDrawingTestGlobals,
  sampleStrokes,
  sizeCanvasContainer,
  stubCanvasPointerCapture,
} from './drawingTestSetup'
import * as strokeRenderer from './strokeRenderer'
import type { Stroke } from './types'

const defaultProps = {
  strokes: [] as Stroke[],
  liveStroke: null as Stroke | null,
  tool: 'pen' as const,
  color: '#ff5a5f',
  brushWidth: 5,
  onStrokeStart: vi.fn(),
  onStrokePoints: vi.fn(),
  onStrokeEnd: vi.fn(),
  onFill: vi.fn(),
}

function renderSurface(
  overrides: Partial<
    typeof defaultProps & {
      readOnly?: boolean
      active?: boolean
      replayNonce?: number
      clearNonce?: number
    }
  > = {},
) {
  const props = { ...defaultProps, ...overrides }
  return render(
    <div style={{ width: 400, height: 300 }}>
      <DrawingSurface {...props} />
    </div>,
  )
}

function requireCanvas(container: HTMLElement): HTMLCanvasElement {
  const canvas = container.querySelector('canvas')
  if (canvas == null) {
    throw new Error('expected canvas')
  }
  return canvas
}

function requireSurfaceContainer(container: HTMLElement): HTMLElement {
  const parent = requireCanvas(container).parentElement
  if (parent == null) {
    throw new Error('expected surface container')
  }
  return parent
}

function sizeAndReplay(
  container: HTMLElement,
  rerender: (ui: ReactElement) => void,
  props: typeof defaultProps & {
    readOnly?: boolean
    active?: boolean
    replayNonce?: number
    clearNonce?: number
  },
  replayNonce: number,
) {
  sizeCanvasContainer(requireSurfaceContainer(container), 400, 300)
  rerender(
    <div style={{ width: 400, height: 300 }}>
      <DrawingSurface {...props} replayNonce={replayNonce} />
    </div>,
  )
}

describe('DrawingSurface', () => {
  beforeEach(() => {
    installDrawingTestGlobals()
    vi.useFakeTimers()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    restoreDrawingTestGlobals()
    vi.restoreAllMocks()
  })

  it('replays committed strokes when the container is sized', () => {
    const replaySpy = vi.spyOn(strokeRenderer, 'replayStrokes')

    const { container, rerender } = renderSurface({
      strokes: sampleStrokes,
      replayNonce: 0,
    })

    sizeAndReplay(
      container,
      rerender,
      { ...defaultProps, strokes: sampleStrokes, replayNonce: 0 },
      1,
    )

    expect(replaySpy).toHaveBeenCalled()
    const lastCall = replaySpy.mock.calls.at(-1)
    expect(lastCall?.[1]).toHaveLength(2)
  })

  it('draws the live stroke overlay on top of committed strokes', () => {
    const drawSpy = vi.spyOn(strokeRenderer, 'drawStrokePath')
    const liveStroke: Stroke = {
      id: 'live',
      color: '#3d8bff',
      width: 5,
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.8, y: 0.8 },
      ],
    }

    const { container, rerender } = renderSurface({
      strokes: sampleStrokes,
      liveStroke,
      replayNonce: 0,
    })

    sizeAndReplay(
      container,
      rerender,
      {
        ...defaultProps,
        strokes: sampleStrokes,
        liveStroke,
        replayNonce: 0,
      },
      1,
    )

    expect(drawSpy).toHaveBeenCalled()
    expect(drawSpy.mock.calls.at(-1)?.[1]).toMatchObject({ id: 'live' })
  })

  it('blocks pointer input in read-only mode', () => {
    const onStrokeStart = vi.fn()

    const { container } = renderSurface({
      readOnly: true,
      onStrokeStart,
    })

    const canvas = requireCanvas(container)
    expect(canvas.className).toContain('pointer-events-none')

    mockCanvasRect(canvas, 400, 300)
    dispatchPointer(canvas, 'pointerdown', 50, 50)

    expect(onStrokeStart).not.toHaveBeenCalled()
  })

  it('wires the drawing hook when interactive', () => {
    const onStrokeStart = vi.fn()

    const { container } = renderSurface({
      readOnly: false,
      active: true,
      onStrokeStart,
    })

    const canvas = requireCanvas(container)
    expect(canvas.className).not.toContain('pointer-events-none')

    mockCanvasRect(canvas, 400, 300)
    stubCanvasPointerCapture(canvas)

    dispatchPointer(canvas, 'pointerdown', 50, 50)

    expect(onStrokeStart).toHaveBeenCalledOnce()
  })
})
