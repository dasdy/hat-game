import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import GameInfoDrawer from './GameInfoDrawer'
import { playInProgressView } from '../testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('GameInfoDrawer', () => {
  it('stays closed until the trigger is tapped, then opens', () => {
    const view = playInProgressView({
      turnGuessed: ['Napoleon', 'Pizza'],
    })
    render(<GameInfoDrawer view={view} />)

    // Closed: no dialog and no roster/guessed content in the DOM (nothing to distract or leak).
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Napoleon')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Game info' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Napoleon')).toBeInTheDocument()
  })
})
