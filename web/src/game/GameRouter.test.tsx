import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import GameRouter from './GameRouter'
import type { GameStatus } from './useGame'
import { gameView, mockGameActions } from './testFixtures'

const mockActions = mockGameActions()

const readyView: GameView = gameView({
  players: [
    {
      id: 'p1',
      nickname: 'Mara',
      teamId: 't1',
      isHost: true,
      connected: true,
    },
  ],
})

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
