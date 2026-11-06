import { describe, expect, it } from 'vitest'
import type { PersistedLocalGame } from './localGameStorage'
import {
  isPlayStale,
  isPreplayExpired,
  NO_PROGRESS_TTL_MS,
  PREPLAY_TTL_MS,
  shouldDiscard,
} from './localReaper'

const base: PersistedLocalGame = {
  version: 2,
  id: 'g1',
  stage: 'configuration',
  createdAt: 0,
  lastProgressAt: 0,
  hostId: 'p1',
  activePlayerId: 'p1',
  rosterLocked: false,
  teams: [],
  players: [],
  entriesPerPlayer: 5,
  turnDurationsSec: [60, 60, 60],
  intermissionDurationSec: 8,
  playFormat: 'teams',
  round2Mode: 'charades',
  submissions: {},
  hat: [],
  seq: 0,
}

describe('localReaper', () => {
  it('discards configuration games past the pre-play TTL', () => {
    const now = PREPLAY_TTL_MS + 1
    expect(isPreplayExpired(base, now)).toBe(true)
    expect(shouldDiscard(base, now)).toBe(true)
  })

  it('does not discard configuration games within the pre-play TTL', () => {
    expect(isPreplayExpired(base, PREPLAY_TTL_MS)).toBe(false)
  })

  it('does not apply pre-play expiry once Play has started', () => {
    const play = { ...base, stage: 'play' as const, createdAt: 0 }
    expect(isPreplayExpired(play, PREPLAY_TTL_MS + 1)).toBe(false)
  })

  it('discards play-stage games with no progress past the TTL', () => {
    const play = {
      ...base,
      stage: 'play' as const,
      lastProgressAt: 1_000,
    }
    const now = 1_000 + NO_PROGRESS_TTL_MS + 1
    expect(isPlayStale(play, now)).toBe(true)
    expect(shouldDiscard(play, now)).toBe(true)
  })

  it('keeps play-stage games when progress is recent', () => {
    const play = {
      ...base,
      stage: 'play' as const,
      lastProgressAt: 5_000,
    }
    expect(isPlayStale(play, 5_000 + NO_PROGRESS_TTL_MS)).toBe(false)
  })
})
