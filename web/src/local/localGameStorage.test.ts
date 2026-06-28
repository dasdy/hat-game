import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearLocalGame,
  hasLocalGame,
  LOCAL_GAME_KEY,
  readLocalGame,
  writeLocalGame,
  type PersistedLocalGame,
} from './localGameStorage'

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

const sampleGame: PersistedLocalGame = {
  version: 1,
  id: 'local-1',
  stage: 'configuration',
  createdAt: 1_000,
  lastProgressAt: 1_000,
  players: [{ id: 'p1', nickname: 'Host', isHost: true }],
}

describe('localGameStorage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeLocalStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('round-trips a persisted local game', () => {
    writeLocalGame(sampleGame)
    expect(readLocalGame()).toEqual(sampleGame)
    expect(hasLocalGame()).toBe(true)
  })

  it('clears the stored game', () => {
    writeLocalGame(sampleGame)
    clearLocalGame()
    expect(readLocalGame()).toBeNull()
    expect(hasLocalGame()).toBe(false)
    expect(localStorage.getItem(LOCAL_GAME_KEY)).toBeNull()
  })

  it('returns null for corrupt JSON', () => {
    localStorage.setItem(LOCAL_GAME_KEY, 'not-json')
    expect(readLocalGame()).toBeNull()
  })

  it('no-ops when localStorage is unavailable', () => {
    vi.unstubAllGlobals()
    writeLocalGame(sampleGame)
    expect(readLocalGame()).toBeNull()
    expect(hasLocalGame()).toBe(false)
  })
})
