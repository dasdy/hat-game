import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import FinishedView from './FinishedView'
import { finishedStageView } from './testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('FinishedView', () => {
  it('declares the cumulative winner and shows per-round subtotals', () => {
    render(<FinishedView view={finishedStageView({})} onLeave={vi.fn()} />)

    expect(screen.getByText(/Reds wins/)).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('2 · 0 · 2')).toBeInTheDocument()
  })

  it('ranks players (not teams) in Free-for-all', () => {
    const view = finishedStageView({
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
    const view = finishedStageView({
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
