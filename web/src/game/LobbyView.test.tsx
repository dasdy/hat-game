import { cleanup, render, screen } from '@testing-library/react'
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
  lockRoster: vi.fn(),
  submitEntry: vi.fn(),
  startPlay: vi.fn(),
  startTurn: vi.fn(),
  gotIt: vi.fn(),
}

const readyView: GameView = {
  joinCode: 'HATX7',
  stage: 'configuration',
  hostId: 'p1',
  youId: 'p1',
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
  roundScores: [],
  intermissionDeadline: null,
  turnDurationSec: 60,
  intermissionDurationSec: 8,
  scoreboard: null,
}

let mockStatus: GameStatus = 'joined'

vi.mock('./useGame', () => ({
  useGame: () => ({
    status: mockStatus,
    view: readyView,
    errorCode: null,
    actions: mockActions,
  }),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(async () => {
  mockStatus = 'joined'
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
})
