// Local game engine through Configuration and Submission (issue 14, ADR 0006).

import { lobbyStartBlockReason } from '../game/gameView'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TEAMS,
  MAX_TURN_DURATION_SEC,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from '../game/lobbyBounds'
import type {
  Command,
  Envelope,
  EntryWire,
  PlayFormat,
  Round2Mode,
  Snapshot,
  Stage,
  TeamWire,
} from '../game/protocol'
import type { PersistedLocalGame } from './localGameStorage'
import { readLocalGame, writeLocalGame } from './localGameStorage'

export interface LocalPlayer {
  id: string
  nickname: string
  teamId: string
  isHost: boolean
}

export interface LocalEngineState {
  id: string
  seq: number
  stage: Stage
  createdAt: number
  lastProgressAt: number
  hostId: string
  activePlayerId: string
  rosterLocked: boolean
  teams: TeamWire[]
  players: LocalPlayer[]
  entriesPerPlayer: number
  turnDurationSec: number
  intermissionDurationSec: number
  playFormat: PlayFormat
  round2Mode: Round2Mode
  submissions: Record<string, EntryWire[]>
  hat: EntryWire[]
  round: number
  scores: Record<string, number>
}

export type EngineResult =
  | { ok: true; state: LocalEngineState; events: Envelope[] }
  | { ok: false; code: string }

const DEFAULT_ENTRIES = 5
const DEFAULT_TURN_SEC = 60
const DEFAULT_INTERMISSION_SEC = 8

function randomId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function defaultTeams(): TeamWire[] {
  return [
    { id: randomId(), name: 'Team 1' },
    { id: randomId(), name: 'Team 2' },
  ]
}

function nextDefaultTeamName(teams: TeamWire[]): string {
  const taken = new Set(teams.map((team) => team.name))
  for (let n = 1; ; n++) {
    const name = `Team ${String(n)}`
    if (!taken.has(name)) {
      return name
    }
  }
}

function bumpSeq(state: LocalEngineState): number {
  return state.seq + 1
}

function submissionProgress(state: LocalEngineState) {
  const players = state.players.map((player) => {
    const count = (state.submissions[player.id] ?? []).length
    return {
      playerId: player.id,
      count,
      done: count >= state.entriesPerPlayer,
    }
  })
  const doneCount = players.filter((player) => player.done).length
  return {
    doneCount,
    totalPlayers: state.players.length,
    players,
  }
}

export function handoffSafe(state: LocalEngineState): boolean {
  if (state.stage === 'configuration' || state.stage === 'submission') {
    return true
  }
  if (state.stage === 'finished') {
    return true
  }
  return false
}

export function createLocalGame(
  hostNickname: string,
  now = Date.now(),
): LocalEngineState {
  const hostId = randomId()
  const trimmed = hostNickname.trim() || 'Host'
  return {
    id: randomId(),
    seq: 0,
    stage: 'configuration',
    createdAt: now,
    lastProgressAt: now,
    hostId,
    activePlayerId: hostId,
    rosterLocked: false,
    teams: defaultTeams(),
    players: [
      {
        id: hostId,
        nickname: trimmed,
        teamId: '',
        isHost: true,
      },
    ],
    entriesPerPlayer: DEFAULT_ENTRIES,
    turnDurationSec: DEFAULT_TURN_SEC,
    intermissionDurationSec: DEFAULT_INTERMISSION_SEC,
    playFormat: 'teams',
    round2Mode: 'charades',
    submissions: {},
    hat: [],
    round: 0,
    scores: {},
  }
}

export function toPersisted(state: LocalEngineState): PersistedLocalGame {
  return {
    version: 2,
    id: state.id,
    stage: state.stage,
    createdAt: state.createdAt,
    lastProgressAt: state.lastProgressAt,
    hostId: state.hostId,
    activePlayerId: state.activePlayerId,
    rosterLocked: state.rosterLocked,
    teams: state.teams,
    players: state.players,
    entriesPerPlayer: state.entriesPerPlayer,
    turnDurationSec: state.turnDurationSec,
    intermissionDurationSec: state.intermissionDurationSec,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
    submissions: state.submissions,
    hat: state.hat,
    seq: state.seq,
  }
}

