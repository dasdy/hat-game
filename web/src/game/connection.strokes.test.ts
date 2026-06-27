import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasView } from './connection'
import { GameConnection } from './connection'
import type { Command } from './protocol'

// A minimal WebSocket stand-in mirroring connection.test.ts: it records sent frames and lets the
// test drive open/message events, since jsdom has no WebSocket.
class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  sent: Command[] = []
  private listeners = new Map<string, ((event: unknown) => void)[]>()

  constructor() {
    FakeWebSocket.instances.push(this)
  }

  addEventListener(type: string, handler: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(handler)
    this.listeners.set(type, list)
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Command)
  }

  close(): void {
    this.emit('close', {})
  }

  open(): void {
    this.emit('open', {})
  }

  receive(envelope: unknown): void {
    this.emit('message', { data: JSON.stringify(envelope) })
  }

  private emit(type: string, event: unknown): void {
    for (const handler of this.listeners.get(type) ?? []) {
      handler(event)
    }
  }
}

function fakeLocalStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => {
      store.clear()
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key)
    },
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function connect() {
  const canvases: CanvasView[] = []
  const connection = new GameConnection('game-1', 'Mara', {
    onState: vi.fn(),
    onError: vi.fn(),
    onEnded: vi.fn(),
    onClosed: vi.fn(),
    onSuperseded: vi.fn(),
    onCanvas: (canvas) => canvases.push(canvas),
  })
  connection.connect()
  const socket = FakeWebSocket.instances[0]
  socket.open()
  return { connection, socket, canvases }
}

const drawingSnapshot = (strokes?: unknown) => ({
  seq: 5,
  type: 'snapshot',
  payload: {
    id: 'game-1',
    joinCode: 'HATX7',
    stage: 'play',
    hostId: 'p1',
    teams: [],
    players: [],
    round: 2,
    round2Mode: 'drawing',
    turn: { phase: 'inProgress', teamId: 'p1', describerId: 'p1' },
    ...(strokes ? { strokes } : {}),
  },
})

function last(canvases: CanvasView[]): CanvasView {
  return canvases[canvases.length - 1]
}

