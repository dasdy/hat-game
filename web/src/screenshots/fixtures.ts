import type { Stroke } from '../drawing/types'
import { emptyStrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { CanvasView, GameActions } from '../game/connection'
import type { GameView } from '../game/gameView'
import type { GameStatus } from '../game/useGame'
import screenshotManifest from '../../screenshots/manifest.json'

const JOIN_CODE = 'HATX7K'
const SHARE_LINK = 'http://localhost/?code=HATX7K'

function noop(): void {
  // screenshot gallery — actions are inert
}

export { noop as noopCallback }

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

const sampleStrokes: Stroke[] = [
  {
    id: 's1',
    tool: 'pen',
    color: '#3d8bff',
    width: 4,
    points: [
      { x: 80, y: 120 },
      { x: 120, y: 80 },
      { x: 180, y: 100 },
      { x: 220, y: 140 },
    ],
  },
  {
    id: 's2',
    tool: 'pen',
    color: '#ff5a5f',
    width: 3,
    points: [
      { x: 100, y: 160 },
      { x: 140, y: 200 },
      { x: 200, y: 180 },
    ],
  },
  {
    id: 's3',
    tool: 'pen',
    color: '#2ec27e',
    width: 5,
    points: [
      { x: 160, y: 60 },
      { x: 200, y: 90 },
      { x: 240, y: 70 },
    ],
  },
]

export const sampleCanvas: CanvasView = {
  strokes: sampleStrokes,
  liveStroke: null,
  clearNonce: 0,
}

const basePlayers = [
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

const baseTeams = [
  { id: 't1', name: 'Blues' },
  { id: 't2', name: 'Reds' },
] as const

function baseView(overrides: Partial<GameView>): GameView {
  return {
    joinCode: JOIN_CODE,
    stage: 'configuration',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
    teams: [...baseTeams],
    players: [...basePlayers],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationsSec: [60, 60, 60],
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    penaltyMode: 'easy',
    turnPenaltyCount: 0,
    turnRecap: null,
    recapDeadline: null,
    ...overrides,
  }
}

export const lobbyView: GameView = baseView({ stage: 'configuration' })

/** The Host alone in a fresh online lobby: the share-the-code empty state. */
export const lobbyAloneView: GameView = baseView({
  stage: 'configuration',
  players: [{ ...basePlayers[0], teamId: '' }],
})

export const submissionView: GameView = baseView({
  stage: 'submission',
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

/**
 * Shared-device submission: Mara (active) is done and Theo, seated on the same device, is not, so
 * SubmissionView routes to the color-takeover handoff for Theo.
 */
export const submissionHandoffView: GameView = baseView({
  stage: 'submission',
  youId: 'p1',
  seatedPlayerIds: ['p1', 'p2'],
  submissionProgress: {
    doneCount: 1,
    totalPlayers: 4,
    players: [
      { playerId: 'p1', count: 5, done: true },
      { playerId: 'p2', count: 0, done: false },
      { playerId: 'p3', count: 0, done: false },
      { playerId: 'p4', count: 0, done: false },
    ],
  },
})

function playView(overrides: Partial<GameView>): GameView {
  return baseView({
    stage: 'play',
    // A real Play snapshot preserves the configured entries-per-Player (server keeps EntriesPerPlayer
    // set), so keep it realistic — the info drawer now surfaces it (issue 72).
    entriesPerPlayer: 5,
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

// Sample "Guessed this Turn" reveal (issue 73) so the GameInfoDrawer's guessed list renders with
// content in the dev gallery, not just its empty state. Public — a guessed Entry is no longer
// secret (ADR 0002).
const sampleTurnGuessed = ['Sherlock Holmes', 'The Matrix', 'Tardigrade']

export const playDescriberView: GameView = playView({
  youId: 'p1',
  turnPenaltyCount: 2,
  turnGuessed: sampleTurnGuessed,
})

export const playHandoffView: GameView = playView({
  youId: 'p2',
  seatedPlayerIds: ['p1', 'p2', 'p3', 'p4'],
  turn: {
    phase: 'awaitingStart',
    teamId: 't1',
    describerId: 'p1',
  },
  turnPenaltyCount: 0,
})

export const playGuesserView: GameView = playView({
  youId: 'p2',
  turn: {
    phase: 'inProgress',
    teamId: 't1',
    describerId: 'p1',
    deadline: Date.now() + 60_000,
  },
  turnGuessed: sampleTurnGuessed,
})

export const playDrawingView: GameView = playView({
  youId: 'p1',
  round: 2,
  round2Mode: 'drawing',
})

export const intermissionView: GameView = playView({
  youId: 'p1',
  round: 1,
  turn: null,
  intermissionDeadline: Date.now() + 8000,
  roundScores: [{ t1: 2, t2: 1 }],
  scores: { t1: 2, t2: 1 },
})

export const finishedView: GameView = baseView({
  stage: 'finished',
  youId: 'p1',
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
  stats: {
    callouts: [
      {
        code: 'bestDescriber',
        subjects: [{ kind: 'player', playerId: 'p1' }],
        value: 9,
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
        code: 'slowestGuess',
        subjects: [{ kind: 'entry', text: 'бутерброд' }],
        value: 22000,
        valueFormat: 'durationMs',
      },
      {
        code: 'hardestWord',
        subjects: [{ kind: 'entry', text: 'бутерброд' }],
        value: 17000,
        valueFormat: 'durationMs',
      },
      {
        code: 'toughCookie',
        subjects: [{ kind: 'entry', text: 'бутерброд' }],
        value: 5,
        valueFormat: 'count',
      },
    ],
  },
})

export const lobbyStatus: GameStatus = 'joined'

export const shareLink = SHARE_LINK
export const joinCode = JOIN_CODE

export type ScreenshotId =
  | 'splash'
  | 'nickname'
  | 'lobby'
  | 'submission'
  | 'play-describer'
  | 'play-guesser'
  | 'play-drawing'
  | 'intermission'
  | 'handoff'
  | 'finished'
  | 'splash-resume'
  | 'play-handoff'
  | 'play-info'
  | 'lobby-alone'
  | 'system'

export interface ScreenshotManifestEntry {
  id: ScreenshotId
  filename: string
  /** Optional capture viewport height (px). Bump above the 800 default for tall screens that
   * otherwise clip in the fixed-height gallery container (e.g. the Lobby). */
  height?: number
}

/** Ordered manifest shared by the gallery and Playwright capture script. */
export const SCREENSHOT_MANIFEST =
  screenshotManifest as ScreenshotManifestEntry[]

export function isScreenshotId(value: string): value is ScreenshotId {
  return SCREENSHOT_MANIFEST.some((entry) => entry.id === value)
}
