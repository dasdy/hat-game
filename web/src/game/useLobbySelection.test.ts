import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { GameView } from './gameView'
import { useLobbySelection } from './useLobbySelection'

const actions = {
  pickTeam: vi.fn(),
  assignTeam: vi.fn(),
  renamePlayer: vi.fn(),
  removePlayer: vi.fn(),
}

function readyView(overrides: Partial<GameView> = {}): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'configuration',
    hostId: 'p1',
    youId: 'p3',
    seatedPlayerIds: [],
    teams: [
      { id: 't1', name: 'Team 1' },
      { id: 't2', name: 'Team 2' },
    ],
    players: [
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: 't1',
        isHost: true,
        connected: true,
      },
      {
        id: 'p3',
        nickname: 'Iris',
        teamId: '',
        isHost: false,
        connected: true,
      },
    ],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationsSec: [60, 60, 60],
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

describe('useLobbySelection', () => {
  it('auto-assigns in one tap on a single-player device', () => {
    const view = readyView()
    const { result } = renderHook(() =>
      useLobbySelection({
        view,
        actions,
        hostControls: false,
        isFFA: false,
      }),
    )

    expect(result.current.autoSelectPlayer).toBe(true)
    expect(result.current.isPlayerPicked('p3')).toBe(true)

    act(() => {
      result.current.assignToTeam('t1')
    })

    expect(actions.pickTeam).toHaveBeenCalledWith('t1')
    expect(actions.assignTeam).not.toHaveBeenCalled()
  })

  it('lets the host assign any seated player via drop', () => {
    vi.clearAllMocks()
    const view = readyView({
      youId: 'p2',
      seatedPlayerIds: ['p1', 'p2'],
      players: [
        {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: '',
          isHost: false,
          connected: true,
        },
      ],
    })
    const { result } = renderHook(() =>
      useLobbySelection({
        view,
        actions,
        hostControls: true,
        isFFA: false,
      }),
    )

    act(() => {
      result.current.pickPlayer('', 'p1')
    })
    act(() => {
      result.current.assignToTeam('t1')
    })

    expect(actions.assignTeam).toHaveBeenCalledWith('p1', 't1')
    expect(actions.pickTeam).not.toHaveBeenCalled()
  })

  it('lets a non-host assign a player seated on this device', () => {
    vi.clearAllMocks()
    const view = readyView({
      youId: 'p2',
      seatedPlayerIds: ['p2', 'p5'],
      players: [
        {
          id: 'p1',
          nickname: 'Mara',
          teamId: 't1',
          isHost: true,
          connected: true,
        },
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: '',
          isHost: false,
          connected: true,
        },
        {
          id: 'p5',
          nickname: 'Iris',
          teamId: '',
          isHost: false,
          connected: true,
        },
        ...readyView().players.slice(2),
      ],
    })
    const { result } = renderHook(() =>
      useLobbySelection({
        view,
        actions,
        hostControls: false,
        isFFA: false,
      }),
    )

    act(() => {
      result.current.pickPlayer('', 'p5')
    })
    act(() => {
      result.current.assignToTeam('t2')
    })

    expect(actions.assignTeam).toHaveBeenCalledWith('p5', 't2')
    expect(actions.pickTeam).not.toHaveBeenCalled()
  })

  it('restricts non-host picks to self and seated players', () => {
    vi.clearAllMocks()
    const view = readyView({ youId: 'p3' })
    const { result } = renderHook(() =>
      useLobbySelection({
        view,
        actions,
        hostControls: false,
        isFFA: false,
      }),
    )

    expect(result.current.canPickPlayer(view.players[0])).toBe(false)
    expect(result.current.canPickPlayer(view.players[1])).toBe(true)

    act(() => {
      result.current.pickPlayer('', 'p1')
    })
    expect(result.current.picked).toBeNull()
  })

  it('toggles pick selection off when the same chip is clicked again', () => {
    vi.clearAllMocks()
    const view = readyView({
      youId: 'p1',
      seatedPlayerIds: ['p1'],
      hostId: 'p1',
      players: [
        {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
      ],
    })
    const { result } = renderHook(() =>
      useLobbySelection({
        view,
        actions,
        hostControls: true,
        isFFA: false,
      }),
    )

    act(() => {
      result.current.pickPlayer('', 'p1')
    })
    expect(result.current.picked).toEqual({ teamId: '', playerId: 'p1' })

    act(() => {
      result.current.pickPlayer('', 'p1')
    })
    expect(result.current.picked).toBeNull()
  })

  it('shows drop targets for other teams while a player is picked', () => {
    vi.clearAllMocks()
    const view = readyView({
      youId: 'p1',
      seatedPlayerIds: ['p1'],
      hostId: 'p1',
    })
    const { result } = renderHook(() =>
      useLobbySelection({
        view,
        actions,
        hostControls: true,
        isFFA: false,
      }),
    )

    act(() => {
      result.current.pickPlayer('t1', 'p1')
    })

    expect(result.current.showDropTarget('t1')).toBe(false)
    expect(result.current.showDropTarget('t2')).toBe(true)
  })
})
