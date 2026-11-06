import { DEFAULT_TURN_DURATIONS_SEC } from '../../game/turnDurations'
import { describe, expect, it } from 'vitest'
import { emptyPlayFields } from './lifecycle'
import {
  applyRevisions,
  rebuildPenaltyHoldFromLog,
  recomputeScoresFromLog,
} from './recap'
import {
  DEFAULT_ENTRIES,
  DEFAULT_INTERMISSION_SEC,
  type LocalEngineState,
  type TurnLogEntry,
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
    penaltyMode: 'hard',
    submissions: {},
    hat: [],
    round: 1,
    scores: { [TEAM_A]: 1, [TEAM_B]: 0 },
    ...emptyPlayFields(),
    teamOrder: [TEAM_A, TEAM_B],
    roundScores: [{ [TEAM_A]: 1, [TEAM_B]: 0 }],
    describerId: 'p0',
    scoresAtTurnStart: { [TEAM_A]: 0, [TEAM_B]: 0 },
    roundScoresAtTurnStart: { [TEAM_A]: 0, [TEAM_B]: 0 },
    ...overrides,
  }
}

function row(
  entryId: string,
  text: string,
  outcome: TurnLogEntry['outcome'],
  extra: Partial<TurnLogEntry> = {},
): TurnLogEntry {
  return { entryId, text, outcome, inHandMs: 0, ...extra }
}

describe('recomputeScoresFromLog', () => {
  it('awards Teams Got it from the Turn-start baseline', () => {
    const state = playState({
      turnLog: [row('e0', 'космодром', 'got')],
      scores: { [TEAM_A]: 99, [TEAM_B]: 99 },
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { [TEAM_A]: 1, [TEAM_B]: 0 },
      roundScores: [{ [TEAM_A]: 1, [TEAM_B]: 0 }],
    })
  })

  it('deducts a Teams Penalty from the baseline', () => {
    const state = playState({
      turnLog: [row('e0', 'космодром', 'penalty')],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { [TEAM_A]: -1, [TEAM_B]: 0 },
      roundScores: [{ [TEAM_A]: -1, [TEAM_B]: 0 }],
    })
  })

  it('starts a Penalty debit from 0 when the unit is missing from the baseline', () => {
    const state = playState({
      scoresAtTurnStart: {},
      roundScoresAtTurnStart: {},
      roundScores: [{}],
      turnLog: [row('e0', 'космодром', 'penalty')],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { [TEAM_A]: -1 },
      roundScores: [{ [TEAM_A]: -1 }],
    })
  })

  it('ignores missed and neutral rows', () => {
    const state = playState({
      turnLog: [
        row('e0', 'космодром', 'missed'),
        row('e1', 'бутерброд', 'neutral'),
      ],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { [TEAM_A]: 0, [TEAM_B]: 0 },
      roundScores: [{ [TEAM_A]: 0, [TEAM_B]: 0 }],
    })
  })

  it('credits the FFA Describer +2 and the Guesser +1', () => {
    const state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1', 'p2'],
      scores: { p0: 9, p1: 9, p2: 9 },
      scoresAtTurnStart: { p0: 0, p1: 0, p2: 0 },
      roundScores: [{ p0: 9, p1: 9, p2: 9 }],
      roundScoresAtTurnStart: { p0: 0, p1: 0, p2: 0 },
      turnLog: [row('e0', 'космодром', 'got', { guesserId: 'p1' })],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { p0: 2, p1: 1, p2: 0 },
      roundScores: [{ p0: 2, p1: 1, p2: 0 }],
    })
  })

  it('starts FFA credit from 0 when Players are missing from the baseline', () => {
    const state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1'],
      scoresAtTurnStart: {},
      roundScores: [{}],
      roundScoresAtTurnStart: {},
      turnLog: [row('e0', 'космодром', 'got', { guesserId: 'p1' })],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { p0: 2, p1: 1 },
      roundScores: [{ p0: 2, p1: 1 }],
    })
  })

  it('skips FFA Guesser credit when the Guesser is the Describer or unknown', () => {
    const self = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1'],
      scoresAtTurnStart: { p0: 0, p1: 0 },
      roundScores: [{ p0: 0, p1: 0 }],
      roundScoresAtTurnStart: { p0: 0, p1: 0 },
      turnLog: [row('e0', 'космодром', 'got', { guesserId: 'p0' })],
    })
    expect(recomputeScoresFromLog(self)).toEqual({
      scores: { p0: 2, p1: 0 },
      roundScores: [{ p0: 2, p1: 0 }],
    })

    const unknown = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1'],
      scoresAtTurnStart: { p0: 0, p1: 0 },
      roundScores: [{ p0: 0, p1: 0 }],
      roundScoresAtTurnStart: { p0: 0, p1: 0 },
      turnLog: [row('e0', 'космодром', 'got', { guesserId: 'nobody' })],
    })
    expect(recomputeScoresFromLog(unknown)).toEqual({
      scores: { p0: 2, p1: 0 },
      roundScores: [{ p0: 2, p1: 0 }],
    })
  })

  it('debits the FFA Describer for a Penalty', () => {
    const state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1'],
      scoresAtTurnStart: { p0: 0, p1: 0 },
      roundScores: [{ p0: 0, p1: 0 }],
      roundScoresAtTurnStart: { p0: 0, p1: 0 },
      turnLog: [row('e0', 'космодром', 'penalty')],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { p0: -1, p1: 0 },
      roundScores: [{ p0: -1, p1: 0 }],
    })
  })

  it('leaves other Rounds untouched', () => {
    const state = playState({
      round: 2,
      scoresAtTurnStart: { [TEAM_A]: 4, [TEAM_B]: 1 },
      roundScoresAtTurnStart: { [TEAM_A]: 0, [TEAM_B]: 0 },
      roundScores: [
        { [TEAM_A]: 4, [TEAM_B]: 1 },
        { [TEAM_A]: 0, [TEAM_B]: 0 },
      ],
      turnLog: [row('e0', 'космодром', 'got')],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { [TEAM_A]: 5, [TEAM_B]: 1 },
      roundScores: [
        { [TEAM_A]: 4, [TEAM_B]: 1 },
        { [TEAM_A]: 1, [TEAM_B]: 0 },
      ],
    })
  })

  it('returns the live Scores when no Turn-start baseline exists', () => {
    const state = playState({
      scoresAtTurnStart: null,
      roundScoresAtTurnStart: null,
      scores: { [TEAM_A]: 99, [TEAM_B]: 7 },
      roundScores: [{ [TEAM_A]: 99, [TEAM_B]: 7 }],
      turnLog: [row('e0', 'космодром', 'got')],
    })
    expect(recomputeScoresFromLog(state)).toEqual({
      scores: { [TEAM_A]: 99, [TEAM_B]: 7 },
      roundScores: [{ [TEAM_A]: 99, [TEAM_B]: 7 }],
    })
  })
})

