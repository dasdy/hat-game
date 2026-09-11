import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasView } from './connection'
import type { GameView } from './gameView'
import type { GameTransportHandlers } from './GameTransport'
import { useGame } from './useGame'

let handlers: GameTransportHandlers
const connect = vi.fn()
const close = vi.fn()
const retryConnection = vi.fn()
const methods = {
  pickTeam: vi.fn(),
  assignTeam: vi.fn(),
  renameTeam: vi.fn(),
  addTeam: vi.fn(),
  removeTeam: vi.fn(),
  updateSettings: vi.fn(),
  setPlayFormat: vi.fn(),
  lockRoster: vi.fn(),
  submitEntry: vi.fn(),
  startPlay: vi.fn(),
  startNextRound: vi.fn(),
  startTurn: vi.fn(),
  gotIt: vi.fn(),
  penalty: vi.fn(),
  confirmTurnRecap: vi.fn(),
  reviseTurnOutcome: vi.fn(),
  addPlayer: vi.fn(),
  removePlayer: vi.fn(),
  activatePlayer: vi.fn(),
  strokeStart: vi.fn(),
  strokePoints: vi.fn(),
  strokeEnd: vi.fn(),
  strokeFill: vi.fn(),
  strokeUndo: vi.fn(),
  strokeClear: vi.fn(),
  recordStrokeBaselineSample: vi.fn(),
}

const construct = vi.fn()

vi.mock('./WsTransport', () => ({
  createWsTransport: (
    gameId: string,
    nickname: string,
    h: GameTransportHandlers,
  ) => {
    construct(gameId, nickname)
    handlers = h
    return {
      connect,
      close,
      retryConnection,
      subscribe: vi.fn(() => () => undefined),
      getSnapshot: vi.fn(() => null),
      send: vi.fn(),
      connection: methods,
    }
  },
}))

function viewWith(overrides: Partial<GameView> = {}): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'configuration',
    teams: [],
    players: [],
    hostId: 'p1',
    youId: null,
    seatedPlayerIds: [],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    turnPenaltyCount: 0,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    penaltyMode: 'easy',
    turnRecap: null,
    recapDeadline: null,
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(() => {
  construct.mockClear()
})

