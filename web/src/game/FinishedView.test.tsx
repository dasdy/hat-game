import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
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

  it('declares the cumulative winner and shows per-round subtotals', () => {
    render(<FinishedView view={finishedStageView({})} onLeave={vi.fn()} />)

    expect(
      screen.getByRole('heading', { level: 1, name: /The win goes to Reds/ }),
    ).toBeInTheDocument()
    // The labeled Round table replaces the old unlabeled "2 · 0 · 2" breakdown.
    const table = screen.getByRole('table', { name: 'Score by Round' })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Team', 'R1', 'R2', 'R3', 'Total'])
    const reds = within(table).getByRole('row', { name: /Reds/ })
    expect(
      within(reds)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['2', '0', '2', '4'])
  })

  it('offers the Host a rematch as the primary action, with Leave beside it', () => {
    const onRematch = vi.fn()
    render(
      <FinishedView
        view={finishedStageView({ players, hostId: 'p1', youId: 'p1' })}
        onLeave={vi.fn()}
        onRematch={onRematch}
      />,
    )

    const rematch = screen.getByRole('button', { name: 'Rematch' })
    expect(
      screen.getByText('Same players and Teams. Everyone writes new Entries.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument()

    fireEvent.click(rematch)
    expect(onRematch).toHaveBeenCalledTimes(1)
    // A second tap before the reset lands must not send a second rematch.
    expect(rematch).toBeDisabled()
  })

  it('tells a guest the Host can call the rematch, without offering the button', () => {
    render(
      <FinishedView
        view={finishedStageView({ players, hostId: 'p1', youId: 'p2' })}
        onLeave={vi.fn()}
        onRematch={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Rematch' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText('Mara can call a rematch: same players, new Entries.'),
    ).toBeInTheDocument()
  })

  it('colors each unit by roster index, not by rank (issue 3 of the critique)', () => {
    // Blues sit second on the roster but win, so they lead the podium. They keep Team 2's red.
    const view = finishedStageView({
      scores: { t1: 1, t2: 5 },
      scoreboard: {
        cumulative: { t1: 1, t2: 5 },
        perRound: [{ t1: 1, t2: 5 }],
        winners: ['t2'],
      },
    })
    render(<FinishedView view={view} onLeave={vi.fn()} />)

    const podium = screen.getAllByRole('list')[0]
    const [first, second] = within(podium).getAllByRole('listitem')
    expect(first).toHaveTextContent('Blues')
    expect(within(first).getByText('5')).toHaveStyle({
      background: '#ff5a5f',
    })
    expect(second).toHaveTextContent('Reds')
    expect(within(second).getByText('1')).toHaveStyle({
      background: '#3d8bff',
    })
  })

  it('shows the Players of each unit on the podium', () => {
    render(
      <FinishedView view={finishedStageView({ players })} onLeave={vi.fn()} />,
    )

    const podium = screen.getAllByRole('list')[0]
    expect(within(podium).getByText('Mara')).toBeInTheDocument()
    expect(within(podium).getByText('Theo')).toBeInTheDocument()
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

    expect(
      screen.getByRole('heading', { level: 1, name: /The win goes to Mara/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Reds')).not.toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Score by Round' })
    expect(
      within(table).getByRole('columnheader', { name: 'Player' }),
    ).toBeInTheDocument()
    expect(
      within(within(table).getByRole('row', { name: /Theo/ }))
        .getAllByRole('cell')
        .at(-1)?.textContent,
    ).toBe('8')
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
        'Players of the night',
        'Word of the night',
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
      // Nicknames also sit on the podium, so a name may render more than once.
      expect(screen.getAllByText(text).length).toBeGreaterThan(0)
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

  it('merges word awards for the same Entry into one card', () => {
    const view = finishedStageView({
      players,
      stats: {
        callouts: [
          {
            code: 'slowestGuess',
            subjects: [{ kind: 'entry', text: 'бутерброд' }],
            value: 22000,
            valueFormat: 'durationMs',
          },
          {
            code: 'toughCookie',
            subjects: [{ kind: 'entry', text: 'бутерброд' }],
            value: 5,
            valueFormat: 'count',
          },
          {
            code: 'fastestGuess',
            subjects: [{ kind: 'entry', text: 'космодром' }],
            value: 700,
            valueFormat: 'durationMs',
          },
        ],
      },
    })
    render(<FinishedView view={view} onLeave={vi.fn()} />)

    expect(screen.getAllByText('бутерброд')).toHaveLength(1)
    expect(screen.getByText('Words of the night')).toBeInTheDocument()
    expect(screen.getByText('Slowest guess')).toBeInTheDocument()
    expect(screen.getByText('Tough cookie')).toBeInTheDocument()
  })

  it('flips a Player award to its blurb on tap', () => {
    const view = finishedStageView({
      players,
      stats: {
        callouts: [
          {
            code: 'bestDescriber',
            subjects: [{ kind: 'player', playerId: 'p1' }],
            value: 9,
            valueFormat: 'count',
          },
        ],
      },
    })
    render(<FinishedView view={view} onLeave={vi.fn()} />)

    const card = screen.getByRole('button', {
      description: 'Most words landed per turn described.',
    })
    expect(within(card).getByText('9')).toBeInTheDocument()
    fireEvent.click(card)
    expect(card).toHaveAttribute('aria-pressed', 'true')
    // The name and value stay readable to screen readers, just visually hidden.
    expect(within(card).getByText('9')).toHaveClass('sr-only')
  })

  it('renders no stats section when there are no callouts', () => {
    render(<FinishedView view={finishedStageView({})} onLeave={vi.fn()} />)

    expect(screen.queryByText('Fun stats')).not.toBeInTheDocument()
  })
})
