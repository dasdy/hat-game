import type { CanvasView, GameActions } from '../../game/connection'
import type { GameView } from '../../game/gameView'
import { emptyStrokeTrafficSnapshot } from '../../drawing/strokeTraffic'

/**
 * Toybox-local mock data. The Toybox rail renders the *shipped* views/layouts (so it can never
 * drift from the real app), fed by these inert fixtures. Kept separate from
 * `screenshots/fixtures.ts` on purpose — the two dev surfaces stay independent.
 *
 * Actions are noops and text here is throwaway mock content, so nothing needs i18n (only the
 * shipped components' own chrome does, via `flow.*`).
 */

function noop(): void {
  // Toybox rail — actions are inert.
}

export const noopActions: GameActions = {
  pickTeam: noop,
  assignTeam: noop,
  renameTeam: noop,
  addTeam: noop,
  removeTeam: noop,
  updateSettings: noop,
  setPlayFormat: noop,
  resetAssignments: noop,
  shuffleAssignments: noop,
  lockRoster: noop,
  rematch: noop,
  submitEntry: noop,
  editEntry: noop,
  removeEntry: noop,
  startPlay: noop,
  startNextRound: noop,
  startTurn: noop,
  gotIt: noop,
  penalty: noop,
  confirmTurnRecap: noop,
  reviseTurnOutcome: noop,
  addPlayer: noop,
  removePlayer: noop,
  renamePlayer: noop,
  activatePlayer: noop,
  strokeStart: noop,
  strokePoints: noop,
  strokeEnd: noop,
  strokeFill: noop,
  strokeUndo: noop,
  strokeClear: noop,
  recordStrokeBaselineSample: noop,
}

export const emptyCanvas: CanvasView = {
  strokes: [],
  liveStroke: null,
  clearNonce: 0,
}

export const emptyStrokeTraffic = emptyStrokeTrafficSnapshot()

const players = [
  { id: 'p1', nickname: 'Mara', teamId: 't1', isHost: true, connected: true },
  { id: 'p2', nickname: 'Theo', teamId: 't1', isHost: false, connected: true },
  { id: 'p3', nickname: 'Iris', teamId: 't2', isHost: false, connected: true },
  { id: 'p4', nickname: 'Jonas', teamId: 't2', isHost: false, connected: true },
]

const teams = [
  { id: 't1', name: 'Team Blue' },
  { id: 't2', name: 'Team Red' },
]

// A short countdown so the shipped TimerDial renders mid-turn (≈42s of a 60s turn).
const TURN_DEADLINE = () => Date.now() + 42_000

function baseView(overrides: Partial<GameView>): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'play',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
    teams: [...teams],
    players: [...players],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 3,
    round: 1,
    scores: { t1: 7, t2: 5 },
    turn: null,
    turnPenaltyCount: 0,
    turnScore: 0,
    turnGuessed: [],
    roundScores: [{ t1: 7, t2: 5 }],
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
    clockOffsetMs: 0,
    ...overrides,
  }
}

/** Configuration: the Host's view of two Teams and one Player still on the Bench. */
export const lobbyView: GameView = baseView({
  stage: 'configuration',
  hatSize: 0,
  round: 0,
  scores: {},
  roundScores: [],
  players: [
    ...players,
    { id: 'p5', nickname: 'Nadia', teamId: '', isHost: false, connected: true },
  ],
})

const guessedThisTurn = ['Sherlock Holmes', 'The Matrix', 'Tardigrade']

/** Submission stage: three Entries in, two still owed on the roster. */
export const submissionView: GameView = baseView({
  stage: 'submission',
  hatSize: 0,
  round: 0,
  scores: {},
  roundScores: [],
  myEntries: [
    { id: 'e1', text: 'Marie Curie' },
    { id: 'e2', text: 'Tardigrade' },
    { id: 'e3', text: 'Schrödinger' },
  ],
  submissionProgress: {
    doneCount: 2,
    totalPlayers: 4,
    players: [
      { playerId: 'p1', count: 3, done: false },
      { playerId: 'p2', count: 5, done: true },
      { playerId: 'p3', count: 5, done: true },
      { playerId: 'p4', count: 2, done: false },
    ],
  },
})

/** Describer, mid-turn, Round 1 Alias — the in-hand Entry, HUD, and Got-it/Discard row. */
export const describerView: GameView = baseView({
  youId: 'p1',
  turnPenaltyCount: 1,
  turnScore: 2,
  turnGuessed: guessedThisTurn,
  turn: {
    phase: 'inProgress',
    teamId: 't1',
    describerId: 'p1',
    deadline: TURN_DEADLINE(),
    entry: { id: 'e1', text: 'Marie Curie' },
  },
})

/** A guesser on the active team, mid-turn — the countdown, headlines, HUD, and running score. */
export const guesserView: GameView = baseView({
  youId: 'p2',
  turnScore: 2,
  turnGuessed: guessedThisTurn,
  turn: {
    phase: 'inProgress',
    teamId: 't1',
    describerId: 'p1',
    deadline: TURN_DEADLINE(),
  },
})

