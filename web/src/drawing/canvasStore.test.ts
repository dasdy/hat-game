import { describe, expect, it } from 'vitest'
import { CanvasStore } from './canvasStore'

describe('CanvasStore', () => {
  it('folds stroke start, points, and end into the canvas view', () => {
    const store = new CanvasStore()
    store.strokeStart({
      id: 's1',
      color: '#ff5a5f',
      width: 5,
      points: [{ x: 0.1, y: 0.2 }],
    })
    expect(store.getView().liveStroke).toMatchObject({
      id: 's1',
      points: [{ x: 0.1, y: 0.2 }],
    })

    store.strokePoints('s1', [{ x: 0.3, y: 0.4 }])
    expect(store.getView().liveStroke?.points).toHaveLength(2)

    store.strokeEnd({
      id: 's1',
      color: '#ff5a5f',
      width: 5,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.4 },
      ],
    })
    const view = store.getView()
    expect(view.liveStroke).toBeNull()
    expect(view.strokes).toHaveLength(1)
    expect(view.strokes[0].id).toBe('s1')
  })

  it('appends fill strokes immediately', () => {
    const store = new CanvasStore()
    store.strokeFill({
      id: 'fill-1',
      tool: 'fill',
      color: '#000',
      width: 0,
      points: [{ x: 0.5, y: 0.5 }],
    })
    expect(store.getView().strokes).toHaveLength(1)
    expect(store.getView().strokes[0].tool).toBe('fill')
  })

  it('undoes the last committed stroke when no live stroke is open', () => {
    const store = new CanvasStore()
    store.strokeFill({
      id: 'a',
      tool: 'fill',
      color: '#000',
      width: 0,
      points: [{ x: 0.1, y: 0.1 }],
    })
    store.strokeFill({
      id: 'b',
      tool: 'fill',
      color: '#111',
      width: 0,
      points: [{ x: 0.2, y: 0.2 }],
    })
    store.strokeUndo()
    expect(store.getView().strokes).toHaveLength(1)
    expect(store.getView().strokes[0].id).toBe('a')
  })

  it('does not undo while a live stroke is open', () => {
    const store = new CanvasStore()
    store.strokeFill({
      id: 'a',
      tool: 'fill',
      color: '#000',
      width: 0,
      points: [{ x: 0.1, y: 0.1 }],
    })
    store.strokeStart({
      id: 'live',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    store.strokeUndo()
    expect(store.getView().strokes).toHaveLength(1)
  })

  it('clears strokes and bumps clearNonce', () => {
    const store = new CanvasStore()
    store.strokeFill({
      id: 'a',
      tool: 'fill',
      color: '#000',
      width: 0,
      points: [{ x: 0.1, y: 0.1 }],
    })
    store.strokeClear()
    const view = store.getView()
    expect(view.strokes).toHaveLength(0)
    expect(view.clearNonce).toBe(1)
  })

  it('clear is a no-op when already empty', () => {
    const store = new CanvasStore()
    store.clear()
    expect(store.getView().clearNonce).toBe(0)
  })

  it('ignores a delayed relay from a previous canvas generation', () => {
    const store = new CanvasStore()
    store.loadSnapshot([], 2)
    expect(
      store.applyStrokeStarted({
        id: 'late',
        color: '#000',
        width: 5,
        point: { x: 0.1, y: 0.1 },
        canvasGen: 1,
      }),
    ).toBe(false)
    expect(store.getView().liveStroke).toBeNull()
  })

  it('adopts canvasGen on clear so a live relay can paint after an Entry boundary', () => {
    const store = new CanvasStore()
    // Empty canvas + generation adopt (turnStarted / entryGuessed path): gen must stick
    // even when clear is otherwise a no-op, or stamped relays stay rejected forever.
    expect(store.clear(7)).toBe(false)
    expect(
      store.applyStrokeStarted({
        id: 's1',
        color: '#1a1a2e',
        width: 5,
        point: { x: 0.3, y: 0.3 },
        canvasGen: 7,
      }),
    ).toBe(true)
    expect(store.getView().liveStroke?.id).toBe('s1')
  })

  it('rejects stamped relays after a clear with no canvasGen until the next adopt', () => {
    const store = new CanvasStore()
    store.loadSnapshot([], 3)
    store.clear()
    expect(
      store.applyStrokeStarted({
        id: 'stale',
        color: '#000',
        width: 5,
        point: { x: 0.1, y: 0.1 },
        canvasGen: 3,
      }),
    ).toBe(false)
  })

  it('does not double-paint a stroke already present in a snapshot', () => {
    const store = new CanvasStore()
    store.loadSnapshot(
      [
        {
          id: 's1',
          color: '#000',
          width: 5,
          points: [{ x: 0.1, y: 0.1 }],
        },
      ],
      3,
    )
    expect(
      store.applyStrokeStarted({
        id: 's1',
        color: '#000',
        width: 5,
        point: { x: 0.1, y: 0.1 },
        canvasGen: 3,
      }),
    ).toBe(false)
    expect(store.getView().strokes).toHaveLength(1)
    expect(store.getView().liveStroke).toBeNull()
  })
})