describe('useGame', () => {
  it('connects with the given game id and nickname and starts in connecting', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    expect(construct).toHaveBeenCalledWith('g1', 'Mara')
    expect(connect).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe('connecting')
    expect(result.current.view).toBeNull()
  })

  it('stays connecting on a state without youId, then joins once youId arrives', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onState(viewWith({ youId: null }))
    })
    expect(result.current.status).toBe('connecting')
    expect(result.current.view).not.toBeNull()

    act(() => {
      handlers.onState(viewWith({ youId: 'p1' }))
    })
    expect(result.current.status).toBe('joined')
  })

  it('surfaces a fatal error before a seat is claimed', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onError?.('WRONG_STAGE')
    })
    expect(result.current.status).toBe('error')
    expect(result.current.errorCode).toBe('WRONG_STAGE')
  })

  it('keeps joined status and surfaces inline error codes once seated', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onState(viewWith({ youId: 'p1' }))
    })
    act(() => {
      handlers.onError?.('WRONG_STAGE')
    })
    expect(result.current.status).toBe('joined')
    expect(result.current.errorCode).toBe('WRONG_STAGE')
  })

  it('moves to ended with reaped reason when the game is reaped', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onEnded?.('reaped')
    })
    expect(result.current.status).toBe('ended')
    expect(result.current.endedReason).toBe('reaped')
  })

  it('moves to ended with connectionLost reason when reconnect gives up', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onEnded?.('connectionLost')
    })
    expect(result.current.status).toBe('ended')
    expect(result.current.endedReason).toBe('connectionLost')
  })

  it('moves to superseded when another tab reclaims the seat', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onSuperseded?.()
    })
    expect(result.current.status).toBe('superseded')
  })

  it('treats a close while connecting or joined as closed', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onClosed?.()
    })
    expect(result.current.status).toBe('closed')
  })

  it('keeps a terminal status when the socket later closes', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onError?.('JOIN_FAILED')
    })
    act(() => {
      handlers.onClosed?.()
    })
    expect(result.current.status).toBe('error')
  })

  it('folds the live canvas through onCanvas', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))
    const canvas: CanvasView = {
      strokes: [],
      liveStroke: { id: 's1', color: '#000', width: 4, points: [] },
      clearNonce: 0,
    }

    act(() => {
      handlers.onCanvas?.(canvas)
    })
    expect(result.current.canvas).toBe(canvas)
  })

  it('dispatches actions through the underlying connection', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))
    act(() => {
      handlers.onState(viewWith({ youId: 'p1' }))
    })
    const { actions } = result.current

    actions.pickTeam('t1')
    actions.assignTeam('p2', 't2')
    actions.renameTeam('t1', 'Reds')
    actions.addTeam('Blues')
    actions.removeTeam('t2')
    actions.updateSettings({ round2Mode: 'drawing' })
    actions.setPlayFormat('freeForAll')
    actions.lockRoster()
    actions.submitEntry('cat')
    actions.startPlay()
    actions.startTurn()
    actions.gotIt('p3')
    actions.addPlayer('Theo')
    actions.removePlayer('p2')
    actions.activatePlayer('p1')

    expect(methods.pickTeam).toHaveBeenCalledWith('t1')
    expect(methods.assignTeam).toHaveBeenCalledWith('p2', 't2')
    expect(methods.renameTeam).toHaveBeenCalledWith('t1', 'Reds')
    expect(methods.addTeam).toHaveBeenCalledWith('Blues')
    expect(methods.removeTeam).toHaveBeenCalledWith('t2')
    expect(methods.updateSettings).toHaveBeenCalledWith({
      round2Mode: 'drawing',
    })
    expect(methods.setPlayFormat).toHaveBeenCalledWith('freeForAll')
    expect(methods.lockRoster).toHaveBeenCalledTimes(1)
    expect(methods.submitEntry).toHaveBeenCalledWith('cat')
    expect(methods.startPlay).toHaveBeenCalledTimes(1)
    expect(methods.startTurn).toHaveBeenCalledTimes(1)
    expect(methods.gotIt).toHaveBeenCalledWith('p3')
    expect(methods.addPlayer).toHaveBeenCalledWith('Theo')
    expect(methods.removePlayer).toHaveBeenCalledWith('p2')
    expect(methods.activatePlayer).toHaveBeenCalledWith('p1')
  })

  it('dispatches drawing-stroke actions through the connection', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))
    act(() => {
      handlers.onState(viewWith({ youId: 'p1' }))
    })
    const stroke = { id: 's1', color: '#000', width: 4, points: [] }

    result.current.actions.strokeStart(stroke)
    result.current.actions.strokePoints('s1', [{ x: 1, y: 2 }])
    result.current.actions.strokeEnd(stroke)

    expect(methods.strokeStart).toHaveBeenCalledWith(stroke)
    expect(methods.strokePoints).toHaveBeenCalledWith('s1', [{ x: 1, y: 2 }])
    expect(methods.strokeEnd).toHaveBeenCalledWith(stroke)
  })

  it('retryConnection returns to connecting and retries the transport', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onClosed?.()
    })
    expect(result.current.status).toBe('closed')

    act(() => {
      result.current.retryConnection()
    })
    expect(result.current.status).toBe('connecting')
    expect(retryConnection).toHaveBeenCalledTimes(1)
  })

  it('marks the session closed when the browser goes offline', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onState(viewWith({ youId: 'p1' }))
    })
    expect(result.current.status).toBe('joined')

    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(result.current.status).toBe('closed')
  })

  it('retries the transport when the browser comes back online', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onClosed?.()
    })
    expect(result.current.status).toBe('closed')

    retryConnection.mockClear()
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(result.current.status).toBe('connecting')
    expect(retryConnection).toHaveBeenCalledTimes(1)
  })

  it('surfaces commandBlocked when an action is sent while offline', () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(() => useGame('g1', 'Mara'))

      act(() => {
        handlers.onState(viewWith({ youId: 'p1' }))
      })
      act(() => {
        handlers.onClosed?.()
      })

      act(() => {
        result.current.actions.lockRoster()
      })
      expect(result.current.commandBlocked).toBe(true)

      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(result.current.commandBlocked).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('takeOver returns to connecting and reconnects in place', () => {
    const { result } = renderHook(() => useGame('g1', 'Mara'))

    act(() => {
      handlers.onSuperseded?.()
    })
    expect(result.current.status).toBe('superseded')

    act(() => {
      result.current.takeOver()
    })
    expect(result.current.status).toBe('connecting')
    expect(connect).toHaveBeenCalledTimes(2)
  })

  it('closes the connection on unmount', () => {
    const { unmount } = renderHook(() => useGame('g1', 'Mara'))

    unmount()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('reconnects with a fresh connection when the inputs change', () => {
    const { rerender } = renderHook(({ id }) => useGame(id, 'Mara'), {
      initialProps: { id: 'g1' },
    })
    expect(construct).toHaveBeenCalledTimes(1)

    rerender({ id: 'g2' })
    expect(close).toHaveBeenCalledTimes(1)
    expect(construct).toHaveBeenCalledTimes(2)
    expect(construct).toHaveBeenLastCalledWith('g2', 'Mara')
  })
})