/**
 * Team switch on a shared device: the next Describer (Mara) is seated here but not active, so
 * PlayView routes to the Turn changeover with the pass-the-device prompt.
 */
export const handoffView: GameView = baseView({
  youId: 'p2',
  seatedPlayerIds: ['p1', 'p2', 'p3', 'p4'],
  turn: {
    phase: 'awaitingStart',
    teamId: 't1',
    describerId: 'p1',
  },
})

/** Round 2 Drawing turn (Describer at the canvas). */
export const drawingView: GameView = baseView({
  youId: 'p1',
  round: 2,
  round2Mode: 'drawing',
  turnScore: 1,
  turnGuessed: guessedThisTurn,
  turn: {
    phase: 'inProgress',
    teamId: 't1',
    describerId: 'p1',
    deadline: TURN_DEADLINE(),
    entry: { id: 'e1', text: 'Marie Curie' },
  },
})

/** Turn recap for the Describer — the editable Got / Penalty / No-points rows (Hard mode). */
export const recapView: GameView = baseView({
  youId: 'p1',
  penaltyMode: 'hard',
  turn: {
    phase: 'recap',
    teamId: 't1',
    describerId: 'p1',
  },
  turnRecap: {
    reason: 'timeout',
    turnScore: 2,
    wordsReturning: 2,
    log: [
      { entryId: 'e1', text: 'Marie Curie', outcome: 'got' },
      { entryId: 'e2', text: 'The Matrix', outcome: 'got' },
      { entryId: 'e3', text: 'Sherlock Holmes', outcome: 'penalty' },
      { entryId: 'e4', text: 'Mount Everest', outcome: 'missed' },
    ],
  },
})

/** Between-Rounds scoreboard intermission after Round 1. */
export const intermissionView: GameView = baseView({
  youId: 'p1',
  intermissionDeadline: Date.now() + 8_000,
  scores: { t1: 7, t2: 5 },
  roundScores: [{ t1: 7, t2: 5 }],
})

/** Finished game with a per-Round breakdown, a winner, and the fun-stats surface (issues 79, 80). */
export const finishedView: GameView = baseView({
  youId: 'p1',
  stage: 'finished',
  round: 3,
  hatSize: 0,
  entriesPerPlayer: 0,
  scores: { t1: 34, t2: 28 },
  scoreboard: {
    cumulative: { t1: 34, t2: 28 },
    perRound: [
      { t1: 12, t2: 9 },
      { t1: 11, t2: 10 },
      { t1: 11, t2: 9 },
    ],
    winners: ['t1'],
  },
  stats: {
    callouts: [
      {
        code: 'bestDescriber',
        subjects: [{ kind: 'player', playerId: 'p1' }],
        value: 11,
        valueFormat: 'count',
      },
      {
        code: 'quickestDescriber',
        subjects: [{ kind: 'player', playerId: 'p2' }],
        value: 3200,
        valueFormat: 'durationMs',
      },
      {
        code: 'sharpestGuesser',
        subjects: [{ kind: 'player', playerId: 'p3' }],
        value: 6,
        valueFormat: 'count',
      },
      {
        code: 'hardestWorker',
        subjects: [{ kind: 'player', playerId: 'p1' }],
        value: 4,
        valueFormat: 'count',
      },
      {
        code: 'wordMachine',
        subjects: [{ kind: 'player', playerId: 'p4' }],
        value: 9,
        valueFormat: 'count',
      },
      {
        code: 'lightningGuesser',
        subjects: [{ kind: 'player', playerId: 'p2' }],
        value: 1800,
        valueFormat: 'durationMs',
      },
      {
        code: 'butterfingers',
        subjects: [{ kind: 'player', playerId: 'p3' }],
        value: 5,
        valueFormat: 'count',
      },
      {
        code: 'clutch',
        subjects: [{ kind: 'player', playerId: 'p2' }],
        value: 700,
        valueFormat: 'durationMs',
      },
      {
        code: 'picasso',
        subjects: [{ kind: 'player', playerId: 'p4' }],
        value: 342,
        valueFormat: 'count',
      },
      {
        code: 'fastestGuess',
        subjects: [{ kind: 'entry', text: 'The Matrix' }],
        value: 900,
        valueFormat: 'durationMs',
      },
      {
        code: 'slowestGuess',
        subjects: [{ kind: 'entry', text: 'Tardigrade' }],
        value: 24000,
        valueFormat: 'durationMs',
      },
      {
        code: 'hardestWord',
        subjects: [{ kind: 'entry', text: 'Schrödinger' }],
        value: 18000,
        valueFormat: 'durationMs',
      },
      {
        code: 'toughCookie',
        subjects: [{ kind: 'entry', text: 'Tardigrade' }],
        value: 5,
        valueFormat: 'count',
      },
      {
        code: 'masterpiece',
        subjects: [{ kind: 'entry', text: 'Schrödinger' }],
        value: 342,
        valueFormat: 'count',
      },
    ],
  },
})
