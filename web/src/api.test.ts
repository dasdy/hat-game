import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, createGame, fetchHealth, resolveCode } from './api'

function okJson(body: unknown): Response {
  return { ok: true, json: () => Promise.resolve(body) } as Response
}

function failure(status = 500, body: unknown = {}): Response {
  return { ok: false, status, json: () => Promise.resolve(body) } as Response
}

afterEach(() => {
  vi.restoreAllMocks()
})

function stubFetch(response: Response) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
}

describe('createGame', () => {
  it('posts to /api/games and returns the created game', async () => {
    const fetchMock = stubFetch(
      okJson({ id: 'g1', joinCode: 'HATX7', link: 'http://h/?code=HATX7' }),
    )

    const game = await createGame()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/games',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(game).toEqual({
      id: 'g1',
      joinCode: 'HATX7',
      link: 'http://h/?code=HATX7',
    })
  })

  it('sends timing overrides as a JSON body', async () => {
    const fetchMock = stubFetch(
      okJson({ id: 'g1', joinCode: 'HATX7', link: 'http://h' }),
    )

    await createGame({
      turnDurationsSec: [45, 90, 30],
      intermissionDurationSec: 5,
    })

    expect(fetchMock).toHaveBeenCalledWith('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        turnDurationsSec: [45, 90, 30],
        intermissionDurationSec: 5,
      }),
    })
  })

  it('throws an ApiError with CREATE_FAILED when the server rejects', async () => {
    stubFetch(failure(503))

    await expect(createGame()).rejects.toMatchObject({
      name: 'ApiError',
      code: 'CREATE_FAILED',
      params: { status: 503 },
    })
    await expect(createGame()).rejects.toBeInstanceOf(ApiError)
  })

  it('throws an ApiError with RATE_LIMITED when the server throttles', async () => {
    stubFetch(failure(429, { code: 'RATE_LIMITED' }))

    await expect(createGame()).rejects.toMatchObject({
      name: 'ApiError',
      code: 'RATE_LIMITED',
      params: { status: 429 },
    })
  })
})

describe('resolveCode', () => {
  it('queries /api/games by code and returns the resolved game', async () => {
    const fetchMock = stubFetch(
      okJson({ id: 'g1', link: 'http://h/?code=HATX7' }),
    )

    const resolved = await resolveCode('HATX7')

    expect(fetchMock).toHaveBeenCalledWith('/api/games?code=HATX7')
    expect(resolved).toEqual({ id: 'g1', link: 'http://h/?code=HATX7' })
  })

  it('throws an ApiError with GAME_NOT_FOUND for an unknown code', async () => {
    stubFetch(failure(404, { code: 'GAME_NOT_FOUND' }))

    await expect(resolveCode('NOPE')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'GAME_NOT_FOUND',
    })
  })

  it('throws an ApiError with RATE_LIMITED when resolve is throttled', async () => {
    stubFetch(failure(429, { code: 'RATE_LIMITED' }))

    await expect(resolveCode('NOPE')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'RATE_LIMITED',
      params: { status: 429 },
    })
  })
})

describe('fetchHealth', () => {
  it('returns the reported status on success', async () => {
    stubFetch(okJson({ status: 'ok' }))
    await expect(fetchHealth()).resolves.toBe('ok')
  })

  it('throws an ApiError with HEALTH_CHECK_FAILED on a bad response', async () => {
    stubFetch(failure(500))
    await expect(fetchHealth()).rejects.toMatchObject({
      code: 'HEALTH_CHECK_FAILED',
      params: { status: 500 },
    })
  })
})
