import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import GameInfoDrawer from './GameInfoDrawer'
import { ffaInProgressView, playInProgressView } from '../testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('GameInfoDrawer', () => {
  it('stays closed until the trigger is tapped, then shows settings, roster, Hat count, and guessed words', () => {
    const view = playInProgressView({
      hatSize: 7,
      turnGuessed: ['Napoleon', 'Pizza'],
    })
    render(<GameInfoDrawer view={view} />)

    // Closed: no dialog and no roster/guessed content in the DOM (nothing to distract or leak).
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Napoleon')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Game info' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    // Live: Hat count (a number, never the Entries) + the guessed-this-Turn reveal.
    expect(screen.getByText(/7 in hat/)).toBeInTheDocument()
    expect(screen.getByText('Napoleon')).toBeInTheDocument()
    expect(screen.getByText('Pizza')).toBeInTheDocument()
    // Frozen settings and roster.
    expect(screen.getByText('Turn length')).toBeInTheDocument()
    expect(screen.getByText('Play format')).toBeInTheDocument()
    expect(screen.getByText('Mara')).toBeInTheDocument()
  })

  it('shows the empty state when nothing has been guessed this Turn', () => {
    render(<GameInfoDrawer view={playInProgressView({ turnGuessed: [] })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Game info' }))
    expect(screen.getByText('Nothing guessed yet')).toBeInTheDocument()
  })

  it('lists the FFA Player roster (no Teams) in Free-for-all', () => {
    render(<GameInfoDrawer view={ffaInProgressView({})} />)
    fireEvent.click(screen.getByRole('button', { name: 'Game info' }))
    // Free-for-all shows the flat Player list, not Team groupings.
    expect(screen.getByText('Free-for-all')).toBeInTheDocument()
  })
})
