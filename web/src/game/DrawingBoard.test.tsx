import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dispatchPointer,
  installDrawingTestGlobals,
  mockCanvasRect,
  restoreDrawingTestGlobals,
  sampleStrokes,
  sizeCanvasContainer,
} from '../drawing/drawingTestSetup'
import * as strokeRenderer from '../drawing/strokeRenderer'
import DrawingBoard from './DrawingBoard'

function surfaceContainerFrom(root: HTMLElement): HTMLElement {
  const parent = root.querySelector('canvas')?.parentElement
  if (parent == null) {
    throw new Error('expected canvas parent')
  }
  return parent
}

function boardProps(
  overrides: Partial<Parameters<typeof DrawingBoard>[0]> = {},
) {
  return {
    isDescriber: true,
    strokes: [] as typeof sampleStrokes,
    liveStroke: null,
    active: true,
    onStrokeStart: vi.fn(),
    onStrokePoints: vi.fn(),
    onStrokeEnd: vi.fn(),
    onFill: vi.fn(),
    onUndo: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  }
}

describe('DrawingBoard', () => {
  beforeEach(() => {
    installDrawingTestGlobals()
  })

  afterEach(() => {
    cleanup()
    restoreDrawingTestGlobals()
    vi.restoreAllMocks()
  })

  it('shows describer tools and honor reminder when isDescriber is true', () => {
    render(<DrawingBoard {...boardProps({ isDescriber: true })} />)

    expect(screen.getByText(/Draw — no letters or numbers/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pen' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eraser' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fill' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument()
    expect(
      screen.getByRole('slider', { name: 'Brush size' }),
    ).toBeInTheDocument()
  })

  it('disables the brush-size slider while the fill tool is active', () => {
    render(<DrawingBoard {...boardProps({ isDescriber: true })} />)

    const slider = screen.getByRole('slider', { name: 'Brush size' })
    expect(slider).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }))
    expect(slider).toBeDisabled()
  })

  it('hides describer tools and keeps the canvas read-only for guessers', () => {
    const { container } = render(
      <DrawingBoard {...boardProps({ isDescriber: false })} />,
    )

    expect(
      screen.queryByText(/Draw — no letters or numbers/),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Pen' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument()

    const canvas = container.querySelector('canvas')
    expect(canvas).not.toBeNull()
    expect(canvas?.className).toContain('pointer-events-none')
  })

  it('replays the stroke count from props', () => {
    const replaySpy = vi.spyOn(strokeRenderer, 'replayStrokes')
    const props = boardProps({ strokes: sampleStrokes, replayNonce: 0 })

    const { container, rerender } = render(
      <div style={{ width: 400, height: 300 }}>
        <DrawingBoard {...props} />
      </div>,
    )

    sizeCanvasContainer(surfaceContainerFrom(container), 400, 300)

    rerender(
      <div style={{ width: 400, height: 300 }}>
        <DrawingBoard {...props} replayNonce={1} />
      </div>,
    )

    sizeCanvasContainer(surfaceContainerFrom(container), 400, 300)

    rerender(
      <div style={{ width: 400, height: 300 }}>
        <DrawingBoard {...props} replayNonce={2} />
      </div>,
    )

    expect(replaySpy).toHaveBeenCalled()
    const lastCall = replaySpy.mock.calls.at(-1)
    expect(lastCall?.[1]).toHaveLength(2)
  })

  it('does not start strokes when the guesser interacts with the canvas', () => {
    const onStrokeStart = vi.fn()

    const { container } = render(
      <DrawingBoard {...boardProps({ isDescriber: false, onStrokeStart })} />,
    )

    const canvas = container.querySelector('canvas')
    if (canvas == null) {
      throw new Error('expected canvas')
    }
    mockCanvasRect(canvas, 400, 300)

    dispatchPointer(canvas, 'pointerdown', 50, 50)

    expect(onStrokeStart).not.toHaveBeenCalled()
  })
})
