import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  apply,
  expectReject,
  fakeLocalStorage,
  reachPlay,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const NOW = Date.parse('2026-06-24T12:00:00Z')

describe('rematch (mirrors registry.Rematch)', () => {
  it('sends a Finished Game back to the lobby with the roster and settings kept', () => {
    const playing = reachPlay(['a', 'b', 'c'], 'hard')
    const finished = apply(playing, { type: 'devJumpToFinished' }, NOW)
    expect(finished.stage).toBe('finished')

    const later = NOW + 20 * 60_000
    const state = apply(finished, { type: 'rematch' }, later)

    expect(state.stage).toBe('configuration')
    expect(state.rosterLocked).toBe(false)
    expect(state.players).toEqual(finished.players)
    expect(state.teams).toEqual(finished.teams)
    expect(state.hostId).toBe(finished.hostId)
    expect(state.penaltyMode).toBe('hard')
    expect(state.turnDurationsSec).toEqual(finished.turnDurationsSec)
    expect(state.createdAt).toBe(later)
    expect(state.seq).toBeGreaterThan(finished.seq)
    // Everything the next Game must start without.
    expect(state.round).toBe(0)
    expect(state.scores).toEqual({})
    expect(state.roundScores).toEqual([])
    expect(state.sealedEntries).toEqual([])
    expect(state.hat).toEqual([])
    expect(state.submissions).toEqual({})
    expect(state.teamOrder).toEqual([])
    expect(state.telemetry).toEqual({ entries: {}, describers: {} })

    // The kept Teams are still ready, so the Host can lock straight away.
    expect(apply(state, { type: 'lockRoster' }, later).stage).toBe('submission')
  })

  it('is rejected before the Game is Finished', () => {
    expectReject(reachPlay(['a']), { type: 'rematch' }, 'WRONG_STAGE')
  })
})
