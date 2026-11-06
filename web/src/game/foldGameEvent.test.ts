import { describe, expect, it } from 'vitest'
import {
  FOLDED_DELTA_EVENT_TYPES,
  foldDelta,
  foldOptimisticEdit,
  foldOptimisticRemove,
  foldOptimisticSubmit,
  foldSnapshot,
  foldWelcome,
  reconcileSubmittedEntry,
} from './foldGameEvent'
import { emptyGameView, type GameView } from './gameView'
import type { ServerEventType } from './protocol'

function baseView(overrides: Partial<GameView> = {}): GameView {
  return {
    ...emptyGameView,
    joinCode: 'HATX7',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: ['p1'],
    teams: [
      { id: 't1', name: 'Team 1' },
      { id: 't2', name: 'Team 2' },
    ],
    players: [
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: '',
        isHost: true,
        connected: true,
      },
    ],
    ...overrides,
  }
}

describe('foldSnapshot', () => {
  it('replaces baseline fields from a scoped snapshot', () => {
    const view = foldSnapshot(baseView(), {
      id: 'game-1',
      joinCode: 'HATX7',
      stage: 'submission',
      hostId: 'p1',
      teams: [{ id: 't1', name: 'Reds' }],
      players: [
        {
          id: 'p1',
          nickname: 'Mara',
          teamId: 't1',
          isHost: true,
          connected: true,
        },
      ],
      entriesPerPlayer: 5,
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 0, done: false }],
      },
    })
    expect(view.stage).toBe('submission')
    expect(view.entriesPerPlayer).toBe(5)
    expect(view.submissionProgress?.totalPlayers).toBe(1)
  })
})

describe('optimistic Submission mutations (issue 81)', () => {
  function appliedView(
    view: GameView,
    env: Parameters<typeof foldDelta>[1],
  ): GameView {
    const result = foldDelta(view, env)
    expect(result.kind).toBe('applied')
    if (result.kind !== 'applied') {
      throw new Error('expected applied fold')
    }
    return result.view
  }

  function submissionView(): GameView {
    return baseView({
      stage: 'submission',
      entriesPerPlayer: 5,
      myEntries: [{ id: 'e1', text: 'Marie Curie' }],
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 1, done: false }],
      },
    })
  }

  it('foldOptimisticSubmit appends a pending Entry and bumps the author count', () => {
    const view = foldOptimisticSubmit(
      submissionView(),
      'optimistic:tmp',
      'Duck',
    )
    expect(view.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
      { id: 'optimistic:tmp', text: 'Duck', pending: true },
    ])
    expect(view.submissionProgress?.players[0]).toMatchObject({
      count: 2,
      done: false,
    })
  })

  it('reconcile then fold keeps one Entry (no duplicate) with the server id', () => {
    const submitted = foldOptimisticSubmit(
      submissionView(),
      'optimistic:tmp',
      'Duck',
    )
    // The echo carries the server id; reconcile rewrites the temp id in place first.
    const reconciled = reconcileSubmittedEntry(submitted, 'optimistic:tmp', {
      id: 'e2',
      text: 'Duck',
    })
    const folded = appliedView(reconciled, {
      seq: 2,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 2,
        done: false,
        entry: { id: 'e2', text: 'Duck' },
      },
    })
    expect(folded.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
      { id: 'e2', text: 'Duck' },
    ])
    expect(folded.submissionProgress?.players[0]).toMatchObject({ count: 2 })
  })

  it('foldOptimisticEdit updates text in place', () => {
    const view = foldOptimisticEdit(submissionView(), 'e1', 'Marie')
    expect(view.myEntries).toEqual([{ id: 'e1', text: 'Marie' }])
  })

  it('foldOptimisticRemove drops the Entry and lowers the author count', () => {
    const view = foldOptimisticRemove(submissionView(), 'e1')
    expect(view.myEntries).toEqual([])
    expect(view.submissionProgress?.players[0]).toMatchObject({
      count: 0,
      done: false,
    })
  })

  it('reconcileSubmittedEntry is a no-op when the temp id is gone', () => {
    const view = submissionView()
    expect(
      reconcileSubmittedEntry(view, 'optimistic:missing', {
        id: 'e9',
        text: 'x',
      }),
    ).toBe(view)
  })
})

describe('foldWelcome', () => {
  it('binds the first seat as Active Player', () => {
    const view = foldWelcome(baseView({ youId: null, seatedPlayerIds: [] }), {
      playerId: 'p1',
      rejoinToken: 'tok',
    })
    expect(view.youId).toBe('p1')
    expect(view.seatedPlayerIds).toEqual(['p1'])
  })
})

