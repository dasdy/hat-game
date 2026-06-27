import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  logConnection,
  reportError,
  setCurrentGameId,
  setErrorReportingEnabled,
} from './observability'

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  setErrorReportingEnabled(true)
  setCurrentGameId(null)
  vi.stubGlobal('location', { href: 'http://localhost/game' })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('reportError', () => {
  it('POSTs to /api/client-error with message, stack, url, and gameId', async () => {
    setCurrentGameId('g1')
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true } as Response)

    reportError(new Error('boom'), { source: 'test' })
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/client-error',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: expect.stringContaining('"message":"boom"') as string,
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/client-error',
      expect.objectContaining({
        body: expect.stringContaining('"gameId":"g1"') as string,
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/client-error',
      expect.objectContaining({
        body: expect.stringContaining(
          '"url":"http://localhost/game"',
        ) as string,
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/client-error',
      expect.objectContaining({
        body: expect.stringContaining('source') as string,
      }),
    )
  })

  it('swallows fetch failures', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))

    expect(() => {
      reportError(new Error('boom'))
    }).not.toThrow()
    await flushPromises()
  })

  it('strips blocked context keys such as Entry text', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true } as Response)

    reportError(new Error('oops'), {
      text: 'secret entry',
      source: 'submit',
    })
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/client-error',
      expect.objectContaining({
        body: expect.not.stringContaining('secret entry') as string,
      }),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/client-error',
      expect.objectContaining({
        body: expect.stringContaining('submit') as string,
      }),
    )
  })

  it('is a no-op when error reporting is disabled', async () => {
    setErrorReportingEnabled(false)
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true } as Response)

    reportError(new Error('boom'))
    await flushPromises()

    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('logConnection', () => {
  it('logs to console.debug in dev builds', () => {
    vi.stubEnv('DEV', true)
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined)

    logConnection('open', { gameId: 'g1' })

    expect(debug).toHaveBeenCalledWith('[hat:connection]', 'open', {
      gameId: 'g1',
    })
  })

  it('is silent in production builds', () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('PROD', true)
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined)

    logConnection('open', { gameId: 'g1' })

    expect(debug).not.toHaveBeenCalled()
  })
})
