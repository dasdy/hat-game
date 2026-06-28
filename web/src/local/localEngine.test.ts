import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createLocalGame,
  dispatch,
  fromPersisted,
  handoffSafe,
  persistState,
  restoreState,
  toPersisted,
  type LocalEngineState,
} from './localEngine'
import { readLocalGame } from './localGameStorage'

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

function apply(
  state: LocalEngineState,
  command: Parameters<typeof dispatch>[1],
): LocalEngineState {
  const result = dispatch(state, command)
  if (!result.ok) {
    throw new Error(result.code)
  }
  return result.state
}

function setupFourPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'B' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'C' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'D' },
  })
  const [host, b, c, d] = state.players
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: host.id, teamId: state.teams[0].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: b.id, teamId: state.teams[0].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: c.id, teamId: state.teams[1].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: d.id, teamId: state.teams[1].id },
  })
  return state
}

describe('localEngine configuration', () => {
  it('host adds roster and teams without handoff', () => {
    const state = setupFourPlayers()
    expect(state.players).toHaveLength(4)
    expect(state.activePlayerId).toBe(state.hostId)
    expect(handoffSafe(state)).toBe(true)
  })

  it('rejects out-of-stage lockRoster during submission', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const result = dispatch(state, {
      type: 'addPlayer',
      payload: { nickname: 'X' },
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('WRONG_STAGE')
    }
  })
})

describe('localEngine submission', () => {
  it('scopes entry text to the active player after activation', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'secret word' },
    })
    expect(state.submissions[guest.id]).toHaveLength(1)
    expect(state.submissions[state.hostId]).toHaveLength(0)
  })

  it('partial seal collects submitted entries into the hat', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'one' },
    })
    state = apply(state, { type: 'startPlay' })
    expect(state.stage).toBe('play')
    expect(state.hat).toHaveLength(1)
    expect(state.hat[0]?.text).toBe('one')
  })
})

describe('localEngine persistence', () => {
  it('round-trips mid-submission through storage', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'saved' },
    })
    persistState(state)
    const raw = readLocalGame()
    expect(raw?.stage).toBe('submission')
    expect(raw?.submissions[state.hostId]).toHaveLength(1)
    const restored = restoreState()
    expect(restored?.stage).toBe('submission')
    expect(restored?.submissions[state.hostId]).toHaveLength(1)
    expect(fromPersisted(toPersisted(state)).submissions).toEqual(
      state.submissions,
    )
  })
})
