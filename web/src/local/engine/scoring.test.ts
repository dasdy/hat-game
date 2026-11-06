import { DEFAULT_TURN_DURATIONS_SEC } from '../../game/turnDurations'
import { describe, expect, it } from 'vitest'
import { emptyPlayFields } from './lifecycle'
import { creditEntry } from './scoring'
import {
  DEFAULT_ENTRIES,
  DEFAULT_INTERMISSION_SEC,
  type LocalEngineState,
} from './types'

const TEAM_A = 'team-a'
const TEAM_B = 'team-b'

function playState(
  overrides: Partial<LocalEngineState> = {},
): LocalEngineState {
  return {
    id: 'game-1',
    seq: 0,
    stage: 'play',
    createdAt: 0,
    lastProgressAt: 0,
    hostId: 'p0',
    activePlayerId: 'p0',
    rosterLocked: true,
    teams: [
      { id: TEAM_A, name: 'Team 1' },
      { id: TEAM_B, name: 'Team 2' },
    ],
    players: [
      { id: 'p0', nickname: 'Ada', teamId: TEAM_A, isHost: true },
      { id: 'p1', nickname: 'Grace', teamId: TEAM_A, isHost: false },
      { id: 'p2', nickname: 'Katherine', teamId: TEAM_B, isHost: false },
    ],
    entriesPerPlayer: DEFAULT_ENTRIES,
    turnDurationsSec: DEFAULT_TURN_DURATIONS_SEC,
    intermissionDurationSec: DEFAULT_INTERMISSION_SEC,
    playFormat: 'teams',
    round2Mode: 'charades',
    penaltyMode: 'easy',
    submissions: {},
    hat: [],
    round: 1,
    scores: { [TEAM_A]: 0, [TEAM_B]: 0 },
    ...emptyPlayFields(),
    teamOrder: [TEAM_A, TEAM_B],
    roundScores: [{ [TEAM_A]: 0, [TEAM_B]: 0 }],
    describerId: 'p0',
    ...overrides,
  }
}

describe('creditEntry', () => {
  it('credits the active Team +1 in Teams', () => {
    const state = playState()
    const result = creditEntry(state, 'p0', 'p2')
    expect(result).toEqual({
      scores: { [TEAM_A]: 1, [TEAM_B]: 0 },
      roundScores: [{ [TEAM_A]: 1, [TEAM_B]: 0 }],
      turnScoreDelta: 1,
    })
    expect(state.scores).toEqual({ [TEAM_A]: 0, [TEAM_B]: 0 })
  })

  it('starts from 0 when the Team is missing from the score maps', () => {
    const state = playState({ scores: {}, roundScores: [{}] })
    expect(creditEntry(state, 'p0', '')).toEqual({
      scores: { [TEAM_A]: 1 },
      roundScores: [{ [TEAM_A]: 1 }],
      turnScoreDelta: 1,
    })
  })

  it('leaves other Rounds untouched', () => {
    const state = playState({
      round: 2,
      scores: { [TEAM_A]: 4, [TEAM_B]: 1 },
      roundScores: [
        { [TEAM_A]: 4, [TEAM_B]: 1 },
        { [TEAM_A]: 0, [TEAM_B]: 0 },
      ],
    })
    expect(creditEntry(state, 'p0', '')).toEqual({
      scores: { [TEAM_A]: 5, [TEAM_B]: 1 },
      roundScores: [
        { [TEAM_A]: 4, [TEAM_B]: 1 },
        { [TEAM_A]: 1, [TEAM_B]: 0 },
      ],
      turnScoreDelta: 1,
    })
  })

  it('credits the Describer +2 and the Guesser +1 in Free-for-all', () => {
    const state = playState({
      playFormat: 'freeForAll',
      scores: { p0: 0, p1: 0, p2: 0 },
      roundScores: [{ p0: 0, p1: 0, p2: 0 }],
      teamOrder: ['p0', 'p1', 'p2'],
    })
    const result = creditEntry(state, 'p0', 'p1')
    expect(result).toEqual({
      scores: { p0: 2, p1: 1, p2: 0 },
      roundScores: [{ p0: 2, p1: 1, p2: 0 }],
      turnScoreDelta: 3,
    })
  })

  it('starts FFA credit from 0 when Players are missing from the score maps', () => {
    const state = playState({
      playFormat: 'freeForAll',
      scores: {},
      roundScores: [{}],
    })
    expect(creditEntry(state, 'p0', 'p1')).toEqual({
      scores: { p0: 2, p1: 1 },
      roundScores: [{ p0: 2, p1: 1 }],
      turnScoreDelta: 3,
    })
  })

  it('adds FFA credit onto existing Scores', () => {
    const state = playState({
      playFormat: 'freeForAll',
      scores: { p0: 4, p1: 2, p2: 0 },
      roundScores: [
        { p0: 4, p1: 2, p2: 0 },
        { p0: 0, p1: 0, p2: 0 },
      ],
      round: 2,
    })
    expect(creditEntry(state, 'p0', 'p1')).toEqual({
      scores: { p0: 6, p1: 3, p2: 0 },
      roundScores: [
        { p0: 4, p1: 2, p2: 0 },
        { p0: 2, p1: 1, p2: 0 },
      ],
      turnScoreDelta: 3,
    })
  })

  it('rejects an empty, self, or unknown FFA Guesser', () => {
    const state = playState({
      playFormat: 'freeForAll',
      scores: { p0: 0, p1: 0 },
      roundScores: [{ p0: 0, p1: 0 }],
    })
    expect(creditEntry(state, 'p0', '')).toEqual({ error: 'INVALID_CREDIT' })
    expect(creditEntry(state, 'p0', 'p0')).toEqual({ error: 'INVALID_CREDIT' })
    expect(creditEntry(state, 'p0', 'nobody')).toEqual({
      error: 'INVALID_CREDIT',
    })
    expect(state.scores).toEqual({ p0: 0, p1: 0 })
  })
})
