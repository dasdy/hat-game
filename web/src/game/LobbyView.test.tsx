import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import type { GameStatus } from './useGame'
import LobbyView from './LobbyView'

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
  startTurn: vi.fn(),
  gotIt: vi.fn(),
  penalty: vi.fn(),
  addPlayer: vi.fn(),
  removePlayer: vi.fn(),
  activatePlayer: vi.fn(),
}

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
}

let mockStatus: GameStatus = 'joined'
let mockView: GameView = readyView

const mockTakeOver = vi.fn()

vi.mock('./useGame', () => ({
  useGame: () => ({
    status: mockStatus,
    view: mockView,
    errorCode: null,
    actions: mockActions,
    canvas: { strokes: [], liveStroke: null, clearNonce: 0 },
    takeOver: mockTakeOver,
  }),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(async () => {
  mockStatus = 'joined'
  mockView = readyView
  await i18n.changeLanguage('en')
})

describe('LobbyView', () => {
  it('enables lock and start for a ready host roster', () => {
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    const startButton = screen.getByRole('button', { name: /Lock & start/ })
    expect(startButton).not.toBeDisabled()
  })

  it('shows ended message when the game was reaped', () => {
    mockStatus = 'ended'
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('This game has ended.')).toBeInTheDocument()
  })

  it('offers a takeover screen when the seat was opened in another tab', () => {
    mockStatus = 'superseded'
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByText('This game is open in another tab'),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Play here/ }))
    expect(mockTakeOver).toHaveBeenCalledTimes(1)
  })

  it('shows host controls on a shared device when the host seat is seated here', () => {
    mockView = {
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
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('button', { name: /Lock & start/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Pass the device to/i)).not.toBeInTheDocument()
  })

  it('picks a team in one tap when this device has a single player', () => {
    mockView = {
      ...readyView,
      youId: 'p3',
      hostId: 'p1',
      seatedPlayerIds: [],
      players: readyView.players.map((player) =>
        player.id === 'p3' ? { ...player, teamId: '' } : player,
      ),
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Iris"
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('selected')).toBeInTheDocument()
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Iris here/i })[0],
    )

    expect(mockActions.pickTeam).toHaveBeenCalledWith('t1')
    expect(mockActions.assignTeam).not.toHaveBeenCalled()
  })

  it('assigns any seated player when the host uses team drop', () => {
    mockView = {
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
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Mara/ }))
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Mara here/i })[0],
    )

    expect(mockActions.assignTeam).toHaveBeenCalledWith('p1', 't1')
    expect(mockActions.pickTeam).not.toHaveBeenCalled()
  })

  it('hides team columns in Free-for-all', () => {
    mockView = {
      ...readyView,
      playFormat: 'freeForAll',
      players: readyView.players.map((player) => ({
        ...player,
        teamId: '',
      })),
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    expect(screen.queryByText('Team 1')).not.toBeInTheDocument()
    expect(screen.getByText('Players')).toBeInTheDocument()
    expect(screen.queryByText(/Use \+ team to add/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Add a team')).not.toBeInTheDocument()
  })

  it('shows confirmation before switching to Free-for-all with assignments', () => {
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Free-for-all' }))
    expect(screen.getByText(/clears all team assignments/i)).toBeInTheDocument()
    expect(mockActions.setPlayFormat).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Switch' }))
    expect(mockActions.setPlayFormat).toHaveBeenCalledWith('freeForAll')
  })

  it('enables lock and start in FFA with two players', () => {
    mockView = {
      ...readyView,
      playFormat: 'freeForAll',
      players: readyView.players.slice(0, 2).map((player) => ({
        ...player,
        teamId: '',
      })),
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('button', { name: /Lock & start/ }),
    ).not.toBeDisabled()
  })

  it('lets the host switch Round 2 to Drawing', () => {
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Drawing' }))
    expect(mockActions.updateSettings).toHaveBeenCalledWith({
      round2Mode: 'drawing',
    })
  })

  it('shows Round 2 mode read-only for non-hosts', () => {
    mockView = {
      ...readyView,
      youId: 'p3',
      round2Mode: 'drawing',
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Iris"
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('Drawing')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Drawing' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Charades' }),
    ).not.toBeInTheDocument()
  })

  it('shows remove control for non-host device seats only', () => {
    mockView = {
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
    }
    render(
      <LobbyView
        gameId="g1"
        joinCode="HATX7"
        link="http://localhost/?code=HATX7"
        nickname="Mara"
        onLeave={vi.fn()}
      />,
    )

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
