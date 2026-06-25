import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameConnection, type GameView } from './connection'
import type { Command } from './protocol'

// A minimal WebSocket stand-in: it records sent frames and lets the test drive open/message
// events, since jsdom has no WebSocket implementation.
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

// jsdom does not expose localStorage in this setup; back it with a simple in-memory map.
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
  const states: GameView[] = []
  const errors: string[] = []
  const connection = new GameConnection('game-1', 'Mara', {
    onState: (view) => states.push(view),
    onError: (code) => errors.push(code),
    onEnded: vi.fn(),
    onClosed: vi.fn(),
  })
  connection.connect()
  const socket = FakeWebSocket.instances[0]
  return { connection, socket, states, errors }
}

describe('GameConnection', () => {
  it('sends a join command on open', () => {
    const { socket } = connect()
    socket.open()
    expect(socket.sent).toEqual([
      { type: 'join', payload: { nickname: 'Mara', rejoinToken: undefined } },
    ])
  })

  it('folds snapshot, welcome, and roster deltas into a view', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        players: [],
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })
    socket.receive({
      seq: 1,
      type: 'playerJoined',
      payload: {
        player: { id: 'p1', nickname: 'Mara', isHost: true, connected: true },
        hostId: 'p1',
      },
    })

    const latest = states.at(-1)
    expect(latest?.youId).toBe('p1')
    expect(latest?.players).toEqual([
      { id: 'p1', nickname: 'Mara', isHost: true, connected: true },
    ])
    expect(latest?.hostId).toBe('p1')
    // The rejoin token is persisted so a reconnect can reclaim this seat.
    expect(localStorage.getItem('hat.rejoin.game-1')).toBe('tok')
  })

  it('holds a disconnected seat in place and transfers host on hostChanged', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        players: [
          { id: 'p1', nickname: 'Mara', isHost: true, connected: true },
          { id: 'p2', nickname: 'Theo', isHost: false, connected: true },
        ],
      },
    })
    // The host's seat drops: held in place (same order), marked offline, still host.
    socket.receive({
      seq: 1,
      type: 'playerDisconnected',
      payload: { playerId: 'p1' },
    })
    let latest = states.at(-1)
    expect(latest?.players.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(latest?.players[0]).toMatchObject({ id: 'p1', connected: false })
    expect(latest?.hostId).toBe('p1')

    // After the grace window the role transfers to the connected guest.
    socket.receive({ seq: 2, type: 'hostChanged', payload: { hostId: 'p2' } })
    latest = states.at(-1)
    expect(latest?.hostId).toBe('p2')
    expect(latest?.players.find((p) => p.id === 'p2')?.isHost).toBe(true)
    expect(latest?.players.find((p) => p.id === 'p1')?.isHost).toBe(false)
  })

  it('upserts a reconnecting seat in place rather than re-appending it', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        players: [
          { id: 'p1', nickname: 'Mara', isHost: true, connected: false },
          { id: 'p2', nickname: 'Theo', isHost: false, connected: true },
        ],
      },
    })
    socket.receive({
      seq: 1,
      type: 'playerJoined',
      payload: {
        player: { id: 'p1', nickname: 'Mara', isHost: true, connected: true },
        hostId: 'p1',
      },
    })
    const latest = states.at(-1)
    // Order is preserved (no jump to the end) and the seat is connected again.
    expect(latest?.players.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(latest?.players[0]).toMatchObject({ id: 'p1', connected: true })
  })

  it('requests a fresh snapshot when a sequence gap is detected', () => {
    const { socket } = connect()
    socket.open()
    socket.sent.length = 0 // drop the join frame
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        players: [],
      },
    })
    // Skip seq 1 — deliver seq 2 to force a gap.
    socket.receive({
      seq: 2,
      type: 'playerJoined',
      payload: {
        player: { id: 'p2', nickname: 'Theo', isHost: false },
        hostId: 'p1',
      },
    })

    expect(socket.sent).toContainEqual({ type: 'requestSnapshot' })
  })

  it('reopens the socket after an unexpected close and stops once closed deliberately', () => {
    vi.useFakeTimers()
    try {
      const { connection, socket } = connect()
      socket.open()

      // An unexpected drop schedules a reconnect that re-sends the join (with the stored token).
      socket.close()
      expect(FakeWebSocket.instances).toHaveLength(1)
      vi.advanceTimersByTime(6000)
      expect(FakeWebSocket.instances).toHaveLength(2)

      const reopened = FakeWebSocket.instances[1]
      reopened.open()
      expect(reopened.sent).toContainEqual({
        type: 'join',
        payload: { nickname: 'Mara', rejoinToken: undefined },
      })

      // A deliberate close halts the reconnect loop: no new socket appears.
      connection.close()
      vi.advanceTimersByTime(6000)
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