export function fromPersisted(raw: PersistedLocalGame): LocalEngineState {
  return {
    id: raw.id,
    seq: raw.seq,
    stage: raw.stage,
    createdAt: raw.createdAt,
    lastProgressAt: raw.lastProgressAt,
    hostId: raw.hostId,
    activePlayerId: raw.activePlayerId,
    rosterLocked: raw.rosterLocked,
    teams: raw.teams,
    players: raw.players,
    entriesPerPlayer: raw.entriesPerPlayer,
    turnDurationSec: raw.turnDurationSec,
    intermissionDurationSec: raw.intermissionDurationSec,
    playFormat: raw.playFormat,
    round2Mode: raw.round2Mode,
    submissions: raw.submissions,
    hat: raw.hat,
    round: raw.stage === 'play' ? 1 : 0,
    scores: {},
  }
}

export function persistState(state: LocalEngineState): void {
  writeLocalGame(toPersisted(state))
}

export function restoreState(): LocalEngineState | null {
  const raw = readLocalGame()
  if (!raw) {
    return null
  }
  return fromPersisted(raw)
}

export function toSnapshot(
  state: LocalEngineState,
  activePlayerId: string,
): Snapshot {
  const roster = state.players.map((player) => ({
    id: player.id,
    nickname: player.nickname,
    teamId: player.teamId,
    isHost: player.id === state.hostId,
    connected: true,
  }))
  const myEntries = state.submissions[activePlayerId] ?? []
  const snapshot: Snapshot = {
    id: state.id,
    joinCode: '',
    stage: state.stage,
    hostId: state.hostId,
    teams: state.teams,
    players: roster,
    entriesPerPlayer: state.entriesPerPlayer,
    turnDurationSec: state.turnDurationSec,
    intermissionDurationSec: state.intermissionDurationSec,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
    hatSize: state.hat.length,
    round: state.round,
    scores: state.scores,
  }
  if (state.stage === 'submission' || state.stage === 'configuration') {
    if (state.stage === 'submission') {
      snapshot.myEntries = [...myEntries]
      snapshot.submissionProgress = submissionProgress(state)
    }
  }
  if (state.stage === 'play') {
    snapshot.myEntries = []
    snapshot.turn = {
      phase: 'awaitingStart',
      teamId: state.teams[0]?.id ?? '',
      describerId: state.hostId,
    }
  }
  return snapshot
}

function err(code: string): EngineResult {
  return { ok: false, code }
}

function ok(
  state: LocalEngineState,
  events: Envelope[],
  now = Date.now(),
): EngineResult {
  const next = { ...state, lastProgressAt: now }
  return { ok: true, state: next, events }
}

function guardConfiguration(state: LocalEngineState): string | null {
  return state.stage === 'configuration' ? null : 'WRONG_STAGE'
}

function guardSubmission(state: LocalEngineState): string | null {
  return state.stage === 'submission' ? null : 'WRONG_STAGE'
}

