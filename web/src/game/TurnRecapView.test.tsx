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

  it('calls reviseTurnOutcome when toggling penalty', () => {
    const act = mockGameActions()
    render(
      <TurnRecapView
        view={turnRecapView({})}
        actions={act}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    fireEvent.click(screen.getAllByText(/Penalty/i)[0])
    expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
      { entryId: 'e1', outcome: 'penalty', guesserId: undefined },
    ])
  })
})
