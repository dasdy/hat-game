import { DEFAULT_TURN_DURATIONS_SEC } from '../../game/turnDurations'
import { describe, expect, it } from 'vitest'
import { emptyPlayFields } from './lifecycle'
import { buildGameStats, foldTurnTelemetry } from './telemetry'
import {
  DEFAULT_ENTRIES,
  DEFAULT_INTERMISSION_SEC,
  type LocalEngineState,
  type TurnLogEntry,
} from './types'
import type { StatCallout } from '../../game/protocol'

const WORD_KOSMODROM = 'космодром'
const WORD_BUTERBROD = 'бутерброд'
const WORD_PARASOLKA = 'парасолька'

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
      { id: 'team-a', name: 'Team 1' },
      { id: 'team-b', name: 'Team 2' },
    ],
    players: [
      { id: 'p0', nickname: 'Ada', teamId: 'team-a', isHost: true },
      { id: 'p1', nickname: 'Grace', teamId: 'team-a', isHost: false },
      { id: 'p2', nickname: 'Katherine', teamId: 'team-b', isHost: false },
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
    scores: { 'team-a': 0, 'team-b': 0 },
    ...emptyPlayFields(),
    teamOrder: ['team-a', 'team-b'],
    sealedEntries: [
      { id: 'e0', text: WORD_KOSMODROM },
      { id: 'e1', text: WORD_BUTERBROD },
      { id: 'e2', text: WORD_PARASOLKA },
    ],
    roundScores: [{ 'team-a': 0, 'team-b': 0 }],
    describerId: 'p0',
    ...overrides,
  }
}

function got(
  entryId: string,
  text: string,
  inHandMs: number,
  extra: Partial<TurnLogEntry> = {},
): TurnLogEntry {
  return { entryId, text, outcome: 'got', inHandMs, ...extra }
}

function missed(entryId: string, text: string): TurnLogEntry {
  return { entryId, text, outcome: 'missed', inHandMs: 0 }
}

function foldTurn(
  state: LocalEngineState,
  describerId: string,
  turnLog: TurnLogEntry[],
): LocalEngineState {
  const next = { ...state, describerId, turnLog }
  return { ...next, telemetry: foldTurnTelemetry(next) }
}

function byCode(
  callouts: StatCallout[] | undefined,
): Record<string, StatCallout> {
  return Object.fromEntries(
    (callouts ?? []).map((callout) => [callout.code, callout]),
  )
}

