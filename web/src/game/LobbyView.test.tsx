import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameActions, GameView } from './connection'
import LobbyView from './LobbyView'
import type { GameStatus } from './useGame'

const mockActions = {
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
} as GameActions

const readyView: GameView = {
  joinCode: 'HATX7',
  stage: 'configuration',
  hostId: 'p1',
  youId: 'p1',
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
      id: 'p2',
      nickname: 'Theo',
      teamId: 't1',
      isHost: false,
      connected: true,
    },
    {
      id: 'p3',
      nickname: 'Iris',
      teamId: 't2',
      isHost: false,
      connected: true,
    },
    {
      id: 'p4',
      nickname: 'Jonas',
      teamId: 't2',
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
  turnPenaltyCount: 0,
  roundScores: [],
  intermissionDeadline: null,
  turnDurationSec: 60,
  intermissionDurationSec: 8,
  scoreboard: null,
  playFormat: 'teams',
  round2Mode: 'charades',
  turnRecap: null,
  recapDeadline: null,
}

function renderLobby(
  overrides: {
    status?: GameStatus
    view?: GameView
  } = {},
) {
  return render(
    <LobbyView
      joinCode="HATX7"
      link="http://localhost/?code=HATX7"
      status={overrides.status ?? 'joined'}
      view={overrides.view ?? readyView}
      actions={mockActions}
      onLeave={vi.fn()}
    />,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('LobbyView', () => {
  it('enables lock and start for a ready host roster', () => {
    renderLobby()

    const startButton = screen.getByRole('button', { name: /Lock & start/ })
    expect(startButton).not.toBeDisabled()
  })

  it('shows host controls on a shared device when the host seat is seated here', () => {
    renderLobby({
      view: {
        ...readyView,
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
          ...readyView.players.slice(2),
        ],
      },
    })

    expect(
      screen.getByRole('button', { name: /Lock & start/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Pass the device to/i)).not.toBeInTheDocument()
  })

  it('picks a team in one tap when this device has a single player', () => {
    renderLobby({
      view: {
        ...readyView,
        youId: 'p3',
        hostId: 'p1',
        seatedPlayerIds: [],
        players: readyView.players.map((player) =>
          player.id === 'p3' ? { ...player, teamId: '' } : player,
        ),
      },
    })

    expect(screen.getByText('selected')).toBeInTheDocument()
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Iris here/i })[0],
    )

    expect(mockActions.pickTeam).toHaveBeenCalledWith('t1')
    expect(mockActions.assignTeam).not.toHaveBeenCalled()
  })

  it('assigns any seated player when the host uses team drop', () => {
    renderLobby({
      view: {
        ...readyView,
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
          ...readyView.players.slice(2),
        ],
      },
    })

    fireEvent.click(screen.getByRole('button', { name: /Mara/ }))
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Mara here/i })[0],
    )

    expect(mockActions.assignTeam).toHaveBeenCalledWith('p1', 't1')
    expect(mockActions.pickTeam).not.toHaveBeenCalled()
  })

  it('hides team columns in Free-for-all', () => {
    renderLobby({
      view: {
        ...readyView,
        playFormat: 'freeForAll',
        players: readyView.players.map((player) => ({
          ...player,
          teamId: '',
        })),
      },
    })

    expect(screen.queryByText('Team 1')).not.toBeInTheDocument()
    expect(screen.getByText('Players')).toBeInTheDocument()
    expect(screen.queryByText(/Use \+ team to add/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Add a team')).not.toBeInTheDocument()
  })

  it('shows confirmation before switching to Free-for-all with assignments', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: 'Free-for-all' }))
    expect(screen.getByText(/clears all team assignments/i)).toBeInTheDocument()
    expect(mockActions.setPlayFormat).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Switch' }))
    expect(mockActions.setPlayFormat).toHaveBeenCalledWith('freeForAll')
  })

  it('enables lock and start in FFA with two players', () => {
    renderLobby({
      view: {
        ...readyView,
        playFormat: 'freeForAll',
        players: readyView.players.slice(0, 2).map((player) => ({
          ...player,
          teamId: '',
        })),
      },
    })

    expect(
      screen.getByRole('button', { name: /Lock & start/ }),
    ).not.toBeDisabled()
  })

  it('lets the host switch Round 2 to Drawing', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: 'Drawing' }))
    expect(mockActions.updateSettings).toHaveBeenCalledWith({
      round2Mode: 'drawing',
    })
  })

  it('shows Round 2 mode read-only for non-hosts', () => {
    renderLobby({
      view: {
        ...readyView,
        youId: 'p3',
        round2Mode: 'drawing',
      },
    })

    expect(screen.getByText('Drawing')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Drawing' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Charades' }),
    ).not.toBeInTheDocument()
  })

  it('shows remove control for non-host device seats only', () => {
    renderLobby({
      view: {
        ...readyView,
        youId: 'p1',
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
          ...readyView.players.slice(2),
        ],
      },
    })

    expect(screen.getByText('On this device')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Remove Theo from this device' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Remove Mara from this device' }),
    ).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Theo from this device' }),
    )
    expect(mockActions.removePlayer).toHaveBeenCalledWith('p2')
  })
})
