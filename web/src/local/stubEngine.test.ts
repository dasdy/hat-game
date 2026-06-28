import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readLocalGame } from './localGameStorage'
import {
  addPlayer,
  createLocalGame,
  fromPersisted,
  lockRoster,
  persistState,
  restoreState,
  startPlay,
  toPersisted,
} from './stubEngine'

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

describe('stubEngine', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeLocalStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('creates a configuration game with the host on the roster', () => {
    const state = createLocalGame('Mara', 100)
    expect(state.stage).toBe('configuration')
    expect(state.players).toHaveLength(1)
    expect(state.players[0]?.nickname).toBe('Mara')
    expect(state.players[0]?.isHost).toBe(true)
    expect(state.createdAt).toBe(100)
  })

  it('round-trips through persistence', () => {
    let state = createLocalGame('Host', 0)
    state = addPlayer(state, 'Guest')
    state = lockRoster(state, 50)
    persistState(state)

    const restored = restoreState()
    expect(restored?.stage).toBe('submission')
    expect(restored?.players).toHaveLength(2)
    expect(restored?.players.map((p) => p.nickname)).toEqual(['Host', 'Guest'])
  })

  it('advances to play and bumps progress', () => {
    let state = lockRoster(createLocalGame('Host', 0), 10)
    state = startPlay(state, 200)
    expect(state.stage).toBe('play')
    expect(state.lastProgressAt).toBe(200)

    persistState(state)
    const raw = readLocalGame()
    expect(raw?.stage).toBe('play')
    expect(fromPersisted(toPersisted(state)).stage).toBe('play')
  })
})
