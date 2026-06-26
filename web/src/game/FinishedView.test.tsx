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
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    playFormat: 'teams',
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
