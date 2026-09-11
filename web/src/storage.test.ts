import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearClientKey,
  readOrCreateClientKey,
  readSeatTokens,
  removeSeatToken,
  writeSeatToken,
} from './storage'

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

describe('seat token storage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeLocalStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('migrates a legacy single-token string onto a placeholder key', () => {
    localStorage.setItem('hat.rejoin.game-1', 'legacy-token')
    expect(readSeatTokens('game-1')).toEqual({ tokens: { _: 'legacy-token' } })
  })

  it('retires the legacy placeholder when a real seat is written, so the device stays single-seat', () => {
    localStorage.setItem('hat.rejoin.game-1', 'legacy-token')
    writeSeatToken('game-1', 'p1', 'legacy-token')
    // Only the real seat survives — no '_' placeholder to be miscounted as a second seat.
    expect(readSeatTokens('game-1')).toEqual({ tokens: { p1: 'legacy-token' } })
  })

  it('keeps every real seat for a genuine shared device', () => {
    writeSeatToken('game-1', 'p1', 'tok-a')
    writeSeatToken('game-1', 'p2', 'tok-b')
    expect(readSeatTokens('game-1')).toEqual({
      tokens: { p1: 'tok-a', p2: 'tok-b' },
    })
  })

  it('drops one seat token and clears activePlayerId when that seat is removed', () => {
    writeSeatToken('game-1', 'p1', 'tok-a')
    writeSeatToken('game-1', 'p2', 'tok-b')
    removeSeatToken('game-1', 'p2')
    expect(readSeatTokens('game-1')).toEqual({ tokens: { p1: 'tok-a' } })
  })

  it('clears the client key for a Game on Leave', () => {
    const key = readOrCreateClientKey('game-1')
    expect(localStorage.getItem('hat.client.game-1')).toBe(key)
    clearClientKey('game-1')
    expect(localStorage.getItem('hat.client.game-1')).toBeNull()
  })
})
