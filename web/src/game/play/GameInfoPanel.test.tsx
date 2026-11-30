import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import GameInfoPanel from './GameInfoPanel'
import {
  ffaInProgressView,
  playInProgressView,
  turnRecapView,
} from '../testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('GameInfoPanel', () => {
  it('renders guessed words, frozen settings, and roster', () => {
    const view = playInProgressView({
      turnGuessed: ['Napoleon', 'Pizza'],
    })
    render(<GameInfoPanel view={view} />)

    expect(screen.getByText('Napoleon')).toBeInTheDocument()
    expect(screen.getByText('Pizza')).toBeInTheDocument()
    expect(screen.getByText('Turn length')).toBeInTheDocument()
    expect(screen.getByText('Play format')).toBeInTheDocument()
    expect(screen.getByText('Mara')).toBeInTheDocument()
  })

  it('shows every Round’s Turn length and marks the current Round', () => {
    render(
      <GameInfoPanel
        view={playInProgressView({
          round: 2,
          round2Mode: 'drawing',
          turnDurationsSec: [45, 90, 30],
        })}
      />,
    )

    expect(screen.getByLabelText('Round 1 · Alias: 45s')).not.toHaveAttribute(
      'aria-current',
    )
    expect(screen.getByLabelText('Round 2 · Drawing: 90s')).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(
      screen.getByLabelText('Round 3 · One-word Alias: 30s'),
    ).toBeInTheDocument()
  })

  it('shows the empty state when nothing has been guessed this Turn', () => {
    render(<GameInfoPanel view={playInProgressView({ turnGuessed: [] })} />)
    expect(screen.getByText('Nothing guessed yet')).toBeInTheDocument()
  })

  it('drops the guessed section outside a live Turn so the recap is not contradicted', () => {
    render(<GameInfoPanel view={turnRecapView({ turnGuessed: [] })} />)
    expect(screen.queryByText('Guessed this turn')).not.toBeInTheDocument()
    expect(screen.queryByText('Nothing guessed yet')).not.toBeInTheDocument()
  })

  it('lists the FFA Player roster (no Teams) in Free-for-all', () => {
    render(<GameInfoPanel view={ffaInProgressView({})} />)
    expect(screen.getByText('Free-for-all')).toBeInTheDocument()
  })
})
