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

  const players = [
    { id: 'p1', nickname: 'Mara', teamId: 't1', isHost: true, connected: true },
    {
      id: 'p2',
      nickname: 'Theo',
      teamId: 't2',
      isHost: false,
      connected: true,
    },
  ]

  it.each([
    {
      name: 'player nickname, entry text, and seconds',
      callouts: [
        {
          code: 'bestDescriber',
          subjects: [{ kind: 'player' as const, playerId: 'p1' }],
          value: 9,
          valueFormat: 'count' as const,
        },
        {
          code: 'fastestGuess',
          subjects: [{ kind: 'entry' as const, text: 'космодром' }],
          value: 700,
          valueFormat: 'durationMs' as const,
        },
      ],
      texts: [
        'Fun stats',
        'Best describer',
        'Mara',
        '9',
        'Fastest guess',
        'космодром',
        '0.7s',
      ],
    },
    {
      name: 'co-winner subjects joined with &',
      callouts: [
        {
          code: 'sharpestGuesser',
          subjects: [
            { kind: 'player' as const, playerId: 'p1' },
            { kind: 'player' as const, playerId: 'p2' },
          ],
          value: 3,
          valueFormat: 'count' as const,
        },
      ],
      texts: ['Mara & Theo'],
    },
    {
      name: 'Word machine, Lightning guesser, and Butterfingers',
      callouts: [
        {
          code: 'wordMachine',
          subjects: [{ kind: 'player' as const, playerId: 'p1' }],
          value: 12,
          valueFormat: 'count' as const,
        },
        {
          code: 'lightningGuesser',
          subjects: [{ kind: 'player' as const, playerId: 'p2' }],
          value: 1500,
          valueFormat: 'durationMs' as const,
        },
        {
          code: 'butterfingers',
          subjects: [{ kind: 'player' as const, playerId: 'p1' }],
          value: 4,
          valueFormat: 'count' as const,
        },
      ],
      texts: ['Word machine', 'Lightning guesser', 'Butterfingers', '1.5s'],
    },
  ])('renders fun-stat callouts: $name', ({ callouts, texts }) => {
    render(
      <FinishedView
        view={finishedStageView({ players, stats: { callouts } })}
        onLeave={vi.fn()}
      />,
    )
    for (const text of texts) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
  })

  it('explains every award with a blurb under the label, in both locales', async () => {
    // Every stat code the engines can emit needs `.label` AND `.blurb` in en and uk — the card
    // renders the blurb unconditionally, so a missing key would surface as a raw i18n path.
    const codes = [
      'bestDescriber',
      'quickestDescriber',
      'sharpestGuesser',
      'hardestWorker',
      'wordMachine',
      'lightningGuesser',
      'butterfingers',
      'clutch',
      'picasso',
      'fastestGuess',
      'slowestGuess',
      'hardestWord',
      'toughCookie',
      'masterpiece',
    ]
    for (const locale of ['en', 'uk'] as const) {
      await i18n.changeLanguage(locale)
      for (const code of codes) {
        const blurb = i18n.t(`flow.finished.stats.${code}.blurb`)
        expect(blurb).not.toBe(`flow.finished.stats.${code}.blurb`)
      }
    }
    await i18n.changeLanguage('en')

    const view = finishedStageView({
      players,
      stats: {
        callouts: [
          {
            code: 'clutch',
            subjects: [{ kind: 'player', playerId: 'p1' }],
            value: 700,
            valueFormat: 'durationMs',
          },
        ],
      },
    })
    render(<FinishedView view={view} onLeave={vi.fn()} />)

    expect(
      screen.getByText('Landed a word with the least time left on the clock.'),
    ).toBeInTheDocument()
  })

  it('renders no stats section when there are no callouts', () => {
    render(<FinishedView view={finishedStageView({})} onLeave={vi.fn()} />)

    expect(screen.queryByText('Fun stats')).not.toBeInTheDocument()
  })
})
