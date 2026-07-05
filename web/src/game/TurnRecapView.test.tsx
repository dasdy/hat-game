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
    expect(screen.getByText(/next turn/i)).toBeInTheDocument()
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

  it('calls reviseTurnOutcome with penalty from the outcome control', () => {
    const act = mockGameActions()
    render(
      <TurnRecapView
        view={turnRecapView({ penaltyMode: 'hard' })}
        actions={act}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    fireEvent.click(screen.getAllByRole('button', { name: 'Penalty' })[0])
    expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
      { entryId: 'e1', outcome: 'penalty' },
    ])
  })

  it('calls reviseTurnOutcome with neutral from the No Points control', () => {
    const act = mockGameActions()
    render(
      <TurnRecapView
        view={turnRecapView({})}
        actions={act}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    fireEvent.click(screen.getAllByRole('button', { name: 'No Points' })[0])
    expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
      { entryId: 'e1', outcome: 'neutral' },
    ])
  })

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
    // The missed row is editable: it exposes the outcome controls like any other row.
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

  it('shows the Easy-mode discard tally when the Turn had discards (issue 69)', () => {
    render(
      <TurnRecapView
        view={turnRecapView({ penaltyMode: 'easy', turnPenaltyCount: 2 })}
        actions={mockGameActions()}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    expect(
      screen.getByText('2 discarded · back in the hat'),
    ).toBeInTheDocument()
  })

  it('omits the discard tally when the Turn had no discards', () => {
    render(
      <TurnRecapView
        view={turnRecapView({ penaltyMode: 'easy', turnPenaltyCount: 0 })}
        actions={mockGameActions()}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    expect(
      screen.queryByText(/discarded · back in the hat/),
    ).not.toBeInTheDocument()
  })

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
