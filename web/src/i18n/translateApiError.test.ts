import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../api'
import i18n from './index'
import { translateApiError, translateErrorCode } from './translateApiError'

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('translateErrorCode', () => {
  it('maps a known error code to its localized message', () => {
    expect(translateErrorCode('NOT_HOST')).toBe('only the host can do that')
    expect(translateErrorCode('GAME_NOT_FOUND')).toBe(
      'no game found for that code',
    )
  })

  it('interpolates params into the message', () => {
    expect(translateErrorCode('HEALTH_CHECK_FAILED', { status: 503 })).toBe(
      'health check failed: 503',
    )
  })

  it('maps RATE_LIMITED to its localized message', () => {
    expect(translateErrorCode('RATE_LIMITED')).toBe(
      'too many attempts — please wait and try again',
    )
  })

  it('falls back to a generic message for an unknown code', () => {
    expect(translateErrorCode('SOMETHING_NEW')).toBe('unknown error')
  })
})

describe('translateApiError', () => {
  it('translates an ApiError through its code and params', () => {
    expect(
      translateApiError(new ApiError('CREATE_FAILED', { status: 500 })),
    ).toBe("couldn't create a game — please try again")
  })

  it('passes through a plain Error message', () => {
    expect(translateApiError(new Error('boom'))).toBe('boom')
  })

  it('falls back to a generic message for a non-error value', () => {
    expect(translateApiError('nope')).toBe('unknown error')
    expect(translateApiError(undefined)).toBe('unknown error')
  })
})