describe('foldTurnTelemetry and buildGameStats', () => {
  it('picks co-winner Describers and Entry extremes from folded logs', () => {
    let state = playState()
    state = foldTurn(state, 'p0', [
      got('e0', WORD_KOSMODROM, 500),
      got('e2', WORD_PARASOLKA, 1500),
    ])
    state = foldTurn(state, 'p1', [
      got('e1', WORD_BUTERBROD, 18000),
      got('e1', WORD_BUTERBROD, 22000),
    ])
    state = foldTurn(state, 'p2', [got('e2', WORD_PARASOLKA, 3000)])
    state = foldTurn(state, 'p2', [missed('e0', WORD_KOSMODROM)])
    state = foldTurn(state, 'p2', [missed('e1', WORD_BUTERBROD)])

    const callouts = byCode(buildGameStats(state)?.callouts)
    expect(callouts.bestDescriber).toEqual({
      code: 'bestDescriber',
      subjects: [
        { kind: 'player', playerId: 'p0' },
        { kind: 'player', playerId: 'p1' },
      ],
      value: 2,
      valueFormat: 'count',
    })
    expect(callouts.quickestDescriber).toEqual({
      code: 'quickestDescriber',
      subjects: [{ kind: 'player', playerId: 'p0' }],
      value: 1000,
      valueFormat: 'durationMs',
    })
    expect(callouts.sharpestGuesser).toBeUndefined()
    expect(callouts.lightningGuesser).toBeUndefined()
    expect(callouts.hardestWorker).toEqual({
      code: 'hardestWorker',
      subjects: [{ kind: 'player', playerId: 'p2' }],
      value: 3,
      valueFormat: 'count',
    })
    expect(callouts.fastestGuess).toEqual({
      code: 'fastestGuess',
      subjects: [{ kind: 'entry', text: WORD_KOSMODROM }],
      value: 500,
      valueFormat: 'durationMs',
    })
    expect(callouts.slowestGuess).toEqual({
      code: 'slowestGuess',
      subjects: [{ kind: 'entry', text: WORD_BUTERBROD }],
      value: 22000,
      valueFormat: 'durationMs',
    })
    expect(callouts.hardestWord).toEqual({
      code: 'hardestWord',
      subjects: [{ kind: 'entry', text: WORD_BUTERBROD }],
      value: 20000,
      valueFormat: 'durationMs',
    })
  })

  it('awards Word Machine co-winners and Butterfingers', () => {
    let state = playState()
    state = foldTurn(state, 'p0', [
      got('e0', WORD_KOSMODROM, 800),
      got('e1', WORD_BUTERBROD, 200),
    ])
    state = foldTurn(state, 'p1', [
      got('e2', WORD_PARASOLKA, 3000),
      got('e0', WORD_KOSMODROM, 3000),
    ])
    state = foldTurn(state, 'p2', [
      got('e1', WORD_BUTERBROD, 5000),
      ...['e0', 'e1', 'e2', 'e0'].map((entryId): TurnLogEntry => ({
        entryId,
        text: WORD_PARASOLKA,
        outcome: 'penalty',
        inHandMs: 0,
      })),
    ])

    const callouts = byCode(buildGameStats(state)?.callouts)
    expect(callouts.wordMachine).toEqual({
      code: 'wordMachine',
      subjects: [
        { kind: 'player', playerId: 'p0' },
        { kind: 'player', playerId: 'p1' },
      ],
      value: 2,
      valueFormat: 'count',
    })
    expect(callouts.butterfingers).toEqual({
      code: 'butterfingers',
      subjects: [{ kind: 'player', playerId: 'p2' }],
      value: 4,
      valueFormat: 'count',
    })
  })

  it('awards Clutch co-winners and Tough Cookie', () => {
    let state = playState()
    state = foldTurn(state, 'p0', [
      got('e0', WORD_KOSMODROM, 500, { remainingMs: 500 }),
      got('e1', WORD_BUTERBROD, 1000, { remainingMs: 1000 }),
      got('e2', WORD_PARASOLKA, 2000, { remainingMs: 3000 }),
    ])
    state = foldTurn(state, 'p1', [
      got('e0', WORD_KOSMODROM, 600, { remainingMs: 500 }),
      got('e1', WORD_BUTERBROD, 700, { remainingMs: 4000 }),
    ])
    state = foldTurn(state, 'p2', [missed('e2', WORD_PARASOLKA)])
    state = foldTurn(state, 'p0', [
      missed('e1', WORD_BUTERBROD),
      missed('e1', WORD_BUTERBROD),
    ])
    state = foldTurn(state, 'p1', [missed('e1', WORD_BUTERBROD)])

    const callouts = byCode(buildGameStats(state)?.callouts)
    expect(callouts.clutch).toEqual({
      code: 'clutch',
      subjects: [
        { kind: 'player', playerId: 'p0' },
        { kind: 'player', playerId: 'p1' },
      ],
      value: 500,
      valueFormat: 'durationMs',
    })
    expect(callouts.toughCookie).toEqual({
      code: 'toughCookie',
      subjects: [{ kind: 'entry', text: WORD_BUTERBROD }],
      value: 5,
      valueFormat: 'count',
    })
    expect(callouts.picasso).toBeUndefined()
    expect(callouts.masterpiece).toBeUndefined()
  })

  it('keeps the faster of two guesses on the same Entry', () => {
    let state = playState()
    state = foldTurn(state, 'p0', [
      got('e0', WORD_KOSMODROM, 800),
      got('e0', WORD_KOSMODROM, 300),
    ])
    const callouts = byCode(buildGameStats(state)?.callouts)
    expect(callouts.fastestGuess).toEqual({
      code: 'fastestGuess',
      subjects: [{ kind: 'entry', text: WORD_KOSMODROM }],
      value: 300,
      valueFormat: 'durationMs',
    })
    expect(callouts.slowestGuess).toEqual({
      code: 'slowestGuess',
      subjects: [{ kind: 'entry', text: WORD_KOSMODROM }],
      value: 800,
      valueFormat: 'durationMs',
    })
  })

  it('attributes Sharpest and Lightning Guesser in Free-for-all', () => {
    let state = playState({
      playFormat: 'freeForAll',
      teamOrder: ['p0', 'p1', 'p2'],
    })
    state = foldTurn(state, 'p0', [
      got('e0', WORD_KOSMODROM, 400, { guesserId: 'p1' }),
    ])
    state = foldTurn(state, 'p1', [
      got('e1', WORD_BUTERBROD, 1000, { guesserId: 'p2' }),
    ])
    state = foldTurn(state, 'p2', [
      got('e2', WORD_PARASOLKA, 200, { guesserId: 'p1' }),
    ])

    const callouts = byCode(buildGameStats(state)?.callouts)
    expect(callouts.sharpestGuesser).toEqual({
      code: 'sharpestGuesser',
      subjects: [{ kind: 'player', playerId: 'p1' }],
      value: 2,
      valueFormat: 'count',
    })
    expect(callouts.lightningGuesser).toEqual({
      code: 'lightningGuesser',
      subjects: [{ kind: 'player', playerId: 'p1' }],
      value: 300,
      valueFormat: 'durationMs',
    })
  })

  it('folds a Hard Penalty into Butterfingers', () => {
    let state = playState({ penaltyMode: 'hard' })
    state = foldTurn(state, 'p0', [
      {
        entryId: 'e0',
        text: WORD_KOSMODROM,
        outcome: 'penalty',
        inHandMs: 900,
      },
    ])
    const callouts = byCode(buildGameStats(state)?.callouts)
    expect(callouts.butterfingers).toEqual({
      code: 'butterfingers',
      subjects: [{ kind: 'player', playerId: 'p0' }],
      value: 1,
      valueFormat: 'count',
    })
  })

  it('returns null when nothing was folded', () => {
    expect(buildGameStats(playState())).toBeNull()
  })
})
