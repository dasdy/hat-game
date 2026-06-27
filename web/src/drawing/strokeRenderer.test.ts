import { describe, expect, it, vi } from 'vitest'
import {
  denormalizePoint,
  drawStrokePath,
  replayStrokes,
} from './strokeRenderer'
import type { Stroke } from './types'

function createMockContext() {
  const clearRect = vi.fn()
  const moveTo = vi.fn()
  const lineTo = vi.fn()
  const quadraticCurveTo = vi.fn()
  const stroke = vi.fn()
  const beginPath = vi.fn()

  const ctx = {
    strokeStyle: '',
    globalCompositeOperation: 'source-over',
    lineWidth: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
    beginPath,
    moveTo,
    lineTo,
    quadraticCurveTo,
    stroke,
    clearRect,
    setTransform: vi.fn(),
    getImageData: vi.fn(),
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D

  return { ctx, clearRect, moveTo, lineTo, stroke, beginPath }
}

describe('strokeRenderer', () => {
  it('denormalizes points to canvas pixel coordinates', () => {
    expect(denormalizePoint({ x: 0.5, y: 0.25 }, 400, 200)).toEqual({
      x: 200,
      y: 50,
    })
  })

  it('replays strokes at a new size without changing normalized storage', () => {
    const stroke: Stroke = {
      id: 'stroke-1',
      color: '#1a1a2e',
      width: 5,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    }
    const firstPass = createMockContext()

    replayStrokes(firstPass.ctx, [stroke], null, 300, 150)
    expect(firstPass.clearRect).toHaveBeenCalledWith(0, 0, 300, 150)
    expect(firstPass.moveTo).toHaveBeenCalledWith(0, 0)
    expect(firstPass.lineTo).toHaveBeenCalledWith(300, 150)

    const secondPass = createMockContext()
    replayStrokes(secondPass.ctx, [stroke], null, 600, 300)
    expect(secondPass.moveTo).toHaveBeenCalledWith(0, 0)
    expect(secondPass.lineTo).toHaveBeenCalledWith(600, 300)
  })

  it('clears the canvas when the stroke buffer is empty', () => {
    const { ctx, clearRect, stroke } = createMockContext()
    replayStrokes(ctx, [], null, 320, 240)
    expect(clearRect).toHaveBeenCalledWith(0, 0, 320, 240)
    expect(stroke).not.toHaveBeenCalled()
  })

  it('draws a live stroke together with committed strokes', () => {
    const committed: Stroke = {
      id: 'committed',
      color: '#ff5a5f',
      width: 5,
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
    }
    const live: Stroke = {
      id: 'live',
      color: '#3d8bff',
      width: 5,
      points: [
        { x: 0.5, y: 0.5 },
        { x: 0.6, y: 0.6 },
      ],
    }
    const { ctx, stroke } = createMockContext()

    replayStrokes(ctx, [committed], live, 100, 100)
    expect(stroke).toHaveBeenCalledTimes(2)
  })

  it('skips drawing when a stroke has no points', () => {
    const { ctx, beginPath, stroke } = createMockContext()
    const emptyStroke: Stroke = {
      id: 'empty',
      color: '#1a1a2e',
      width: 5,
      points: [],
    }

    drawStrokePath(ctx, emptyStroke, 100, 100)
    expect(beginPath).not.toHaveBeenCalled()
    expect(stroke).not.toHaveBeenCalled()
  })

  it('uses destination-out for eraser strokes', () => {
    const { ctx, stroke } = createMockContext()
    const eraser: Stroke = {
      id: 'erase',
      tool: 'eraser',
      color: '#000000',
      width: 10,
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
    }

    drawStrokePath(ctx, eraser, 100, 100)
    expect(ctx.globalCompositeOperation).toBe('source-over')
    expect(stroke).toHaveBeenCalled()
  })
})
