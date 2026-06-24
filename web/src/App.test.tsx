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

describe('App / Toybox shell', () => {
  it('renders the splash screen by default', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
  })

  it('switches screens when a nav item is clicked', () => {
    render(<App />)
    expect(
      screen.queryByRole('heading', { name: 'Lobby' }),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Lobby/ }))
    expect(screen.getByRole('heading', { name: 'Lobby' })).toBeInTheDocument()
  })

  it('translates the nav rail when the locale switches', async () => {
    render(<App />)
    expect(screen.getByRole('button', { name: /Lobby/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'UA' }))
    expect(screen.getByRole('button', { name: /Лобі/ })).toBeInTheDocument()
  })
})
