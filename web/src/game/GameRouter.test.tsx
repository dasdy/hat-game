import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import GameRouter from './GameRouter'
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
  playFormat: 'teams',
  round2Mode: 'charades',
  turnRecap: null,
  recapDeadline: null,
}

let mockStatus: GameStatus = 'joined'
let mockView: GameView | null = readyView

const mockTakeOver = vi.fn()

vi.mock('./useGame', () => ({
  useGame: () => ({
    status: mockStatus,
    view: mockView,
    errorCode: null,
    actions: mockActions,
    canvas: { strokes: [], liveStroke: null, clearNonce: 0 },
    strokeTraffic: {},
    takeOver: mockTakeOver,
  }),
}))

vi.mock('./SubmissionView', () => ({
  default: () => <div data-testid="submission">submission</div>,
}))

vi.mock('./PlayView', () => ({
  default: () => <div data-testid="play">play</div>,
}))

vi.mock('./FinishedView', () => ({
  default: () => <div data-testid="finished">finished</div>,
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

function renderRouter() {
  return render(
    <GameRouter
      gameId="g1"
      joinCode="HATX7"
      link="http://localhost/?code=HATX7"
      nickname="Mara"
      onLeave={vi.fn()}
    />,
  )
}

describe('GameRouter', () => {
  it('shows ended message when the game was reaped', () => {
    mockStatus = 'ended'
    renderRouter()
    expect(screen.getByText('This game has ended.')).toBeInTheDocument()
  })

  it('offers a takeover screen when the seat was opened in another tab', () => {
    mockStatus = 'superseded'
    renderRouter()

    expect(
      screen.getByText('This game is open in another tab'),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Play here/ }))
    expect(mockTakeOver).toHaveBeenCalledTimes(1)
  })

  it('routes to SubmissionView during submission', () => {
    mockView = { ...readyView, stage: 'submission' }
    renderRouter()
    expect(screen.getByTestId('submission')).toBeInTheDocument()
  })

  it('routes to PlayView during play', () => {
    mockView = { ...readyView, stage: 'play' }
    renderRouter()
    expect(screen.getByTestId('play')).toBeInTheDocument()
  })

  it('routes to FinishedView when the game is finished', () => {
    mockView = { ...readyView, stage: 'finished' }
    renderRouter()
    expect(screen.getByTestId('finished')).toBeInTheDocument()
  })

  it('renders the lobby during configuration', () => {
    renderRouter()
    expect(screen.getByRole('heading', { name: 'Lobby' })).toBeInTheDocument()
  })
})
