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
