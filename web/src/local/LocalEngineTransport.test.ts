import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyGameView } from '../game/gameView'
import { foldSnapshot } from '../game/foldGameEvent'
import {
  createLocalEngineTransport,
  restoreLocalEngineTransport,
} from './LocalEngineTransport'
import { toSnapshot } from './localEngine'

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
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('LocalEngineTransport', () => {
  it('emits GameView-shaped state after snapshot fold', () => {
    const transport = createLocalEngineTransport('Host')
    const latest = transport.getSnapshot()
    expect(latest?.stage).toBe('configuration')
    expect(latest?.youId).toBeTruthy()
    expect(latest?.seatedPlayerIds.length).toBeGreaterThan(0)
  })

  it('integrates with foldGameEvent via rebuild', () => {
    const transport = createLocalEngineTransport('Host')
    transport.getActions().addPlayer('Theo')
    const view = transport.getSnapshot()
    expect(view?.players.some((player) => player.nickname === 'Theo')).toBe(
      true,
    )
  })

  it('restores persisted mid-submission games', () => {
    const first = createLocalEngineTransport('Host')
    first.getActions().addPlayer('B')
    first.getActions().addPlayer('C')
    first.getActions().addPlayer('D')
    const view = first.getSnapshot()
    if (!view) {
      throw new Error('expected view')
    }
    for (const [index, player] of view.players.entries()) {
      const teamId = index < 2 ? view.teams[0].id : view.teams[1].id
      first.getActions().assignTeam(player.id, teamId)
    }
    first.getActions().lockRoster()
    first.getActions().submitEntry('draft')
    const restored = restoreLocalEngineTransport()
    expect(restored?.getSnapshot()?.stage).toBe('submission')
    expect(restored?.getSnapshot()?.myEntries).toHaveLength(1)
  })

  it('foldSnapshot accepts engine snapshots', () => {
    const transport = createLocalEngineTransport('Host')
    transport.getActions().addPlayer('B')
    const state = transport.getState()
    const snapshot = toSnapshot(state, state.activePlayerId)
    const view = foldSnapshot(emptyGameView, snapshot)
    expect(view.players.length).toBe(2)
  })
})
