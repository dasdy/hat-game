import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { HandoffScreen, LobbyScreen } from './screens'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('LobbyScreen', () => {
  it('moves a bench player onto a team through the shipped lobby', () => {
    render(<LobbyScreen />)

    fireEvent.click(screen.getByRole('button', { name: 'Nadia' }))
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Nadia here/i })[0],
    )

    expect(
      screen.queryByRole('button', { name: /move Nadia here/i }),
    ).not.toBeInTheDocument()
  })

  it('adds a team', () => {
    render(<LobbyScreen />)
    expect(screen.queryByText('Team Green')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Add a team/ }))
    expect(screen.getByText('Team Green')).toBeInTheDocument()
  })
})

describe('HandoffScreen', () => {
  it('renders the shipped Team switch without the secret Entry', () => {
    render(<HandoffScreen />)

    expect(screen.getByText('Now playing: Team Blue')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Start my turn/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
  })
})
