import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasView } from '../game/connection'
import {
  advanceIntermissions,
  createLocalGame,
  dispatch,
  type LocalEngineState,
} from './localEngine'
import { LocalEngineTransport } from './LocalEngineTransport'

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
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const BASE_NOW = Date.parse('2026-06-24T12:00:00Z')

function apply(
  state: LocalEngineState,
  command: Parameters<typeof dispatch>[1],
  now?: number,
): LocalEngineState {
  const result = dispatch(state, command, now)
  if (!result.ok) {
    throw new Error(result.code)
  }
  return result.state
}

function setupFourPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, { type: 'addPlayer', payload: { nickname: 'B' } })
  state = apply(state, { type: 'addPlayer', payload: { nickname: 'C' } })
  state = apply(state, { type: 'addPlayer', payload: { nickname: 'D' } })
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

function reachRound2Drawing(): LocalEngineState {
  let state = setupFourPlayers()
  state = apply(state, {
    type: 'updateSettings',
    payload: { round2Mode: 'drawing' },
  })
  state = apply(state, { type: 'lockRoster' })
  for (const text of ['Marie Curie', 'Rubber duck']) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  state = apply(state, { type: 'startPlay' })
  const describer = state.describerId
  state = apply(
    state,
    { type: 'activatePlayer', payload: { playerId: describer } },
    BASE_NOW,
  )
  state = apply(state, { type: 'startTurn' }, BASE_NOW)
  state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
  state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
  // Emptying the Hat closes Round 1 into recap; confirm to reach the intermission (ADR 0010).
  state = apply(
    state,
    { type: 'activatePlayer', payload: { playerId: state.describerId } },
    BASE_NOW + 2000,
  )
  state = apply(state, { type: 'confirmTurnRecap' }, BASE_NOW + 2000)
  state = advanceIntermissions(
    state,
    (state.intermissionUntil ?? 0) + 1000,
  ).state
  expect(state.round).toBe(2)
  expect(state.round2Mode).toBe('drawing')
  return state
}

function last(canvases: CanvasView[]): CanvasView {
  return canvases[canvases.length - 1]
}

describe('LocalEngineTransport drawing canvas', () => {
  it('records strokes from the active describer during a drawing turn', () => {
    let state = reachRound2Drawing()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW + 3000,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW + 3000)

    const canvases: CanvasView[] = []
    const transport = new LocalEngineTransport(state)
    transport.subscribe({
      onState: vi.fn(),
      onCanvas: (canvas) => canvases.push(canvas),
    })

    const actions = transport.getActions()
    actions.strokeStart({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    actions.strokeEnd({
      id: 's1',
      color: '#000',
      width: 5,
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
    })

    expect(last(canvases).strokes).toHaveLength(1)
    expect(last(canvases).strokes[0].id).toBe('s1')
  })

  it('ignores strokes from a non-describer seat', () => {
    let state = reachRound2Drawing()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW + 3000,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW + 3000)
    state = { ...state, activePlayerId: guesser.id }

    const canvases: CanvasView[] = []
    const transport = new LocalEngineTransport(state)
    transport.subscribe({
      onState: vi.fn(),
      onCanvas: (canvas) => canvases.push(canvas),
    })

    transport.getActions().strokeStart({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })

    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()
  })

  it('clears the canvas when the entry is guessed', () => {
    // Transport dispatches with Date.now(); pin wall clock to the turn's start
    // so live scoring is not rejected as past-deadline.
    vi.useFakeTimers()
    vi.setSystemTime(BASE_NOW + 3000)

    let state = reachRound2Drawing()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW + 3000,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW + 3000)

    const canvases: CanvasView[] = []
    const transport = new LocalEngineTransport(state)
    transport.subscribe({
      onState: vi.fn(),
      onCanvas: (canvas) => canvases.push(canvas),
    })

    const actions = transport.getActions()
    actions.strokeStart({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    actions.strokeEnd({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    expect(last(canvases).strokes).toHaveLength(1)

    actions.gotIt()
    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()

    vi.useRealTimers()
  })

  it('clears the canvas when the turn times out', () => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE_NOW + 3000)

    let state = reachRound2Drawing()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW + 3000,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW + 3000)

    const canvases: CanvasView[] = []
    const transport = new LocalEngineTransport(state)
    transport.subscribe({
      onState: vi.fn(),
      onCanvas: (canvas) => canvases.push(canvas),
    })

    transport.getActions().strokeStart({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    transport.getActions().strokeEnd({
      id: 's1',
      color: '#000',
      width: 5,
      points: [{ x: 0.1, y: 0.1 }],
    })
    expect(last(canvases).strokes).toHaveLength(1)

    vi.advanceTimersByTime(state.turnDurationSec * 1000 + 2000)
    expect(last(canvases).strokes).toHaveLength(0)
    expect(last(canvases).liveStroke).toBeNull()

    vi.useRealTimers()
  })

  it('applies penalty through the transport without wrongStage error', () => {
    // Same clock pin as the gotIt canvas test: transport uses Date.now().
    vi.useFakeTimers()
    vi.setSystemTime(BASE_NOW)

    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (const text of ['Marie Curie', 'Rubber duck']) {
      state = apply(state, { type: 'submitEntry', payload: { text } })
    }
    state = { ...apply(state, { type: 'startPlay' }), penaltyMode: 'hard' }
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)

    const errors: string[] = []
    const views: ReturnType<LocalEngineTransport['getSnapshot']>[] = []
    const transport = new LocalEngineTransport(state)
    transport.subscribe({
      onState: (view) => views.push(view),
      onError: (code) => errors.push(code),
    })

    transport.getActions().penalty()
    expect(errors).toEqual([])
    const latest = views[views.length - 1]
    expect(latest?.turnPenaltyCount).toBe(1)
    expect(latest?.scores[state.teams[0].id]).toBe(-1)

    vi.useRealTimers()
  })

  it('routes a developer-mode command through transport.send to the view (issue 78)', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (const text of ['Marie Curie', 'Rubber duck', 'Tesla coil']) {
      state = apply(state, { type: 'submitEntry', payload: { text } })
    }
    state = apply(state, { type: 'startPlay' })
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)

    const errors: string[] = []
    const views: ReturnType<LocalEngineTransport['getSnapshot']>[] = []
    const transport = new LocalEngineTransport(state)
    transport.subscribe({
      onState: (view) => views.push(view),
      onError: (code) => errors.push(code),
    })

    // The exact path a DevPanel button uses: bindDevActions → transport.send.
    transport.send({ type: 'devSkipTimer' })

    expect(errors).toEqual([])
    expect(views[views.length - 1]?.turn?.phase).toBe('recap')
  })
})
