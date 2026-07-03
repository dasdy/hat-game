import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from './i18n'
import ErrorBoundary from './ErrorBoundary'
import * as observability from './observability'

function Broken(): never {
  throw new Error('render boom')
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('ErrorBoundary', () => {
  it('shows the fallback UI when a child throws', () => {
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )

    expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    expect(
      screen.getByText(/Try again to recover, or reload/i),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Try again/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reload/i })).toBeInTheDocument()
  })

  it('recovers without reloading when the user taps Try again', () => {
    let broken = true
    function Maybe(): ReactElement {
      if (broken) {
        throw new Error('render boom')
      }
      return <p>Recovered</p>
    }

    render(
      <ErrorBoundary>
        <Maybe />
      </ErrorBoundary>,
    )

    expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    broken = false
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }))
    expect(screen.getByText('Recovered')).toBeInTheDocument()
  })

  it('reports the error via observability', () => {
    const reportError = vi.spyOn(observability, 'reportError')
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )

    expect(reportError).toHaveBeenCalledOnce()
    expect(reportError.mock.calls[0]?.[0]).toBeInstanceOf(Error)
  })

  it('reloads the page when the user taps Reload', () => {
    const reload = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload },
    })

    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )

    fireEvent.click(screen.getByRole('button', { name: /Reload/i }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('renders children when there is no error', () => {
    render(
      <ErrorBoundary>
        <p>All good</p>
      </ErrorBoundary>,
    )

    expect(screen.getByText('All good')).toBeInTheDocument()
  })
})