function isHost(state: LocalEngineState, playerId: string): boolean {
  return state.hostId === playerId
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function dispatch(
  state: LocalEngineState,
  command: Command,
  now = Date.now(),
): EngineResult {
  switch (command.type) {
    case 'addPlayer':
      return handleAddPlayer(
        state,
        command.payload as { nickname: string },
        now,
      )
    case 'removePlayer':
      return handleRemovePlayer(
        state,
        command.payload as { playerId: string },
        now,
      )
    case 'pickTeam':
      return handlePickTeam(state, command.payload as { teamId: string }, now)
    case 'assignTeam':
      return handleAssignTeam(
        state,
        command.payload as { playerId: string; teamId: string },
        now,
      )
    case 'renameTeam':
      return handleRenameTeam(
        state,
        command.payload as { teamId: string; name: string },
        now,
      )
    case 'addTeam':
      return handleAddTeam(state, command.payload as { name?: string }, now)
    case 'removeTeam':
      return handleRemoveTeam(state, command.payload as { teamId: string }, now)
    case 'updateSettings':
      return handleUpdateSettings(
        state,
        command.payload as Record<string, unknown>,
        now,
      )
    case 'setPlayFormat':
      return handleSetPlayFormat(
        state,
        command.payload as { playFormat: PlayFormat },
        now,
      )
    case 'lockRoster':
      return handleLockRoster(state, now)
    case 'submitEntry':
      return handleSubmitEntry(state, command.payload as { text: string }, now)
    case 'activatePlayer':
      return handleActivatePlayer(
        state,
        command.payload as { playerId: string },
        now,
      )
    case 'startPlay':
      return handleStartPlay(state, now)
    default:
      return err('WRONG_STAGE')
  }
}

function handleAddPlayer(
  state: LocalEngineState,
  payload: { nickname: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  const trimmed = payload.nickname.trim()
  if (!trimmed) {
    return err('NAME_INVALID')
  }
  const player: LocalPlayer = {
    id: randomId(),
    nickname: trimmed,
    teamId: '',
    isHost: false,
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    players: [...state.players, player],
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'playerJoined',
        payload: {
          player: {
            id: player.id,
            nickname: player.nickname,
            teamId: '',
            isHost: false,
            connected: true,
          },
          hostId: state.hostId,
        },
      },
    ],
    now,
  )
}

function handleRemovePlayer(
  state: LocalEngineState,
  payload: { playerId: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  if (payload.playerId === state.hostId) {
    return err('CANNOT_REMOVE_HOST')
  }
  if (!state.players.some((player) => player.id === payload.playerId)) {
    return err('PLAYER_NOT_FOUND')
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    players: state.players.filter((player) => player.id !== payload.playerId),
  }
  return ok(
    next,
    [{ seq, type: 'playerRemoved', payload: { playerId: payload.playerId } }],
    now,
  )
}

function handlePickTeam(
  state: LocalEngineState,
  payload: { teamId: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.playFormat !== 'teams') {
    return err('NOT_TEAMS_FORMAT')
  }
  return assignTeamInternal(state, state.activePlayerId, payload.teamId, now)
}

function handleAssignTeam(
  state: LocalEngineState,
  payload: { playerId: string; teamId: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  if (state.playFormat !== 'teams') {
    return err('NOT_TEAMS_FORMAT')
  }
  return assignTeamInternal(state, payload.playerId, payload.teamId, now)
}

function assignTeamInternal(
  state: LocalEngineState,
  playerId: string,
  teamId: string,
  now: number,
): EngineResult {
  if (!state.players.some((player) => player.id === playerId)) {
    return err('PLAYER_NOT_FOUND')
  }
  if (!state.teams.some((team) => team.id === teamId)) {
    return err('TEAM_NOT_FOUND')
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    players: state.players.map((player) =>
      player.id === playerId ? { ...player, teamId } : player,
    ),
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'playerTeamChanged',
        payload: { playerId, teamId },
      },
    ],
    now,
  )
}

function handleRenameTeam(
  state: LocalEngineState,
  payload: { teamId: string; name: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  const trimmed = payload.name.trim()
  if (!trimmed) {
    return err('NAME_INVALID')
  }
  if (!state.teams.some((team) => team.id === payload.teamId)) {
    return err('TEAM_NOT_FOUND')
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    teams: state.teams.map((team) =>
      team.id === payload.teamId ? { ...team, name: trimmed } : team,
    ),
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'teamRenamed',
        payload: { teamId: payload.teamId, name: trimmed },
      },
    ],
    now,
  )
}

