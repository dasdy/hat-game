import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import GameInfoPanel from './GameInfoPanel'
import { ffaInProgressView, playInProgressView } from '../testFixtures'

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

  it('shows the empty state when nothing has been guessed this Turn', () => {
    render(<GameInfoPanel view={playInProgressView({ turnGuessed: [] })} />)
    expect(screen.getByText('Nothing guessed yet')).toBeInTheDocument()
  })

  it('lists the FFA Player roster (no Teams) in Free-for-all', () => {
    render(<GameInfoPanel view={ffaInProgressView({})} />)
    expect(screen.getByText('Free-for-all')).toBeInTheDocument()
  })
})
