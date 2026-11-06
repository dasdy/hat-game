import { DEFAULT_TURN_DURATIONS_SEC } from '../../game/turnDurations'
import { describe, expect, it } from 'vitest'
import { emptyPlayFields } from './lifecycle'
import { endTurn, readyNextDescriber } from './rotation'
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
      { id: 'p3', nickname: 'Marie', teamId: TEAM_B, isHost: false },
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
    memberOrder: {
      [TEAM_A]: ['p1', 'p0'],
      [TEAM_B]: ['p3', 'p2'],
    },
    teamTurns: {},
    activeTeamIdx: 0,
    roundScores: [{ [TEAM_A]: 0, [TEAM_B]: 0 }],
    describerId: '',
    turnActive: true,
    currentEntry: { id: 'e0', text: 'космодром' },
    deadline: 60_000,
    ...overrides,
  }
}

describe('readyNextDescriber', () => {
  it('selects the next Team Describer from memberOrder', () => {
    const first = readyNextDescriber(playState({ teamTurns: {} }))
    expect(first.describerId).toBe('p1')
    expect(first.turnActive).toBe(false)
    expect(first.currentEntry).toBeNull()
    expect(first.deadline).toBeNull()

    const second = readyNextDescriber(playState({ teamTurns: { [TEAM_A]: 1 } }))
    expect(second.describerId).toBe('p0')

    const wrap = readyNextDescriber(playState({ teamTurns: { [TEAM_A]: 2 } }))
    expect(wrap.describerId).toBe('p1')
  })

  it('falls back to roster order when memberOrder is empty', () => {
    const state = playState({ memberOrder: {} })
    expect(readyNextDescriber(state).describerId).toBe('p0')
    expect(
      readyNextDescriber({ ...state, teamTurns: { [TEAM_A]: 1 } }).describerId,
    ).toBe('p1')
  })

  it('leaves the Describer empty when the active Team has no members', () => {
    const state = playState({
      players: [
        { id: 'p2', nickname: 'Katherine', teamId: TEAM_B, isHost: false },
      ],
      memberOrder: {},
    })
    expect(readyNextDescriber(state).describerId).toBe('')
  })

  it('treats the active unit as the Describer in Free-for-all', () => {
    const state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1', 'p2'],
      activeTeamIdx: 1,
      memberOrder: {},
    })
    expect(readyNextDescriber(state).describerId).toBe('p1')
  })

  it('leaves the Describer empty when the FFA unit is not seated', () => {
    const state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['ghost'],
      memberOrder: {},
    })
    expect(readyNextDescriber(state).describerId).toBe('')
  })
})

describe('endTurn', () => {
  it('advances the unit, counts the Turn, and readies the next Describer', () => {
    const next = endTurn(playState())
    expect(next.activeTeamIdx).toBe(1)
    expect(next.teamTurns).toEqual({ [TEAM_A]: 1 })
    expect(next.describerId).toBe('p3')
    expect(next.turnActive).toBe(false)
    expect(next.currentEntry).toBeNull()
    expect(next.deadline).toBeNull()
  })

  it('wraps the rotation and uses the counted Turns for the returning Team', () => {
    const afterB = endTurn(playState())
    const backToA = endTurn(afterB)
    expect(backToA.activeTeamIdx).toBe(0)
    expect(backToA.teamTurns).toEqual({ [TEAM_A]: 1, [TEAM_B]: 1 })
    expect(backToA.describerId).toBe('p0')
  })

  it('advances Free-for-all from Player to Player', () => {
    const state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1', 'p2'],
      memberOrder: {},
      activeTeamIdx: 0,
    })
    const next = endTurn(state)
    expect(next.activeTeamIdx).toBe(1)
    expect(next.describerId).toBe('p1')
    const last = endTurn(next)
    expect(last.activeTeamIdx).toBe(2)
    expect(last.describerId).toBe('p2')
    const wrap = endTurn(last)
    expect(wrap.activeTeamIdx).toBe(0)
    expect(wrap.describerId).toBe('p0')
  })

  it('stays at index 0 when the rotation is empty', () => {
    const next = endTurn(playState({ teamOrder: [], memberOrder: {} }))
    expect(next.activeTeamIdx).toBe(0)
    expect(next.describerId).toBe('')
  })
})
