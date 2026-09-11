import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameWebSocket } from './gameWebSocket'
import type { Command } from './protocol'
import { FakeWebSocket } from './test/fakeWebSocket'

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('GameWebSocket', () => {
  it('send returns false before the socket opens', () => {
    const ws = new GameWebSocket('game-1', {
      onOpen: vi.fn(),
      onMessage: vi.fn(),
      onClose: vi.fn(),
      onReconnectGiveUp: vi.fn(),
    })
    ws.connect()
    expect(ws.send({ type: 'startPlay' })).toBe(false)
  })

  it('send returns true and records the frame when open', () => {
    const ws = new GameWebSocket('game-1', {
      onOpen: vi.fn(),
      onMessage: vi.fn(),
      onClose: vi.fn(),
      onReconnectGiveUp: vi.fn(),
    })
    ws.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    expect(ws.send({ type: 'startPlay' })).toBe(true)
    expect(socket.sent).toEqual([{ type: 'startPlay' }])
  })

  it('send returns false after close', () => {
    const ws = new GameWebSocket('game-1', {
      onOpen: vi.fn(),
      onMessage: vi.fn(),
      onClose: vi.fn(),
      onReconnectGiveUp: vi.fn(),
    })
    ws.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    ws.close()
    expect(ws.send({ type: 'startPlay' })).toBe(false)
  })

  it('invokes onOpen with a working send callback', () => {
    const onOpen = vi.fn((send: (cmd: Command) => boolean) => {
      expect(send({ type: 'requestSnapshot' })).toBe(true)
    })
    const ws = new GameWebSocket('game-1', {
      onOpen,
      onMessage: vi.fn(),
      onClose: vi.fn(),
      onReconnectGiveUp: vi.fn(),
    })
    ws.connect()
    FakeWebSocket.instances[0].open()
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('retryNow opens a socket immediately instead of waiting for backoff', () => {
    vi.useFakeTimers()
    try {
      const ws = new GameWebSocket('game-1', {
        onOpen: vi.fn(),
        onMessage: vi.fn(),
        onClose: vi.fn(),
        onReconnectGiveUp: vi.fn(),
      })
      ws.connect()
      const socket = FakeWebSocket.instances[0]
      socket.open()
      socket.close()
      expect(FakeWebSocket.instances).toHaveLength(1)

      ws.retryNow()
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores a stale close from a superseded socket after retryNow', () => {
    vi.useFakeTimers()
    try {
      const onClose = vi.fn()
      const ws = new GameWebSocket('game-1', {
        onOpen: vi.fn(),
        onMessage: vi.fn(),
        onClose,
        onReconnectGiveUp: vi.fn(),
      })
      ws.connect()
      const first = FakeWebSocket.instances[0]
      first.open()
      first.close() // schedules reconnect
      onClose.mockClear()

      ws.retryNow()
      const second = FakeWebSocket.instances[1]
      second.open()
      expect(ws.isOpen()).toBe(true)

      // A delayed close from the first socket must not null the live one.
      first.close()
      expect(ws.isOpen()).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