describe('GameConnection drawing canvas', () => {
  it('folds a relayed stroke (start → points → end) into the canvas', () => {
    const { socket, canvases } = connect()
    socket.receive(drawingSnapshot())

    socket.receive({
      seq: 5,
      type: 'strokeStarted',
      payload: {
        id: 's1',
        color: '#ff5a5f',
        width: 5,
        point: { x: 0.1, y: 0.2 },
      },
    })
    expect(last(canvases).liveStroke).toMatchObject({
      id: 's1',
      points: [{ x: 0.1, y: 0.2 }],
    })

    socket.receive({
      seq: 5,
      type: 'strokePoints',
      payload: { id: 's1', points: [{ x: 0.3, y: 0.4 }] },
    })
    expect(last(canvases).liveStroke?.points).toHaveLength(2)

    socket.receive({ seq: 5, type: 'strokeEnded', payload: { id: 's1' } })
    const view = last(canvases)
    expect(view.liveStroke).toBeNull()
    expect(view.strokes).toHaveLength(1)
    expect(view.strokes[0].id).toBe('s1')
  })

  it('rebuilds the canvas from the snapshot buffer (reconnect mid-Entry)', () => {
    const { socket, canvases } = connect()
    socket.receive(
      drawingSnapshot([
        { id: 'a', color: '#000', width: 5, points: [{ x: 0.1, y: 0.1 }] },
        { id: 'b', color: '#000', width: 5, points: [{ x: 0.2, y: 0.2 }] },
      ]),
    )
    expect(last(canvases).strokes).toHaveLength(2)
  })

  it('clears the canvas when the Entry is guessed', () => {
    const { socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    socket.receive({
      seq: 5,
      type: 'strokeStarted',
      payload: { id: 's1', color: '#000', width: 5, point: { x: 0.1, y: 0.1 } },
    })
    socket.receive({ seq: 5, type: 'strokeEnded', payload: { id: 's1' } })
    expect(last(canvases).strokes).toHaveLength(1)

    // entryGuessed advances the sequence; it both folds the next Turn and clears the canvas.
    socket.receive({
      seq: 6,
      type: 'entryGuessed',
      payload: {
        turn: { phase: 'inProgress', teamId: 'p1', describerId: 'p1' },
        hatSize: 2,
        scores: { p1: 1 },
      },
    })
    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()
  })

  it('clears the canvas when the Turn ends', () => {
    const { socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    socket.receive({
      seq: 5,
      type: 'strokeStarted',
      payload: { id: 's1', color: '#000', width: 5, point: { x: 0.1, y: 0.1 } },
    })
    socket.receive({ seq: 5, type: 'strokeEnded', payload: { id: 's1' } })
    expect(last(canvases).strokes).toHaveLength(1)

    socket.receive({
      seq: 6,
      type: 'turnEnded',
      payload: {
        turn: { phase: 'awaitingStart', teamId: 'p1', describerId: 'p2' },
        hatSize: 2,
        scores: { p1: 0 },
      },
    })
    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()
  })

  it('relays batched strokePoints in one WebSocket frame', () => {
    const { connection, socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    socket.sent.length = 0

    connection.strokeStart({
      id: 'batch',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    connection.strokePoints('batch', [
      { x: 0.2, y: 0.2 },
      { x: 0.3, y: 0.3 },
      { x: 0.4, y: 0.4 },
    ])
    expect(socket.sent).toHaveLength(2)
    expect(socket.sent[1]).toEqual({
      type: 'strokePoints',
      payload: {
        id: 'batch',
        points: [
          { x: 0.2, y: 0.2 },
          { x: 0.3, y: 0.3 },
          { x: 0.4, y: 0.4 },
        ],
      },
    })
    expect(last(canvases).liveStroke?.points).toHaveLength(4)
  })

  it('tracks stroke traffic snapshots for dev overlay', () => {
    const traffic: import('../drawing/strokeTraffic').StrokeTrafficSnapshot[] =
      []
    const canvases: CanvasView[] = []
    const connection = new GameConnection('game-1', 'Mara', {
      onState: vi.fn(),
      onError: vi.fn(),
      onEnded: vi.fn(),
      onClosed: vi.fn(),
      onSuperseded: vi.fn(),
      onCanvas: (canvas) => canvases.push(canvas),
      onStrokeTraffic: (snapshot) => traffic.push(snapshot),
    })
    connection.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.receive(drawingSnapshot())

    connection.strokeStart({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    connection.recordStrokeBaselineSample('s1', { x: 0.2, y: 0.2 })
    connection.strokePoints('s1', [{ x: 0.2, y: 0.2 }])

    const lastTraffic = traffic[traffic.length - 1]
    expect(lastTraffic.actual.messages).toBe(1)
    expect(lastTraffic.baseline.messages).toBe(1)
  })

  it('optimistically applies the Describer’s own strokes and relays them', () => {
    const { connection, socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    socket.sent.length = 0

    connection.strokeStart({
      id: 'mine',
      color: '#2ec27e',
      width: 5,
      points: [{ x: 0.5, y: 0.5 }],
    })
    expect(last(canvases).liveStroke?.id).toBe('mine')
    expect(socket.sent[0]).toEqual({
      type: 'strokeStart',
      payload: {
        id: 'mine',
        color: '#2ec27e',
        width: 5,
        point: { x: 0.5, y: 0.5 },
      },
    })
  })

  it('folds round2Mode from a settingsChanged delta', () => {
    const states: { round2Mode?: string }[] = []
    const connection = new GameConnection('game-1', 'Mara', {
      onState: (view) => states.push(view),
      onError: vi.fn(),
      onEnded: vi.fn(),
      onClosed: vi.fn(),
      onSuperseded: vi.fn(),
      onCanvas: vi.fn(),
    })
    connection.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [],
        players: [],
      },
    })
    socket.receive({
      seq: 1,
      type: 'settingsChanged',
      payload: {
        entriesPerPlayer: 5,
        turnDurationSec: 60,
        playFormat: 'teams',
        round2Mode: 'drawing',
      },
    })
    expect(states[states.length - 1].round2Mode).toBe('drawing')
  })

  it('folds fill and undo relay events into the canvas', () => {
    const { socket, canvases } = connect()
    socket.receive(drawingSnapshot())

    socket.receive({
      seq: 5,
      type: 'strokeFilled',
      payload: {
        id: 'fill-1',
        tool: 'fill',
        color: '#3d8bff',
        point: { x: 0.5, y: 0.5 },
      },
    })
    expect(last(canvases).strokes).toHaveLength(1)
    expect(last(canvases).strokes[0].tool).toBe('fill')

    socket.receive({ seq: 5, type: 'strokeUndone', payload: { id: 'fill-1' } })
    expect(last(canvases).strokes).toHaveLength(0)
  })

  it('optimistically applies fill and undo for the Describer without entry text in commands', () => {
    const { connection, socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    socket.sent.length = 0

    connection.strokeFill({
      id: 'fill-1',
      tool: 'fill',
      color: '#2ec27e',
      width: 0,
      points: [{ x: 0.4, y: 0.4 }],
    })
    expect(last(canvases).strokes).toHaveLength(1)
    expect(socket.sent[0]).toEqual({
      type: 'strokeFill',
      payload: {
        id: 'fill-1',
        color: '#2ec27e',
        point: { x: 0.4, y: 0.4 },
      },
    })
    expect(JSON.stringify(socket.sent[0])).not.toMatch(/entry/i)

    connection.strokeUndo()
    expect(last(canvases).strokes).toHaveLength(0)
    expect(socket.sent[1]).toEqual({ type: 'strokeUndo' })
  })

  it('clears the canvas on strokeCleared relay', () => {
    const { socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    socket.receive({
      seq: 5,
      type: 'strokeStarted',
      payload: { id: 's1', color: '#000', width: 5, point: { x: 0.1, y: 0.1 } },
    })
    socket.receive({ seq: 5, type: 'strokeEnded', payload: { id: 's1' } })
    expect(last(canvases).strokes).toHaveLength(1)

    socket.receive({ seq: 5, type: 'strokeCleared', payload: {} })
    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()
  })

  it('optimistically clears the Describer canvas and sends strokeClear', () => {
    const { connection, socket, canvases } = connect()
    socket.receive(drawingSnapshot())
    connection.strokeStart({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    connection.strokeEnd({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    socket.sent.length = 0

    connection.strokeClear()
    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()
    expect(last(canvases).clearNonce).toBe(1)
    expect(socket.sent[0]).toEqual({ type: 'strokeClear' })
  })

  it('relays eraser tool on strokeStart', () => {
    const { connection, socket } = connect()
    socket.receive(drawingSnapshot())
    socket.sent.length = 0

    connection.strokeStart({
      id: 'erase-1',
      tool: 'eraser',
      color: '#000000',
      width: 10,
      points: [{ x: 0.2, y: 0.2 }],
    })
    expect(socket.sent[0]).toEqual({
      type: 'strokeStart',
      payload: {
        id: 'erase-1',
        tool: 'eraser',
        color: '#000000',
        width: 10,
        point: { x: 0.2, y: 0.2 },
      },
    })
  })
})