function handleAddTeam(
  state: LocalEngineState,
  payload: { name?: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  if (state.playFormat !== 'teams') {
    return err('NOT_TEAMS_FORMAT')
  }
  if (state.teams.length >= MAX_TEAMS) {
    return err('TEAM_BOUNDS')
  }
  const trimmedName = payload.name?.trim() ?? ''
  const name = trimmedName || nextDefaultTeamName(state.teams)
  const team: TeamWire = { id: randomId(), name }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    teams: [...state.teams, team],
  }
  return ok(next, [{ seq, type: 'teamAdded', payload: { team } }], now)
}

function handleRemoveTeam(
  state: LocalEngineState,
  payload: { teamId: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  if (state.teams.length <= MIN_TEAMS) {
    return err('TEAM_BOUNDS')
  }
  if (state.players.some((player) => player.teamId === payload.teamId)) {
    return err('TEAM_NOT_EMPTY')
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    teams: state.teams.filter((team) => team.id !== payload.teamId),
  }
  return ok(
    next,
    [{ seq, type: 'teamRemoved', payload: { teamId: payload.teamId } }],
    now,
  )
}

function handleUpdateSettings(
  state: LocalEngineState,
  payload: Record<string, unknown>,
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  let entriesPerPlayer = state.entriesPerPlayer
  let turnDurationSec = state.turnDurationSec
  let round2Mode = state.round2Mode
  if (typeof payload.entriesPerPlayer === 'number') {
    if (
      payload.entriesPerPlayer < MIN_ENTRIES_PER_PLAYER ||
      payload.entriesPerPlayer > MAX_ENTRIES_PER_PLAYER
    ) {
      return err('SETTINGS_BOUNDS')
    }
    entriesPerPlayer = payload.entriesPerPlayer
  }
  if (typeof payload.turnDurationSec === 'number') {
    if (
      payload.turnDurationSec < MIN_TURN_DURATION_SEC ||
      payload.turnDurationSec > MAX_TURN_DURATION_SEC ||
      payload.turnDurationSec % TURN_DURATION_STEP_SEC !== 0
    ) {
      return err('SETTINGS_BOUNDS')
    }
    turnDurationSec = payload.turnDurationSec
  }
  if (typeof payload.round2Mode === 'string') {
    if (payload.round2Mode !== 'charades' && payload.round2Mode !== 'drawing') {
      return err('SETTINGS_BOUNDS')
    }
    round2Mode = payload.round2Mode
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    entriesPerPlayer,
    turnDurationSec,
    round2Mode,
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'settingsChanged',
        payload: {
          entriesPerPlayer,
          turnDurationSec,
          playFormat: state.playFormat,
          round2Mode,
        },
      },
    ],
    now,
  )
}

function handleSetPlayFormat(
  state: LocalEngineState,
  payload: { playFormat: PlayFormat },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  if (payload.playFormat === state.playFormat) {
    return ok(state, [], now)
  }
  const seq = bumpSeq(state)
  let players = state.players
  const events: Envelope[] = []
  if (payload.playFormat === 'freeForAll') {
    players = state.players.map((player) => ({ ...player, teamId: '' }))
    for (const player of state.players) {
      if (player.teamId !== '') {
        events.push({
          seq,
          type: 'playerTeamChanged',
          payload: { playerId: player.id, teamId: '' },
        })
      }
    }
  }
  const next: LocalEngineState = {
    ...state,
    seq,
    playFormat: payload.playFormat,
    players,
  }
  events.unshift({
    seq,
    type: 'settingsChanged',
    payload: {
      entriesPerPlayer: state.entriesPerPlayer,
      turnDurationSec: state.turnDurationSec,
      playFormat: payload.playFormat,
      round2Mode: state.round2Mode,
    },
  })
  return ok(next, events, now)
}

function handleLockRoster(state: LocalEngineState, now: number): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.activePlayerId !== state.hostId) {
    return err('NOT_HOST')
  }
  const view = engineToGameView(state)
  if (lobbyStartBlockReason(view)) {
    return err('ROSTER_NOT_READY')
  }
  const seq = bumpSeq(state)
  const submissions: Record<string, EntryWire[]> = {}
  for (const player of state.players) {
    submissions[player.id] = []
  }
  const next: LocalEngineState = {
    ...state,
    seq,
    stage: 'submission',
    rosterLocked: true,
    submissions,
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'submission',
          entriesPerPlayer: state.entriesPerPlayer,
        },
      },
    ],
    now,
  )
}