describe('foldDelta', () => {
  function appliedView(
    view: GameView,
    env: Parameters<typeof foldDelta>[1],
  ): GameView {
    const result = foldDelta(view, env)
    expect(result.kind).toBe('applied')
    if (result.kind !== 'applied') {
      throw new Error('expected applied fold')
    }
    return result.view
  }

  it('folds team and stage deltas', () => {
    let view = baseView()
    view = appliedView(view, {
      seq: 1,
      type: 'playerTeamChanged',
      payload: { playerId: 'p1', teamId: 't1' },
    })
    view = appliedView(view, {
      seq: 2,
      type: 'teamRenamed',
      payload: { teamId: 't1', name: 'Blues' },
    })
    view = appliedView(view, {
      seq: 3,
      type: 'teamAdded',
      payload: { team: { id: 't3', name: 'Team 3' } },
    })
    view = appliedView(view, {
      seq: 4,
      type: 'stageChanged',
      payload: { stage: 'submission', entriesPerPlayer: 5 },
    })

    expect(view.players[0]?.teamId).toBe('t1')
    expect(view.teams.find((team) => team.id === 't1')?.name).toBe('Blues')
    expect(view.teams).toHaveLength(3)
    expect(view.stage).toBe('submission')
    expect(view.entriesPerPlayer).toBe(5)
  })

  it('folds settingsChanged during configuration', () => {
    const view = baseView({
      entriesPerPlayer: 5,
      turnDurationsSec: [60, 60, 60],
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'settingsChanged',
      payload: {
        entriesPerPlayer: 8,
        turnDurationsSec: [60, 90, 30],
        playFormat: 'teams',
        round2Mode: 'charades',
      },
    })
    expect(next.entriesPerPlayer).toBe(8)
    expect(next.turnDurationsSec).toEqual([60, 90, 30])
  })

  it('scopes entrySubmitted to the Active Player', () => {
    const view = baseView({
      stage: 'submission',
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 0, done: false }],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 1,
        done: false,
        entry: { id: 'e1', text: 'cat' },
      },
    })
    expect(next.myEntries).toEqual([{ id: 'e1', text: 'cat' }])
    expect(next.submissionProgress?.players[0]?.count).toBe(1)
  })

  it('folds entryEdited: replaces the author own entry text in place', () => {
    const view = baseView({
      stage: 'submission',
      myEntries: [
        { id: 'e1', text: 'Marie Curei' },
        { id: 'e2', text: 'Rubber duck' },
      ],
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 2, done: false }],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entryEdited',
      payload: {
        playerId: 'p1',
        count: 2,
        done: false,
        entry: { id: 'e1', text: 'Marie Curie' },
      },
    })
    expect(next.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
      { id: 'e2', text: 'Rubber duck' },
    ])
    expect(next.submissionProgress?.players[0]?.count).toBe(2)
  })

  it('folds entryEdited without secret text for other players', () => {
    const view = baseView({
      stage: 'submission',
      youId: 'p1',
      myEntries: [{ id: 'e1', text: 'mine' }],
      players: [
        ...baseView().players,
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: 't1',
          isHost: false,
          connected: true,
        },
      ],
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 2,
        players: [
          { playerId: 'p1', count: 1, done: false },
          { playerId: 'p2', count: 1, done: false },
        ],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entryEdited',
      // A non-author edit arrives without the `entry` field (scoped away by the server).
      payload: { playerId: 'p2', count: 1, done: false },
    })
    // Our own entries are untouched; only the remote progress row reflects the edit.
    expect(next.myEntries).toEqual([{ id: 'e1', text: 'mine' }])
    expect(next.submissionProgress?.players[1]).toMatchObject({
      playerId: 'p2',
      count: 1,
    })
  })

  it('folds entryRemoved: drops the entry and reopens progress', () => {
    const view = baseView({
      stage: 'submission',
      myEntries: [
        { id: 'e1', text: 'one' },
        { id: 'e2', text: 'two' },
      ],
      submissionProgress: {
        doneCount: 1,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 2, done: true }],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entryRemoved',
      payload: { playerId: 'p1', id: 'e1', count: 1, done: false },
    })
    expect(next.myEntries).toEqual([{ id: 'e2', text: 'two' }])
    expect(next.submissionProgress?.players[0]).toMatchObject({
      count: 1,
      done: false,
    })
    expect(next.submissionProgress?.doneCount).toBe(0)
  })

  it('tracks remote player progress when they were missing from submissionProgress', () => {
    const view = baseView({
      stage: 'submission',
      players: [
        ...baseView().players,
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: 't1',
          isHost: false,
          connected: true,
        },
        {
          id: 'p3',
          nickname: 'Iris',
          teamId: 't2',
          isHost: false,
          connected: true,
        },
      ],
      submissionProgress: {
        doneCount: 2,
        totalPlayers: 2,
        players: [
          { playerId: 'p1', count: 5, done: true },
          { playerId: 'p2', count: 5, done: true },
        ],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entrySubmitted',
      payload: { playerId: 'p3', count: 1, done: false },
    })
    expect(next.submissionProgress?.totalPlayers).toBe(3)
    expect(next.submissionProgress?.doneCount).toBe(2)
    expect(next.submissionProgress?.players[2]).toMatchObject({
      playerId: 'p3',
      count: 1,
      done: false,
    })
  })

  it('bootstraps roster-wide progress on stageChanged to submission', () => {
    const view = baseView({
      players: [
        ...baseView().players,
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: 't1',
          isHost: false,
          connected: true,
        },
      ],
    })
    const result = foldDelta(view, {
      seq: 1,
      type: 'stageChanged',
      payload: { stage: 'submission', entriesPerPlayer: 5 },
    })
    expect(result.kind).toBe('applied')
    if (result.kind !== 'applied') {
      throw new Error('expected applied fold')
    }
    expect(result.view.submissionProgress?.totalPlayers).toBe(2)
    expect(result.view.submissionProgress?.players).toHaveLength(2)
    expect(result.needsSubmissionResnapshot).toBe(true)
  })

  it('does not expose entry text to non-authors', () => {
    const view = baseView({
      stage: 'submission',
      youId: 'p2',
      seatedPlayerIds: ['p1', 'p2'],
      players: [
        ...baseView().players,
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: 't1',
          isHost: false,
          connected: true,
        },
      ],
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 2,
        players: [
          { playerId: 'p1', count: 0, done: false },
          { playerId: 'p2', count: 0, done: false },
        ],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 1,
        done: false,
        entry: { id: 'e1', text: 'secret' },
      },
    })
    expect(next.myEntries).toEqual([])
    expect(next.submissionProgress?.players[0]?.count).toBe(1)
  })

  it('folds turnRecap into recap phase with scoped summary', () => {
    const view = baseView({
      stage: 'play',
      turn: {
        phase: 'inProgress',
        teamId: 't1',
        describerId: 'p1',
        deadline: Date.now() + 60_000,
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'turnRecap',
      payload: {
        reason: 'timeout',
        turn: {
          phase: 'recap',
          teamId: 't1',
          describerId: 'p1',
          recapDeadline: 1_700_000_000_000,
        },
        scores: { t1: 2 },
        hatSize: 4,
        turnScore: 2,
        wordsReturning: 0,
        recapDeadline: 1_700_000_000_000,
        log: [{ entryId: 'e1', text: 'Marie Curie', outcome: 'got' }],
      },
    })
    expect(next.turn?.phase).toBe('recap')
    expect(next.turnRecap?.turnScore).toBe(2)
    expect(next.turnRecap?.log?.[0]?.text).toBe('Marie Curie')
    expect(next.recapDeadline).toBe(1_700_000_000_000)
    expect(next.turnPenaltyCount).toBe(0)
  })

  it('preserves the Easy-mode discard tally into recap (issue 69)', () => {
    const view = baseView({
      stage: 'play',
      penaltyMode: 'easy',
      turn: {
        phase: 'inProgress',
        teamId: 't1',
        describerId: 'p1',
        deadline: Date.now() + 60_000,
      },
      turnPenaltyCount: 2,
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'turnRecap',
      payload: {
        reason: 'hatEmpty',
        turn: {
          phase: 'recap',
          teamId: 't1',
          describerId: 'p1',
          recapDeadline: 1_700_000_000_000,
        },
        scores: { t1: 1 },
        hatSize: 0,
        turnScore: 1,
        wordsReturning: 0,
        recapDeadline: 1_700_000_000_000,
        log: [{ entryId: 'e1', text: 'Marie Curie', outcome: 'got' }],
      },
    })
    expect(next.turn?.phase).toBe('recap')
    // The turnRecap payload carries no discard count, so the count must survive the
    // fold for the "N discarded" recap row to render.
    expect(next.turnPenaltyCount).toBe(2)
  })

  it('tracks the running turnScore across the live Turn', () => {
    let view = baseView({
      stage: 'play',
      turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
      turnScore: 5, // stale from a previous Turn
    })
    view = appliedView(view, {
      seq: 1,
      type: 'turnStarted',
      payload: {
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: Date.now() + 60_000,
        },
        hatSize: 4,
        turnScore: 0,
      },
    })
    expect(view.turnScore).toBe(0)
    view = appliedView(view, {
      seq: 2,
      type: 'entryGuessed',
      payload: {
        turn: { phase: 'inProgress', teamId: 't1', describerId: 'p1' },
        hatSize: 3,
        scores: { t1: 1 },
        turnScore: 1,
      },
    })
    expect(view.turnScore).toBe(1)
    view = appliedView(view, {
      seq: 3,
      type: 'entryPenalized',
      payload: {
        turn: { phase: 'inProgress', teamId: 't1', describerId: 'p1' },
        hatSize: 2,
        scores: { t1: 0 },
        turnScore: 0,
      },
    })
    expect(view.turnScore).toBe(0)
    expect(view.turnPenaltyCount).toBe(1)
    view = appliedView(view, {
      seq: 4,
      type: 'turnEnded',
      payload: {
        reason: 'timeout',
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
        hatSize: 2,
        scores: { t1: 0, t2: 0 },
      },
    })
    expect(view.turnScore).toBe(0)
  })

  it('accumulates guessed Entries this Turn and clears them at boundaries', () => {
    let view = baseView({
      stage: 'play',
      turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
      turnGuessed: ['stale from last Turn'],
    })
    view = appliedView(view, {
      seq: 1,
      type: 'turnStarted',
      payload: {
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: Date.now() + 60_000,
        },
        hatSize: 4,
        turnScore: 0,
      },
    })
    // Turn start resets the guessed list.
    expect(view.turnGuessed).toEqual([])
    view = appliedView(view, {
      seq: 2,
      type: 'entryGuessed',
      payload: {
        turn: { phase: 'inProgress', teamId: 't1', describerId: 'p1' },
        hatSize: 3,
        scores: { t1: 1 },
        turnScore: 1,
        guessedText: 'Napoleon',
      },
    })
    view = appliedView(view, {
      seq: 3,
      type: 'entryGuessed',
      payload: {
        turn: { phase: 'inProgress', teamId: 't1', describerId: 'p1' },
        hatSize: 2,
        scores: { t1: 2 },
        turnScore: 2,
        guessedText: 'Pizza',
      },
    })
    expect(view.turnGuessed).toEqual(['Napoleon', 'Pizza'])
    // A discard / Penalty carries no guessedText and must never add a row (issue 73 privacy).
    view = appliedView(view, {
      seq: 4,
      type: 'entryPenalized',
      payload: {
        turn: { phase: 'inProgress', teamId: 't1', describerId: 'p1' },
        hatSize: 1,
        scores: { t1: 2 },
        turnScore: 2,
      },
    })
    expect(view.turnGuessed).toEqual(['Napoleon', 'Pizza'])
    // The list belongs to the live Turn; it clears when the Turn ends.
    view = appliedView(view, {
      seq: 5,
      type: 'turnEnded',
      payload: {
        reason: 'timeout',
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
        hatSize: 1,
        scores: { t1: 2, t2: 0 },
      },
    })
    expect(view.turnGuessed).toEqual([])
  })

  it('folds turnRecapRevised and turnRecapConfirmed', () => {
    let view = baseView({
      stage: 'play',
      turn: { phase: 'recap', teamId: 't1', describerId: 'p1' },
      turnRecap: { turnScore: 1, wordsReturning: 0 },
      recapDeadline: 1_700_000_000_000,
    })
    view = appliedView(view, {
      seq: 1,
      type: 'turnRecapRevised',
      payload: {
        turn: { phase: 'recap', teamId: 't1', describerId: 'p1' },
        scores: { t1: 0 },
        hatSize: 3,
        turnScore: 0,
        wordsReturning: 1,
        recapDeadline: 1_700_000_000_000,
        log: [{ entryId: 'e1', text: 'word', outcome: 'penalty' }],
      },
    })
    expect(view.turnRecap?.turnScore).toBe(0)
    expect(view.turnRecap?.wordsReturning).toBe(1)

    view = appliedView(view, {
      seq: 2,
      type: 'turnRecapConfirmed',
      payload: {
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
        scores: { t1: 0, t2: 0 },
        hatSize: 3,
      },
    })
    expect(view.turn?.phase).toBe('awaitingStart')
    expect(view.turnRecap).toBeNull()
    expect(view.recapDeadline).toBeNull()
  })

  it('lands on the intermission directly when a confirmed recap ends the Round', () => {
    let view = baseView({
      stage: 'play',
      turn: { phase: 'recap', teamId: 't1', describerId: 'p1' },
      turnRecap: { turnScore: 2, wordsReturning: 0 },
      recapDeadline: 1_700_000_000_000,
    })
    view = appliedView(view, {
      seq: 1,
      type: 'turnRecapConfirmed',
      payload: {
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
        scores: { t1: 2, t2: 0 },
        hatSize: 0,
        round: 1,
        roundScores: [{ t1: 2, t2: 0 }],
        intermissionDeadline: 1_700_000_060_000,
      },
    })
    // The confirm event itself carries the intermission deadline, so PlayView renders the
    // scoreboard without a one-frame flash of the next Describer's awaitingStart handoff.
    expect(view.intermissionDeadline).toBe(1_700_000_060_000)
    expect(view.turnRecap).toBeNull()
    expect(view.recapDeadline).toBeNull()
  })

  it('turnRecap after Penalty hold enters recap instead of turnEnded handoff', () => {
    const view = baseView({
      stage: 'play',
      turn: {
        phase: 'inProgress',
        teamId: 't1',
        describerId: 'p1',
        deadline: Date.now() + 60_000,
      },
      turnPenaltyCount: 1,
    })
    const ended = appliedView(view, {
      seq: 1,
      type: 'turnEnded',
      payload: {
        reason: 'hatExhausted',
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
        scores: { t1: -1, t2: 0 },
        hatSize: 1,
      },
    })
    expect(ended.turn?.phase).toBe('awaitingStart')
    expect(ended.turnRecap).toBeNull()

    const recap = appliedView(view, {
      seq: 1,
      type: 'turnRecap',
      payload: {
        reason: 'hatEmpty',
        turn: {
          phase: 'recap',
          teamId: 't1',
          describerId: 'p1',
          recapDeadline: 1_700_000_000_000,
        },
        scores: { t1: -1 },
        hatSize: 0,
        turnScore: -1,
        wordsReturning: 1,
        recapDeadline: 1_700_000_000_000,
        log: [{ entryId: 'e1', text: 'word', outcome: 'penalty' }],
      },
    })
    expect(recap.turn?.phase).toBe('recap')
    expect(recap.turnRecap?.wordsReturning).toBe(1)
    expect(recap.turnRecap?.log?.[0]?.outcome).toBe('penalty')
  })

  it('confirmed recap with returning words continues the Round instead of intermission', () => {
    let view = baseView({
      stage: 'play',
      round: 1,
      turn: { phase: 'recap', teamId: 't1', describerId: 'p1' },
      turnRecap: { turnScore: -2, wordsReturning: 2 },
      recapDeadline: 1_700_000_000_000,
    })
    view = appliedView(view, {
      seq: 1,
      type: 'turnRecapConfirmed',
      payload: {
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
        scores: { t1: -2, t2: 0 },
        hatSize: 2,
      },
    })
    expect(view.intermissionDeadline).toBeNull()
    expect(view.turn?.phase).toBe('awaitingStart')
    expect(view.hatSize).toBe(2)
    expect(view.round).toBe(1)
  })
})

