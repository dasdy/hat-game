import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import TurnRecapView from './TurnRecapView'
import { mockGameActions, turnRecapView } from './testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('TurnRecapView', () => {
  it('shows Describer word list and confirm button', () => {
    render(
      <TurnRecapView
        view={turnRecapView({})}
        actions={mockGameActions()}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByText('Marie Curie')).toBeInTheDocument()
    // The confirm button is green and says what it settles (critique 2026-11-30, issue 6).
    expect(
      screen.getByRole('button', { name: /^Confirm \+\d+ for .+ ▶$/ }),
    ).toBeInTheDocument()
    // Recap names which Round/mode it belongs to (issue 74).
    expect(screen.getByText('Round 1 · Alias')).toBeInTheDocument()
  })

  it('shows secret message on Everyone tab for non-Describers', () => {
    render(
      <TurnRecapView
        view={turnRecapView({
          youId: 'p2',
          turnRecap: { turnScore: 2, wordsReturning: 0 },
        })}
        actions={mockGameActions()}
        isDescriber={false}
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByText(/words stay secret/i)).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
  })

  it('tells non-Describers who they are waiting for and when the recap auto-confirms', () => {
    render(
      <TurnRecapView
        view={turnRecapView({
          youId: 'p2',
          recapDeadline: Date.now() + 12_000,
          turnRecap: { turnScore: 2, wordsReturning: 0 },
        })}
        actions={mockGameActions()}
        isDescriber={false}
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      /Waiting for Mara to confirm…/,
    )
    expect(screen.getByText(/Auto-confirms in 1[12]s/)).toBeInTheDocument()
  })

  it('hides the auto-confirm countdown when there is no deadline (local game)', () => {
    render(
      <TurnRecapView
        view={turnRecapView({
          youId: 'p2',
          recapDeadline: null,
          turnRecap: { turnScore: 2, wordsReturning: 0 },
        })}
        actions={mockGameActions()}
        isDescriber={false}
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByText(/Waiting for Mara to confirm…/)).toBeInTheDocument()
    expect(screen.queryByText(/Auto-confirms/)).not.toBeInTheDocument()
  })

  it.each([
    {
      name: 'a timeout',
      recap: { reason: 'timeout' as const, turnScore: 1, wordsReturning: 1 },
      round: 1,
      headline: 'Time!',
    },
    {
      name: 'an emptied Hat that ends the Round',
      recap: { reason: 'hatEmpty' as const, turnScore: 3, wordsReturning: 0 },
      round: 1,
      headline: 'Hat empty — Round 1 done!',
    },
    {
      name: 'an emptied Hat on the final Round',
      recap: { reason: 'hatEmpty' as const, turnScore: 3, wordsReturning: 0 },
      round: 3,
      headline: 'Hat empty — that was the last Round!',
    },
    {
      name: 'an emptied Hat with Entries still coming back',
      recap: { reason: 'hatEmpty' as const, turnScore: 1, wordsReturning: 2 },
      round: 1,
      headline: 'Hat empty for now!',
    },
  ])('headlines $name from the recap reason', ({ recap, round, headline }) => {
    render(
      <TurnRecapView
        view={turnRecapView({ round, turnRecap: recap })}
        actions={mockGameActions()}
        isDescriber={false}
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      headline,
    )
  })

  it.each([
    {
      name: 'Penalty',
      button: 'Penalty',
      view: () => turnRecapView({ penaltyMode: 'hard' }),
      outcome: 'penalty' as const,
    },
    {
      name: 'No Points',
      button: 'No Points',
      view: () => turnRecapView({}),
      outcome: 'neutral' as const,
    },
  ])(
    'calls reviseTurnOutcome with $outcome from the $name control',
    ({ button, view, outcome }) => {
      const act = mockGameActions()
      render(
        <TurnRecapView
          view={view()}
          actions={act}
          isDescriber
          onLeave={vi.fn()}
        />,
      )
      fireEvent.click(screen.getAllByRole('button', { name: button })[0])
      expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
        { entryId: 'e1', outcome },
      ])
    },
  )

  it('lets the Describer reclassify a timed-out missed row as Got it (issue 68)', () => {
    const act = mockGameActions()
    render(
      <TurnRecapView
        view={turnRecapView({
          turnRecap: {
            turnScore: 0,
            wordsReturning: 1,
            log: [{ entryId: 'e1', text: 'Marie Curie', outcome: 'missed' }],
          },
        })}
        actions={act}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    // The missed row is labelled and editable: it exposes the outcome controls like any other row.
    expect(screen.getByText('missed')).toBeInTheDocument()
    expect(screen.getByText('back in hat')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Got' }))
    expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
      { entryId: 'e1', outcome: 'got', guesserId: undefined },
    ])
  })

  it('lets FFA re-credit a Got it after moving a row off got', () => {
    const act = mockGameActions()
    render(
      <TurnRecapView
        view={turnRecapView({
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
          turn: {
            phase: 'recap',
            teamId: '',
            describerId: 'p1',
            recapDeadline: Date.now() + 60_000,
          },
          turnRecap: {
            turnScore: -1,
            wordsReturning: 1,
            // A correctly-guessed Entry mis-tapped to Penalty: the guesser was cleared.
            log: [{ entryId: 'e1', text: 'Marie Curie', outcome: 'penalty' }],
          },
        })}
        actions={act}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    // Guesser buttons must render for the non-got row so the credit can be restored.
    fireEvent.click(screen.getByRole('button', { name: 'Theo' }))
    expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
      { entryId: 'e1', outcome: 'got', guesserId: 'p2' },
    ])
  })

  it('hides the redundant Got outcome button in FFA (guesser buttons stand in)', () => {
    render(
      <TurnRecapView
        view={turnRecapView({
          playFormat: 'freeForAll',
          // Hard mode keeps the Penalty outcome, so the Got button is the only one dropped.
          penaltyMode: 'hard',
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
          turn: {
            phase: 'recap',
            teamId: '',
            describerId: 'p1',
            recapDeadline: Date.now() + 60_000,
          },
          turnRecap: {
            turnScore: 2,
            wordsReturning: 0,
            log: [
              {
                entryId: 'e1',
                text: 'Marie Curie',
                outcome: 'got',
                guesserId: 'p2',
              },
            ],
          },
        })}
        actions={mockGameActions()}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    expect(
      screen.queryByRole('button', { name: 'Got' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Penalty' })).toBeInTheDocument()
  })

  it.each([
    {
      count: 2,
      text: '2 discarded · back in the hat',
    },
    {
      count: 0,
      text: null,
    },
  ])(
    'Easy discard tally when turnPenaltyCount is $count',
    ({ count, text }) => {
      render(
        <TurnRecapView
          view={turnRecapView({ penaltyMode: 'easy', turnPenaltyCount: count })}
          actions={mockGameActions()}
          isDescriber
          onLeave={vi.fn()}
        />,
      )
      if (text) {
        expect(screen.getByText(text)).toBeInTheDocument()
      } else {
        expect(
          screen.queryByText(/discarded · back in the hat/),
        ).not.toBeInTheDocument()
      }
    },
  )

  it('renders a neutral row as No Points with a 0 indicator', () => {
    render(
      <TurnRecapView
        view={turnRecapView({
          turnRecap: {
            turnScore: 0,
            wordsReturning: 1,
            log: [{ entryId: 'e1', text: 'Marie Curie', outcome: 'neutral' }],
          },
        })}
        actions={mockGameActions()}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    // The neutral outcome pill is the active one for this row.
    expect(screen.getByRole('button', { name: 'No Points' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('back in hat')).toBeInTheDocument()
  })
})
