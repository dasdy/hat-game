import { vi } from 'vitest'
import type { GameView } from './gameView'
import type { GameActions } from './gameActions'

/** Fresh vi.fn() stubs for every GameActions command — one object per test case. */
export function mockGameActions(): GameActions {
  return {
    pickTeam: vi.fn(),
    assignTeam: vi.fn(),
    renameTeam: vi.fn(),
    addTeam: vi.fn(),
    removeTeam: vi.fn(),
    updateSettings: vi.fn(),
    setPlayFormat: vi.fn(),
    resetAssignments: vi.fn(),
    shuffleAssignments: vi.fn(),
    lockRoster: vi.fn(),
    rematch: vi.fn(),
    submitEntry: vi.fn(),
    editEntry: vi.fn(),
    removeEntry: vi.fn(),
    startPlay: vi.fn(),
    startNextRound: vi.fn(),
    startTurn: vi.fn(),
    gotIt: vi.fn(),
    penalty: vi.fn(),
    confirmTurnRecap: vi.fn(),
    reviseTurnOutcome: vi.fn(),
    addPlayer: vi.fn(),
    removePlayer: vi.fn(),
    renamePlayer: vi.fn(),
    activatePlayer: vi.fn(),
    strokeStart: vi.fn(),
    strokePoints: vi.fn(),
    strokeEnd: vi.fn(),
    strokeFill: vi.fn(),
    strokeUndo: vi.fn(),
    strokeClear: vi.fn(),
    recordStrokeBaselineSample: vi.fn(),
  }
}

const defaultPlayers = [
  {
    id: 'p1',
    nickname: 'Mara',
    teamId: 't1',
    isHost: true,
    connected: true,
  },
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
  {
    id: 'p4',
    nickname: 'Jonas',
    teamId: 't2',
    isHost: false,
    connected: true,
  },
] as const

const defaultTeams = [
  { id: 't1', name: 'Team 1' },
  { id: 't2', name: 'Team 2' },
] as const

/** Base GameView builder; spread overrides for stage-specific tests. */
export function gameView(overrides: Partial<GameView> = {}): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'configuration',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
    teams: [...defaultTeams],
    players: [...defaultPlayers],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    turnPenaltyCount: 0,
    turnGuessed: [],
    roundScores: [],
    intermissionDeadline: null,
    turnDurationsSec: [60, 60, 60],
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    penaltyMode: 'easy',
    turnRecap: null,
    recapDeadline: null,
    ...overrides,
  }
}

/** Lobby with four seated players — two per team, ready to lock & start. */
export function lobbyReadyView(overrides: Partial<GameView> = {}): GameView {
  return gameView(overrides)
}

/** Mid-play Teams game: p1 describes for Team 1, p2 guesses, p3 watches. */
export function playInProgressView(
  overrides: Partial<GameView> = {},
): GameView {
  return gameView({
    stage: 'play',
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: defaultPlayers.map((player) =>
      player.id === 'p1' || player.id === 'p2'
        ? { ...player, teamId: 't1' }
        : { ...player, teamId: 't2' },
    ),
    entriesPerPlayer: 0,
    hatSize: 3,
    round: 1,
    scores: { t1: 0, t2: 0 },
    turn: {
      phase: 'inProgress',
      teamId: 't1',
      describerId: 'p1',
      deadline: Date.now() + 60_000,
      entry: { id: 'e1', text: 'Marie Curie' },
    },
    roundScores: [{ t1: 0, t2: 0 }],
    ...overrides,
  })
}

/** Mid-play Free-for-all variant of playInProgressView. */
export function ffaInProgressView(overrides: Partial<GameView> = {}): GameView {
  return playInProgressView({
    playFormat: 'freeForAll',
    players: defaultPlayers.slice(0, 3).map((player) => ({
      ...player,
      teamId: '',
    })),
    scores: { p1: 0, p2: 0, p3: 0 },
    roundScores: [{ p1: 0, p2: 0, p3: 0 }],
    turn: {
      phase: 'inProgress',
      teamId: 'p1',
      describerId: 'p1',
      deadline: Date.now() + 60_000,
      entry: { id: 'e1', text: 'Marie Curie' },
    },
    ...overrides,
  })
}

/** Submission stage with a single host player. */
export function submissionStageView(
  overrides: Partial<GameView> = {},
): GameView {
  return gameView({
    stage: 'submission',
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: [defaultPlayers[0]],
    ...overrides,
  })
}

/** Turn recap after an in-progress round. */
export function turnRecapView(overrides: Partial<GameView> = {}): GameView {
  return gameView({
    stage: 'play',
    seatedPlayerIds: ['p1'],
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: defaultPlayers
      .slice(0, 2)
      .map((player) =>
        player.id === 'p1'
          ? { ...player, teamId: 't1' }
          : { ...player, teamId: 't2' },
      ),
    entriesPerPlayer: 0,
    hatSize: 1,
    round: 1,
    scores: { t1: 3, t2: 1 },
    turn: {
      phase: 'recap',
      teamId: 't1',
      describerId: 'p1',
      recapDeadline: Date.now() + 60_000,
    },
    roundScores: [{ t1: 3, t2: 1 }],
    turnRecap: {
      turnScore: 2,
      wordsReturning: 0,
      log: [
        { entryId: 'e1', text: 'Marie Curie', outcome: 'got' },
        { entryId: 'e2', text: 'Rubber duck', outcome: 'got' },
      ],
    },
    recapDeadline: Date.now() + 60_000,
    ...overrides,
  })
}

/** Finished game with a cumulative scoreboard. */
export function finishedStageView(overrides: Partial<GameView> = {}): GameView {
  return gameView({
    stage: 'finished',
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: [],
    entriesPerPlayer: 0,
    round: 3,
    scores: { t1: 4, t2: 2 },
    scoreboard: {
      cumulative: { t1: 4, t2: 2 },
      perRound: [
        { t1: 2, t2: 0 },
        { t1: 0, t2: 2 },
        { t1: 2, t2: 0 },
      ],
      winners: ['t1'],
    },
    ...overrides,
  })
}
