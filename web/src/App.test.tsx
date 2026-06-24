import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import i18n from './i18n'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('App / create-join flow', () => {
  it('renders the splash screen with create and join actions', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '+ Create game' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Join game' }),
    ).toBeInTheDocument()
  })

  it('translates the splash when the locale switches', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'UA' }))
    expect(
      screen.getByRole('button', { name: '+ Створити гру' }),
    ).toBeInTheDocument()
  })
})
