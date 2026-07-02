import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeRemaining } from './playUtils'

describe('computeRemaining', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns 0 for an unset deadline', () => {
    expect(computeRemaining(undefined)).toBe(0)
    expect(computeRemaining(undefined, -18_000)).toBe(0)
  })

  it('counts down from the full duration when clocks agree', () => {
    const now = 1_000_000
    vi.spyOn(Date, 'now').mockReturnValue(now)
    expect(computeRemaining(now + 60_000)).toBe(60)
  })

  it('reproduces the skew bug: a client clock 18s ahead of the server shows 42', () => {
    const serverNow = 1_000_000
    // Server set the deadline 60s out on its own clock; the client's wall clock is 18s ahead.
    vi.spyOn(Date, 'now').mockReturnValue(serverNow + 18_000)
    expect(computeRemaining(serverNow + 60_000)).toBe(42)
  })

  it('renders the full 60s once the server clock offset is applied', () => {
    const serverNow = 1_000_000
    vi.spyOn(Date, 'now').mockReturnValue(serverNow + 18_000)
    // clockOffsetMs = serverTime − Date.now() = -18_000 cancels the client's skew.
    expect(computeRemaining(serverNow + 60_000, -18_000)).toBe(60)
  })
})
