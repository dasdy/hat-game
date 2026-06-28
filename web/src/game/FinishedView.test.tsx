import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import FinishedView from './FinishedView'

function finishedView(overrides: Partial<GameView>): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'finished',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: [],
    entriesPerPlayer: 0,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 3,
    scores: { t1: 4, t2: 2 },
    turn: null,
    turnPenaltyCount: 0,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    playFormat: 'teams',
    round2Mode: 'charades',
    scoreboard: {
      cumulative: { t1: 4, t2: 2 },
      perRound: [
        { t1: 2, t2: 0 },
        { t1: 0, t2: 2 },
        { t1: 2, t2: 0 },
      ],
      winners: ['t1'],
    },
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('FinishedView', () => {
  it('declares the cumulative winner and shows per-round subtotals', () => {
    render(<FinishedView view={finishedView({})} onLeave={vi.fn()} />)

    expect(screen.getByText(/Reds wins/)).toBeInTheDocument()
    // Both teams and all three round columns render.
    expect(screen.getByText('R1')).toBeInTheDocument()
    expect(screen.getByText('R3')).toBeInTheDocument()
    // The winner's cumulative total is shown.
    expect(screen.getByText('4')).toBeInTheDocument()
  })

  it('ranks players (not teams) in Free-for-all', () => {
    const view = finishedView({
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
      scores: { p1: 10, p2: 8 },
      scoreboard: {
        cumulative: { p1: 10, p2: 8 },
        perRound: [
          { p1: 4, p2: 2 },
          { p1: 2, p2: 4 },
          { p1: 4, p2: 2 },
        ],
        winners: ['p1'],
      },
    })
    render(<FinishedView view={view} onLeave={vi.fn()} />)

    expect(screen.getByText(/Mara wins/)).toBeInTheDocument()
    expect(screen.getByText('Theo')).toBeInTheDocument()
    expect(screen.queryByText('Reds')).not.toBeInTheDocument()
    expect(screen.getByText('10')).toBeInTheDocument()
  })

  it('shows co-winners on a tie', () => {
    const view = finishedView({
      scores: { t1: 3, t2: 3 },
      scoreboard: {
        cumulative: { t1: 3, t2: 3 },
        perRound: [{ t1: 3, t2: 3 }],
        winners: ['t1', 't2'],
      },
    })
    render(<FinishedView view={view} onLeave={vi.fn()} />)

    expect(screen.getByText(/Reds & Blues tie for the win/)).toBeInTheDocument()
  })
})
