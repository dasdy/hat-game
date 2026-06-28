import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import type { GameView } from '../connection'
import LiveScoreStrip from './LiveScoreStrip'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

function baseView(overrides: Partial<GameView> = {}): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'play',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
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
    ],
    entriesPerPlayer: 0,
    myEntries: [],
    submissionProgress: null,
    hatSize: 3,
    round: 1,
    scores: { t1: 0, t2: 0 },
    turn: {
      phase: 'inProgress',
      teamId: 't1',
      describerId: 'p1',
      deadline: Date.now() + 60000,
      entry: { id: 'e1', text: 'Marie Curie' },
    },
    turnPenaltyCount: 0,
    roundScores: [{ t1: 0, t2: 0 }],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    turnRecap: null,
    recapDeadline: null,
    ...overrides,
  }
}

describe('LiveScoreStrip', () => {
  it('sorts FFA players by score descending', () => {
    const view = baseView({
      playFormat: 'freeForAll',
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
        {
          id: 'p3',
          nickname: 'Iris',
          teamId: '',
          isHost: false,
          connected: true,
        },
      ],
      scores: { p1: 2, p2: 5, p3: 0 },
      turn: {
        phase: 'inProgress',
        teamId: 'p2',
        describerId: 'p2',
        deadline: Date.now() + 60000,
      },
    })

    const { container } = render(
      <LiveScoreStrip view={view} variant="inTurn" isFFA />,
    )

    const names = [...container.querySelectorAll('.font-bold')]
      .map((el) => el.textContent.trim())
      .filter((text) => text === 'Theo' || text === 'Mara' || text === 'Iris')
    expect(names).toEqual(['Theo', 'Mara', 'Iris'])
  })

  it('highlights the active FFA describer with a ring', () => {
    const view = baseView({
      playFormat: 'freeForAll',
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
      scores: { p1: 1, p2: 0 },
      turn: {
        phase: 'inProgress',
        teamId: 'p1',
        describerId: 'p1',
        deadline: Date.now() + 60000,
      },
    })

    render(<LiveScoreStrip view={view} variant="inTurn" isFFA />)

    const maraSticker = screen.getByText('Mara').closest('[class*="ring"]')
    expect(maraSticker).not.toBeNull()
  })

  it('shows team vs row for an in-turn guesser', () => {
    const view = baseView({
      scores: { t1: 3, t2: 1 },
      youId: 'p2',
    })
    const turn = view.turn
    if (!turn) {
      throw new Error('expected turn')
    }

    render(
      <LiveScoreStrip
        view={view}
        turn={turn}
        variant="inTurn"
        isFFA={false}
        isGuesser
      />,
    )

    expect(screen.getByText(/Reds 3/)).toBeInTheDocument()
    expect(screen.getByText(/Blues 1/)).toBeInTheDocument()
    expect(screen.getByText('vs')).toBeInTheDocument()
  })

  it('shows nothing for an in-turn teams watcher', () => {
    const view = baseView({
      youId: 'p3',
      scores: { t1: 3, t2: 1 },
    })
    const turn = view.turn
    if (!turn) {
      throw new Error('expected turn')
    }

    const { container } = render(
      <LiveScoreStrip
        view={view}
        turn={turn}
        variant="inTurn"
        isFFA={false}
        isGuesser={false}
      />,
    )

    expect(container.firstChild).toBeNull()
    expect(screen.queryByText('Reds')).not.toBeInTheDocument()
    expect(screen.queryByText('Blues')).not.toBeInTheDocument()
  })

  it('shows team stickers in awaiting mode', () => {
    const view = baseView({
      turn: {
        phase: 'awaitingStart',
        teamId: 't1',
        describerId: 'p1',
        deadline: 0,
      },
    })

    render(<LiveScoreStrip view={view} variant="awaiting" isFFA={false} />)

    expect(screen.getByText('Reds')).toBeInTheDocument()
    expect(screen.getByText('Blues')).toBeInTheDocument()
  })
})
