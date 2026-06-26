import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from './i18n'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.resetModules()
  window.history.pushState({}, '', '/')
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

async function loadApp() {
  const { default: App } = await import('./App')
  return App
}

describe('App / create-join flow', () => {
  it('renders the splash screen with create and join actions', async () => {
    const App = await loadApp()
    render(<App />)
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '+ Create game' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Join game' }),
    ).toBeInTheDocument()
  })

  it('translates the splash when the locale switches', async () => {
    const App = await loadApp()
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'UA' }))
    expect(
      screen.getByRole('button', { name: '+ Створити гру' }),
    ).toBeInTheDocument()
  })
})

describe('App / dev routes', () => {
  it('serves Toybox on /toybox in dev', async () => {
    vi.stubEnv('DEV', true)
    window.history.pushState({}, '', '/toybox')
    const App = await loadApp()
    render(<App />)
    expect(await screen.findByText('Flow 1 · Toybox')).toBeInTheDocument()
  })

  it('falls through to the game on /drawing-demo in production', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('MODE', 'production')
    vi.stubEnv('PROD', true)
    window.history.pushState({}, '', '/drawing-demo')
    const App = await loadApp()
    render(<App />)
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
  })

  it('falls through to the game on /toybox in production', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('MODE', 'production')
    vi.stubEnv('PROD', true)
    window.history.pushState({}, '', '/toybox')
    const App = await loadApp()
    render(<App />)
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
  })
})