describe('rebuildPenaltyHoldFromLog', () => {
  it('keeps only Penalty rows and copies their recap text', () => {
    const sealed = [
      { id: 'e0', text: 'sealed-0' },
      { id: 'e1', text: 'sealed-1' },
      { id: 'e2', text: 'sealed-2' },
    ]
    const state = playState({
      sealedEntries: sealed,
      hat: [{ id: 'e1', text: 'hat-1' }],
      penaltyHold: [{ id: 'e0', text: 'old-hold' }],
      turnLog: [
        row('e0', 'космодром', 'penalty'),
        row('e1', 'бутерброд', 'got'),
        row('e2', 'парасолька', 'missed'),
        row('e3', 'ghost', 'penalty'),
      ],
    })
    expect(rebuildPenaltyHoldFromLog(state)).toEqual({
      penaltyHold: [
        { id: 'e0', text: 'космодром' },
        { id: 'e3', text: 'ghost' },
      ],
    })
  })

  it('finds a Penalty Entry in the Hat when it is not sealed', () => {
    const state = playState({
      sealedEntries: [],
      hat: [{ id: 'e0', text: 'hat-text' }],
      turnLog: [row('e0', 'космодром', 'penalty')],
    })
    expect(rebuildPenaltyHoldFromLog(state)).toEqual({
      penaltyHold: [{ id: 'e0', text: 'космодром' }],
    })
  })

  it('finds a Penalty Entry already in the hold', () => {
    const state = playState({
      sealedEntries: [],
      hat: [],
      penaltyHold: [{ id: 'e0', text: 'held' }],
      turnLog: [row('e0', 'космодром', 'penalty')],
    })
    expect(rebuildPenaltyHoldFromLog(state)).toEqual({
      penaltyHold: [{ id: 'e0', text: 'космодром' }],
    })
  })

  it('returns an empty hold when the log has no Penalty', () => {
    const state = playState({
      penaltyHold: [{ id: 'e0', text: 'stale' }],
      turnLog: [row('e0', 'космодром', 'got')],
    })
    expect(rebuildPenaltyHoldFromLog(state)).toEqual({ penaltyHold: [] })
  })
})

