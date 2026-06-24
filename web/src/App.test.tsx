import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import i18n from './i18n'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('App', () => {
  it('renders the Hat title', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok' }),
      }),
    )

    render(<App />)
    expect(screen.getByRole('heading', { name: 'Hat' })).toBeInTheDocument()
  })

  it('shows health status from the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok' }),
      }),
    )

    render(<App />)
    expect(await screen.findByTestId('health')).toHaveTextContent('Server: ok')
  })

  it('renders the Ukrainian title when locale is uk', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok' }),
      }),
    )

    await i18n.changeLanguage('uk')
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Шляпа' })).toBeInTheDocument()
  })

  it('switches locale via the language switcher', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok' }),
      }),
    )

    render(<App />)
    expect(screen.getByRole('heading', { name: 'Hat' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'UA' }))
    expect(screen.getByRole('heading', { name: 'Шляпа' })).toBeInTheDocument()
  })
})
