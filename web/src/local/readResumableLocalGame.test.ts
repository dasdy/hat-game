import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_GAME_KEY } from './localGameStorage'
import { createLocalGame, persistState } from './localEngine'
import { PREPLAY_TTL_MS } from './localReaper'
import { readResumableLocalGame } from './readResumableLocalGame'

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

describe('readResumableLocalGame', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeLocalStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns a fresh persisted game', () => {
    persistState(createLocalGame('Host', 1_000))
    expect(readResumableLocalGame(1_000)).not.toBeNull()
  })

  it('clears and returns null for an expired pre-play game', () => {
    persistState(createLocalGame('Host', 0))
    expect(readResumableLocalGame(PREPLAY_TTL_MS + 1)).toBeNull()
    expect(localStorage.getItem(LOCAL_GAME_KEY)).toBeNull()
  })
})
