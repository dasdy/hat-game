import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import type { GameView } from '../gameView'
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

    const { container } = render(<LiveScoreStrip view={view} isGuesser />)

    const names = [...container.querySelectorAll('.font-semibold')]
      .map((el) => el.textContent.trim())
      .filter((text) => text === 'Theo' || text === 'Mara' || text === 'Iris')
    expect(names).toEqual(['Theo', 'Mara', 'Iris'])
  })

  it('underlines the active FFA describer', () => {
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

    render(<LiveScoreStrip view={view} isGuesser />)

    const maraScore = screen
      .getByText('Mara')
      .closest('li')
      ?.querySelector('.underline')
    expect(maraScore).not.toBeNull()
  })

  it('shows all teams for an in-turn guesser', () => {
    const view = baseView({
      scores: { t1: 3, t2: 1 },
      youId: 'p2',
    })

    render(<LiveScoreStrip view={view} isGuesser />)

    expect(screen.getByText('Reds')).toBeInTheDocument()
    expect(screen.getByText('Blues')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
  })

  it("writes out the viewer's own Team, not just a color or underline", () => {
    const view = baseView({ youId: 'p3', scores: { t1: 3, t2: 1 } })

    render(<LiveScoreStrip view={view} isGuesser />)

    const tag = screen.getByText('Your team')
    expect(tag.closest('li')).toHaveTextContent('Blues')
    expect(screen.getAllByText('Your team')).toHaveLength(1)
    // Tag sits under the name so a long locale cannot shove the score (issue 149).
    expect(tag.parentElement).toHaveClass('flex-col')
  })

  it('keeps the Ukrainian your-team tag under the name', async () => {
    await i18n.changeLanguage('uk')
    const view = baseView({ youId: 'p3', scores: { t1: 3, t2: 1 } })

    render(<LiveScoreStrip view={view} isGuesser />)

    const tag = screen.getByText('Твоя команда')
    expect(tag.closest('li')).toHaveTextContent('Blues')
    expect(tag.parentElement).toHaveClass('flex-col')
  })

  it('tags the viewer as You in Free-for-all', () => {
    const view = baseView({
      playFormat: 'freeForAll',
      youId: 'p2',
      scores: { p1: 1, p2: 0, p3: 0 },
      turn: {
        phase: 'inProgress',
        teamId: 'p1',
        describerId: 'p1',
        deadline: Date.now() + 60000,
      },
    })

    render(<LiveScoreStrip view={view} isGuesser />)

    expect(screen.getByText('You').closest('li')).toHaveTextContent('Theo')
  })

  it('shows nothing for an in-turn teams watcher', () => {
    const view = baseView({
      youId: 'p3',
      scores: { t1: 3, t2: 1 },
    })

    const { container } = render(
      <LiveScoreStrip view={view} isGuesser={false} />,
    )

    expect(container.firstChild).toBeNull()
    expect(screen.queryByText('Reds')).not.toBeInTheDocument()
    expect(screen.queryByText('Blues')).not.toBeInTheDocument()
  })

  it('shows all teams to a guesser', () => {
    const view = baseView({
      turn: {
        phase: 'awaitingStart',
        teamId: 't1',
        describerId: 'p1',
        deadline: 0,
      },
    })

    render(<LiveScoreStrip view={view} isGuesser />)

    expect(screen.getByText('Reds')).toBeInTheDocument()
    expect(screen.getByText('Blues')).toBeInTheDocument()
  })
})