describe('fold coverage drift guard', () => {
  const ALL_SERVER_EVENTS: ServerEventType[] = [
    'snapshot',
    'welcome',
    'error',
    'playerJoined',
    'playerRemoved',
    'playerDisconnected',
    'hostChanged',
    'gameEnded',
    'teamAdded',
    'teamRemoved',
    'teamRenamed',
    'playerTeamChanged',
    'settingsChanged',
    'stageChanged',
    'entrySubmitted',
    'turnStarted',
    'entryGuessed',
    'entryPenalized',
    'turnEnded',
    'turnRecap',
    'turnRecapRevised',
    'turnRecapConfirmed',
    'roundEnded',
    'roundStarted',
    'seatsReclaimed',
    'strokeStarted',
    'strokePoints',
    'strokeEnded',
    'strokeFilled',
    'strokeUndone',
    'strokeCleared',
  ]

  const DOCUMENTED_OUT_OF_BAND = new Set([
    'snapshot',
    'welcome',
    'error',
    'gameEnded',
    'seatsReclaimed',
    'strokeStarted',
    'strokePoints',
    'strokeEnded',
    'strokeFilled',
    'strokeUndone',
    'strokeCleared',
  ])

  it('every sequenced delta event type has fold coverage', () => {
    for (const eventType of ALL_SERVER_EVENTS) {
      if (DOCUMENTED_OUT_OF_BAND.has(eventType)) {
        continue
      }
      expect(FOLDED_DELTA_EVENT_TYPES).toContain(eventType)
    }
  })
})