describe('applyRevisions', () => {
  it('writes Got it, Penalty, and neutral onto the matching rows', () => {
    const state = playState({
      turnLog: [
        row('e0', 'космодром', 'got'),
        row('e1', 'бутерброд', 'penalty'),
        row('e2', 'парасолька', 'missed'),
      ],
    })
    expect(
      applyRevisions(state, [
        { entryId: 'e0', outcome: 'neutral' },
        { entryId: 'e1', outcome: 'got' },
        { entryId: 'e2', outcome: 'penalty' },
      ]),
    ).toEqual({
      ok: true,
      turnLog: [
        row('e0', 'космодром', 'neutral'),
        row('e1', 'бутерброд', 'got'),
        row('e2', 'парасолька', 'penalty'),
      ],
    })
    expect(state.turnLog[0].outcome).toBe('got')
  })

  it('clears a stale Guesser on a non-Got outcome', () => {
    const state = playState({
      playFormat: 'freeForAll',
      turnLog: [row('e0', 'космодром', 'got', { guesserId: 'p1' })],
    })
    expect(
      applyRevisions(state, [{ entryId: 'e0', outcome: 'neutral' }]),
    ).toEqual({
      ok: true,
      turnLog: [row('e0', 'космодром', 'neutral')],
    })
  })

  it('sets the FFA Guesser on a Got it revision', () => {
    const state = playState({
      playFormat: 'freeForAll',
      turnLog: [row('e0', 'космодром', 'missed')],
    })
    expect(
      applyRevisions(state, [
        { entryId: 'e0', outcome: 'got', guesserId: 'p1' },
      ]),
    ).toEqual({
      ok: true,
      turnLog: [row('e0', 'космодром', 'got', { guesserId: 'p1' })],
    })
  })

  it('rejects missed, Easy Penalty, and unknown Entries', () => {
    const hard = playState({
      turnLog: [row('e0', 'космодром', 'got')],
    })
    expect(
      applyRevisions(hard, [{ entryId: 'e0', outcome: 'missed' }]),
    ).toEqual({ ok: false, code: 'INVALID_OUTCOME' })
    expect(
      applyRevisions(hard, [{ entryId: 'no-such', outcome: 'penalty' }]),
    ).toEqual({ ok: false, code: 'ENTRY_NOT_FOUND' })

    const easy = playState({
      penaltyMode: 'easy',
      turnLog: [row('e0', 'космодром', 'got')],
    })
    expect(
      applyRevisions(easy, [{ entryId: 'e0', outcome: 'penalty' }]),
    ).toEqual({ ok: false, code: 'INVALID_OUTCOME' })
  })

  it('rejects an empty, self, or unknown FFA Guesser', () => {
    const state = playState({
      playFormat: 'freeForAll',
      turnLog: [row('e0', 'космодром', 'missed')],
    })
    expect(applyRevisions(state, [{ entryId: 'e0', outcome: 'got' }])).toEqual({
      ok: false,
      code: 'INVALID_CREDIT',
    })
    expect(
      applyRevisions(state, [
        { entryId: 'e0', outcome: 'got', guesserId: 'p0' },
      ]),
    ).toEqual({ ok: false, code: 'INVALID_CREDIT' })
    expect(
      applyRevisions(state, [
        { entryId: 'e0', outcome: 'got', guesserId: 'nobody' },
      ]),
    ).toEqual({ ok: false, code: 'INVALID_CREDIT' })
    expect(state.turnLog[0].outcome).toBe('missed')
  })

  it('leaves the log unchanged when a later revision in the batch fails', () => {
    const state = playState({
      turnLog: [row('e0', 'космодром', 'got'), row('e1', 'бутерброд', 'got')],
    })
    expect(
      applyRevisions(state, [
        { entryId: 'e0', outcome: 'penalty' },
        { entryId: 'e1', outcome: 'missed' },
      ]),
    ).toEqual({ ok: false, code: 'INVALID_OUTCOME' })
    expect(state.turnLog.map((entry) => entry.outcome)).toEqual(['got', 'got'])
  })
})