function handleSubmitEntry(
  state: LocalEngineState,
  payload: { text: string },
  now: number,
): EngineResult {
  const stageErr = guardSubmission(state)
  if (stageErr) {
    return err(stageErr)
  }
  const playerId = state.activePlayerId
  const trimmed = payload.text.trim()
  if (!trimmed) {
    return err('ENTRY_INVALID')
  }
  const existing = state.submissions[playerId] ?? []
  if (existing.length >= state.entriesPerPlayer) {
    return err('ENTRY_LIMIT')
  }
  const entry: EntryWire = { id: randomId(), text: trimmed }
  const count = existing.length + 1
  const done = count >= state.entriesPerPlayer
  const submissions = {
    ...state.submissions,
    [playerId]: [...existing, entry],
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = { ...state, seq, submissions }
  return ok(
    next,
    [
      {
        seq,
        type: 'entrySubmitted',
        payload: {
          playerId,
          count,
          done,
          entry,
        },
      },
    ],
    now,
  )
}

function handleActivatePlayer(
  state: LocalEngineState,
  payload: { playerId: string },
  now: number,
): EngineResult {
  if (!handoffSafe(state)) {
    return err('NOT_HANDOFF_SAFE')
  }
  if (!state.players.some((player) => player.id === payload.playerId)) {
    return err('PLAYER_NOT_FOUND')
  }
  const next: LocalEngineState = {
    ...state,
    activePlayerId: payload.playerId,
  }
  return ok(next, [], now)
}

function handleStartPlay(state: LocalEngineState, now: number): EngineResult {
  const stageErr = guardSubmission(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (!isHost(state, state.activePlayerId)) {
    return err('NOT_HOST')
  }
  const allEntries: EntryWire[] = []
  for (const player of state.players) {
    allEntries.push(...(state.submissions[player.id] ?? []))
  }
  const hat = shuffle(allEntries).map((entry) => ({
    id: randomId(),
    text: entry.text,
  }))
  const seq = bumpSeq(state)
  const scores: Record<string, number> = {}
  for (const team of state.teams) {
    scores[team.id] = 0
  }
  const firstTeamId = state.teams[0]?.id ?? ''
  const next: LocalEngineState = {
    ...state,
    seq,
    stage: 'play',
    hat,
    round: 1,
    scores,
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'play',
          hatSize: hat.length,
          entriesPerPlayer: state.entriesPerPlayer,
          round: 1,
          scores,
          turn: {
            phase: 'awaitingStart',
            teamId: firstTeamId,
            describerId: state.hostId,
          },
        },
      },
    ],
    now,
  )
}

/** Minimal GameView-shaped object for lobbyStartBlockReason. */
function engineToGameView(state: LocalEngineState) {
  return {
    joinCode: '',
    stage: state.stage,
    teams: state.teams,
    players: state.players.map((player) => ({
      id: player.id,
      nickname: player.nickname,
      teamId: player.teamId,
      isHost: player.id === state.hostId,
      connected: true,
    })),
    hostId: state.hostId,
    youId: state.activePlayerId,
    seatedPlayerIds: state.players.map((player) => player.id),
    entriesPerPlayer: state.entriesPerPlayer,
    myEntries: state.submissions[state.activePlayerId] ?? [],
    submissionProgress:
      state.stage === 'submission' ? submissionProgress(state) : null,
    hatSize: state.hat.length,
    round: state.round,
    scores: state.scores,
    turn: null,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: state.turnDurationSec,
    intermissionDurationSec: state.intermissionDurationSec,
    scoreboard: null,
    playFormat: state.playFormat,
    round2Mode: state.round2Mode,
  }
}

export { engineToGameView }
