import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { LobbyScreen } from './screens'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('LobbyScreen', () => {
  it('moves a picked player to another team', () => {
    render(<LobbyScreen />)

    // Theo starts on Team Blue (3 players); Team Red has 2.
    const theo = screen.getByRole('button', { name: /Theo/ })
    fireEvent.click(theo)

    // Picking a player reveals "move here" on the other team.
    const moveHere = screen.getByRole('button', { name: /move Theo here/ })
    fireEvent.click(moveHere)

    // Theo is now on Team Red; the move affordance is gone.
    expect(
      screen.queryByRole('button', { name: /move Theo here/ }),
    ).not.toBeInTheDocument()
  })

  it('adds a team', () => {
    render(<LobbyScreen />)
    expect(screen.queryByText('Team Green')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Add a team/ }))
    expect(screen.getByText('Team Green')).toBeInTheDocument()
  })

  it('keeps describer entry text out of guesser-facing screens', () => {
    // Sanity: lobby never renders the secret-entry invariant copy.
    render(<LobbyScreen />)
    expect(
      within(document.body).queryByText('Marie Curie'),
    ).not.toBeInTheDocument()
  })
})
