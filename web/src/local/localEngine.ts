// Local game engine through Configuration, Submission, Play, and Finished (issues 14–15, ADR 0006).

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
  Scoreboard,
  Snapshot,
  Stage,
  TeamWire,
  TurnWire,
} from '../game/protocol'
import type { PersistedLocalGame } from './localGameStorage'
import { readLocalGame, writeLocalGame } from './localGameStorage'

export interface LocalPlayer {
  id: string
  nickname: string
  teamId: string
  isHost: boolean
}

/** Hat pool entry; draw restrictions are engine-internal (ADR 0009). */
export interface HatEntry {
  id: string
  text: string
  restrictedFromUnitId?: string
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
  hat: HatEntry[]
  round: number
  scores: Record<string, number>
  sealedEntries: HatEntry[]
  penaltyHold: HatEntry[]
  turnPenaltyCount: number
  turnScore: number
  teamOrder: string[]
  activeTeamIdx: number
  teamTurns: Record<string, number>
  describerId: string
  turnActive: boolean
  currentEntry: HatEntry | null
  deadline: number | null
  intermissionUntil: number | null
  roundScores: Record<string, number>[]
}

export type EngineResult =
  | { ok: true; state: LocalEngineState; events: Envelope[] }
  | { ok: false; code: string }

const DEFAULT_ENTRIES = 5
const DEFAULT_TURN_SEC = 60
const DEFAULT_INTERMISSION_SEC = 8
const TOTAL_ROUNDS = 3

function emptyPlayFields(): Pick<
  LocalEngineState,
  | 'sealedEntries'
  | 'penaltyHold'
  | 'turnPenaltyCount'
  | 'turnScore'
  | 'teamOrder'
  | 'activeTeamIdx'
  | 'teamTurns'
  | 'describerId'
  | 'turnActive'
  | 'currentEntry'
  | 'deadline'
  | 'intermissionUntil'
  | 'roundScores'
> {
  return {
    sealedEntries: [],
    penaltyHold: [],
    turnPenaltyCount: 0,
    turnScore: 0,
    teamOrder: [],
    activeTeamIdx: 0,
    teamTurns: {},
    describerId: '',
    turnActive: false,
    currentEntry: null,
    deadline: null,
    intermissionUntil: null,
    roundScores: [],
  }
}

function entryWire(entry: HatEntry): EntryWire {
  return { id: entry.id, text: entry.text }
}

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
  return !state.turnActive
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
    ...emptyPlayFields(),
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
    round: state.round,
    scores: state.scores,
    sealedEntries: state.sealedEntries,
    penaltyHold: state.penaltyHold,
    turnPenaltyCount: state.turnPenaltyCount,
    turnScore: state.turnScore,
    teamOrder: state.teamOrder,
    activeTeamIdx: state.activeTeamIdx,
    teamTurns: state.teamTurns,
    describerId: state.describerId,
    turnActive: state.turnActive,
    currentEntry: state.currentEntry,
    deadline: state.deadline,
    intermissionUntil: state.intermissionUntil,
    roundScores: state.roundScores,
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
    round:
      raw.round ?? (raw.stage === 'play' || raw.stage === 'finished' ? 1 : 0),
    scores: raw.scores ?? {},
    sealedEntries: raw.sealedEntries ?? [],
    penaltyHold: raw.penaltyHold ?? [],
    turnPenaltyCount: raw.turnPenaltyCount ?? 0,
    turnScore: raw.turnScore ?? 0,
    teamOrder: raw.teamOrder ?? [],
    activeTeamIdx: raw.activeTeamIdx ?? 0,
    teamTurns: raw.teamTurns ?? {},
    describerId: raw.describerId ?? '',
    turnActive: raw.turnActive ?? false,
    currentEntry: raw.currentEntry ?? null,
    deadline: raw.deadline ?? null,
    intermissionUntil: raw.intermissionUntil ?? null,
    roundScores: raw.roundScores ?? [],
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
  if (state.stage === 'play' || state.stage === 'finished') {
    snapshot.myEntries = []
    snapshot.roundScores = state.roundScores.map((round) => ({ ...round }))
    if (state.intermissionUntil != null) {
      snapshot.intermissionDeadline = state.intermissionUntil
      snapshot.turn = undefined
    } else if (state.stage === 'play') {
      snapshot.turn = scopedTurnWire(state, activePlayerId)
      if (state.turnActive) {
        snapshot.turnScore = state.turnScore
      }
    }
    if (state.stage === 'finished') {
      snapshot.scoreboard = scoreboardWire(state)
      snapshot.turn = undefined
    }
  }
  return snapshot
}

function rotationUnitIDs(state: LocalEngineState): string[] {
  if (state.playFormat === 'freeForAll') {
    return state.players.map((player) => player.id)
  }
  return state.teams.map((team) => team.id)
}

function activeTeamId(state: LocalEngineState): string {
  return state.teamOrder[state.activeTeamIdx] ?? ''
}

function teamMembers(state: LocalEngineState, teamId: string): LocalPlayer[] {
  return state.players.filter((player) => player.teamId === teamId)
}

function zeroScores(state: LocalEngineState): Record<string, number> {
  const out: Record<string, number> = {}
  for (const teamId of state.teamOrder) {
    out[teamId] = 0
  }
  return out
}

function turnWire(state: LocalEngineState): TurnWire {
  // Phase model parity with online engine tracked in issue 39 / local issues 15–18.
  const view: TurnWire = {
    phase: state.turnActive ? 'inProgress' : 'awaitingStart',
    teamId: activeTeamId(state),
    describerId: state.describerId,
  }
  if (state.turnActive && state.deadline != null) {
    view.deadline = state.deadline
  }
  return view
}

function scopedTurnWire(
  state: LocalEngineState,
  activePlayerId: string,
): TurnWire {
  const view = turnWire(state)
  if (
    state.turnActive &&
    state.currentEntry != null &&
    activePlayerId === state.describerId
  ) {
    view.entry = entryWire(state.currentEntry)
  }
  return view
}

function readyNextDescriber(state: LocalEngineState): LocalEngineState {
  const unitId = activeTeamId(state)
  let describerId = ''
  if (state.playFormat === 'freeForAll') {
    if (state.players.some((player) => player.id === unitId)) {
      describerId = unitId
    }
  } else {
    const members = teamMembers(state, unitId)
    if (members.length > 0) {
      const turns = state.teamTurns[unitId] ?? 0
      describerId = members[turns % members.length]?.id ?? ''
    }
  }
  return {
    ...state,
    turnActive: false,
    currentEntry: null,
    deadline: null,
    describerId,
  }
}

function endTurn(state: LocalEngineState): LocalEngineState {
  const teamId = activeTeamId(state)
  const teamTurns = {
    ...state.teamTurns,
    [teamId]: (state.teamTurns[teamId] ?? 0) + 1,
  }
  const activeTeamIdx =
    state.teamOrder.length > 0
      ? (state.activeTeamIdx + 1) % state.teamOrder.length
      : 0
  return readyNextDescriber({
    ...state,
    teamTurns,
    activeTeamIdx,
  })
}

function entryDrawable(state: LocalEngineState, entry: HatEntry): boolean {
  if (!entry.restrictedFromUnitId) {
    return true
  }
  return entry.restrictedFromUnitId !== activeTeamId(state)
}

function nextDrawableHatIndex(state: LocalEngineState): number {
  return state.hat.findIndex((entry) => entryDrawable(state, entry))
}

function drawEntry(state: LocalEngineState): LocalEngineState {
  const idx = nextDrawableHatIndex(state)
  if (idx < 0) {
    return { ...state, currentEntry: null }
  }
  const entry = state.hat[idx]
  const hat = [...state.hat.slice(0, idx), ...state.hat.slice(idx + 1)]
  return { ...state, hat, currentEntry: entry }
}

function mergePenaltyHold(state: LocalEngineState): LocalEngineState {
  if (state.penaltyHold.length === 0) {
    return state
  }
  return {
    ...state,
    hat: shuffle([...state.hat, ...state.penaltyHold]),
    penaltyHold: [],
  }
}

function syncSealedRestriction(
  state: LocalEngineState,
  entryId: string,
  unitId: string,
): LocalEngineState {
  return {
    ...state,
    sealedEntries: state.sealedEntries.map((entry) =>
      entry.id === entryId ? { ...entry, restrictedFromUnitId: unitId } : entry,
    ),
  }
}

function scoreboardWire(state: LocalEngineState): Scoreboard {
  let best = 0
  for (const score of Object.values(state.scores)) {
    if (score > best) {
      best = score
    }
  }
  const winners: string[] = []
  for (const teamId of state.teamOrder) {
    if ((state.scores[teamId] ?? 0) === best) {
      winners.push(teamId)
    }
  }
  return {
    cumulative: { ...state.scores },
    perRound: state.roundScores.map((round) => ({ ...round })),
    winners,
  }
}

function finishState(state: LocalEngineState): LocalEngineState {
  return {
    ...state,
    stage: 'finished',
    turnActive: false,
    currentEntry: null,
    describerId: '',
    deadline: null,
    intermissionUntil: null,
  }
}

type GotItBoundary = 'continue' | 'turnEnded' | 'roundEnded' | 'finished'

function resolveEntryOutcome(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; boundary: GotItBoundary } {
  let next = drawEntry(state)
  if (next.currentEntry != null) {
    return { state: next, boundary: 'continue' }
  }
  // Drawable-empty — no in-hand Entry and nothing this unit may draw.
  if (next.penaltyHold.length > 0 || next.hat.length > 0) {
    next = endTurn(mergePenaltyHold(next))
    return {
      state: { ...next, turnPenaltyCount: 0, turnScore: 0 },
      boundary: 'turnEnded',
    }
  }
  if (next.round >= TOTAL_ROUNDS) {
    next = mergePenaltyHold(next)
    return { state: finishState(next), boundary: 'finished' }
  }
  next = mergePenaltyHold(next)
  next = {
    ...next,
    turnActive: false,
    deadline: null,
    intermissionUntil: now + next.intermissionDurationSec * 1000,
    turnPenaltyCount: 0,
    turnScore: 0,
  }
  return { state: next, boundary: 'roundEnded' }
}

function startNextRound(state: LocalEngineState): LocalEngineState {
  let next = endTurn(state)
  next = {
    ...next,
    round: next.round + 1,
    roundScores: [...next.roundScores, zeroScores(next)],
    hat: shuffle([...next.sealedEntries]).map((entry) => ({
      id: randomId(),
      text: entry.text,
      ...(entry.restrictedFromUnitId
        ? { restrictedFromUnitId: entry.restrictedFromUnitId }
        : {}),
    })),
    intermissionUntil: null,
  }
  return next
}

export function expireTurns(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; changed: boolean } {
  if (
    state.stage !== 'play' ||
    state.intermissionUntil != null ||
    !state.turnActive ||
    state.deadline == null ||
    now <= state.deadline
  ) {
    return { state, changed: false }
  }
  let next = state
  if (next.currentEntry != null) {
    next = {
      ...next,
      hat: [...next.hat, next.currentEntry],
    }
  }
  next = endTurn(mergePenaltyHold(next))
  return {
    state: { ...next, lastProgressAt: now, turnPenaltyCount: 0, turnScore: 0 },
    changed: true,
  }
}

export function advanceIntermissions(
  state: LocalEngineState,
  now: number,
): { state: LocalEngineState; changed: boolean } {
  if (
    state.stage !== 'play' ||
    state.intermissionUntil == null ||
    now <= state.intermissionUntil
  ) {
    return { state, changed: false }
  }
  const next = startNextRound(state)
  return { state: { ...next, lastProgressAt: now }, changed: true }
}

function guardPlay(state: LocalEngineState): string | null {
  return state.stage === 'play' ? null : 'WRONG_STAGE'
}

function guardDescriber(state: LocalEngineState): string | null {
  if (state.activePlayerId !== state.describerId) {
    return 'NOT_DESCRIBER'
  }
  return null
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
    case 'renamePlayer':
      return handleRenamePlayer(
        state,
        command.payload as { playerId: string; name: string },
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
    case 'startNextRound':
      return handleStartNextRound(state, now)
    case 'startTurn':
      return handleStartTurn(state, now)
    case 'gotIt':
      return handleGotIt(
        state,
        (command.payload as { guesserId?: string } | undefined)?.guesserId ??
          '',
        now,
      )
    case 'penalty':
      return handlePenalty(state, now)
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

function handleRenamePlayer(
  state: LocalEngineState,
  payload: { playerId: string; name: string },
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  const trimmed = payload.name.trim()
  if (!trimmed) {
    return err('NAME_INVALID')
  }
  if (!state.players.some((player) => player.id === payload.playerId)) {
    return err('PLAYER_NOT_FOUND')
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    players: state.players.map((player) =>
      player.id === payload.playerId
        ? { ...player, nickname: trimmed }
        : player,
    ),
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'playerRenamed',
        payload: { playerId: payload.playerId, nickname: trimmed },
      },
    ],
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
  const allEntries: EntryWire[] = []
  for (const player of state.players) {
    allEntries.push(...(state.submissions[player.id] ?? []))
  }
  const sealedEntries = allEntries.map((entry) => ({
    id: randomId(),
    text: entry.text,
  }))
  const hat = shuffle([...sealedEntries])
  const teamOrder = rotationUnitIDs(state)
  const teamTurns: Record<string, number> = {}
  const scores: Record<string, number> = {}
  for (const teamId of teamOrder) {
    teamTurns[teamId] = 0
    scores[teamId] = 0
  }
  const seq = bumpSeq(state)
  let next: LocalEngineState = {
    ...state,
    seq,
    stage: 'play',
    hat,
    sealedEntries,
    round: 1,
    scores,
    teamOrder,
    teamTurns,
    activeTeamIdx: 0,
    roundScores: [zeroScores({ ...state, teamOrder })],
    intermissionUntil: null,
    turnActive: false,
    currentEntry: null,
    deadline: null,
    describerId: '',
  }
  next = readyNextDescriber(next)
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
          turn: turnWire(next),
        },
      },
    ],
    now,
  )
}

function handleStartNextRound(
  state: LocalEngineState,
  now: number,
): EngineResult {
  if (state.stage !== 'play' || state.intermissionUntil == null) {
    return err('NOT_IN_INTERMISSION')
  }
  const next = startNextRound(state)
  return ok({ ...next, lastProgressAt: now }, [], now)
}

function handleStartTurn(state: LocalEngineState, now: number): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.intermissionUntil != null) {
    return err('WRONG_STAGE')
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (state.turnActive) {
    return err('TURN_ALREADY_ACTIVE')
  }
  if (state.hat.length === 0) {
    return err('HAT_EMPTY')
  }
  const deadline = now + state.turnDurationSec * 1000
  let next = drawEntry({
    ...state,
    turnActive: true,
    deadline,
    turnPenaltyCount: 0,
    turnScore: 0,
  })
  const seq = bumpSeq(next)
  next = { ...next, seq }
  const entry = next.currentEntry
  return ok(
    next,
    [
      {
        seq,
        type: 'turnStarted',
        payload: {
          hatSize: next.hat.length,
          turnScore: 0,
          turn: turnWire(next),
          ...(entry ? { entry: entryWire(entry) } : {}),
        },
      },
    ],
    now,
  )
}

function playerById(
  state: LocalEngineState,
  playerId: string,
): LocalPlayer | undefined {
  return state.players.find((player) => player.id === playerId)
}

function creditEntry(
  state: LocalEngineState,
  describerId: string,
  guesserId: string,
):
  | {
      scores: Record<string, number>
      roundScores: LocalEngineState['roundScores']
      turnScoreDelta: number
    }
  | { error: string } {
  const roundIdx = state.round - 1
  if (state.playFormat !== 'freeForAll') {
    const teamId = activeTeamId(state)
    return {
      scores: { ...state.scores, [teamId]: (state.scores[teamId] ?? 0) + 1 },
      roundScores: state.roundScores.map((round, index) =>
        index === roundIdx
          ? { ...round, [teamId]: (round[teamId] ?? 0) + 1 }
          : { ...round },
      ),
      turnScoreDelta: 1,
    }
  }
  if (
    guesserId === '' ||
    guesserId === describerId ||
    playerById(state, guesserId) == null
  ) {
    return { error: 'INVALID_CREDIT' }
  }
  return {
    scores: {
      ...state.scores,
      [describerId]: (state.scores[describerId] ?? 0) + 2,
      [guesserId]: (state.scores[guesserId] ?? 0) + 1,
    },
    roundScores: state.roundScores.map((round, index) =>
      index === roundIdx
        ? {
            ...round,
            [describerId]: (round[describerId] ?? 0) + 2,
            [guesserId]: (round[guesserId] ?? 0) + 1,
          }
        : { ...round },
    ),
    turnScoreDelta: 3,
  }
}

function handleGotIt(
  state: LocalEngineState,
  guesserId: string,
  now: number,
): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (!state.turnActive || state.currentEntry == null) {
    return err('TURN_NOT_ACTIVE')
  }
  const credit = creditEntry(state, state.describerId, guesserId)
  if ('error' in credit) {
    return err(credit.error)
  }
  let next: LocalEngineState = {
    ...state,
    scores: credit.scores,
    roundScores: credit.roundScores,
    turnScore: state.turnScore + credit.turnScoreDelta,
    currentEntry: null,
  }
  const { state: afterOutcome, boundary } = resolveEntryOutcome(next, now)
  next = afterOutcome
  const seq = bumpSeq(next)
  next = { ...next, seq }

  if (boundary === 'continue') {
    return ok(
      next,
      [
        {
          seq,
          type: 'entryGuessed',
          payload: {
            scores: next.scores,
            hatSize: next.hat.length,
            turnScore: next.turnScore,
            turn: scopedTurnWire(next, next.describerId),
            ...(next.currentEntry
              ? { entry: entryWire(next.currentEntry) }
              : {}),
          },
        },
      ],
      now,
    )
  }

  if (boundary === 'turnEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'turnEnded',
          payload: {
            reason: 'hatExhausted',
            scores: next.scores,
            hatSize: next.hat.length,
            turn: scopedTurnWire(next, next.describerId),
          },
        },
      ],
      now,
    )
  }

  if (boundary === 'roundEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'roundEnded',
          payload: {
            round: state.round,
            roundScores: next.roundScores.map((round) => ({ ...round })),
            intermissionDeadline: next.intermissionUntil ?? 0,
          },
        },
      ],
      now,
    )
  }

  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'finished',
          scoreboard: scoreboardWire(next),
        },
      },
    ],
    now,
  )
}

function handlePenalty(state: LocalEngineState, now: number): EngineResult {
  const stageErr = guardPlay(state)
  if (stageErr) {
    return err(stageErr)
  }
  const describerErr = guardDescriber(state)
  if (describerErr) {
    return err(describerErr)
  }
  if (!state.turnActive || state.currentEntry == null) {
    return err('TURN_NOT_ACTIVE')
  }
  const unitId = activeTeamId(state)
  const held: HatEntry = {
    ...state.currentEntry,
    restrictedFromUnitId: unitId,
  }
  let next = syncSealedRestriction(state, held.id, unitId)
  const roundIdx = state.round - 1
  next = {
    ...next,
    penaltyHold: [...next.penaltyHold, held],
    turnPenaltyCount: next.turnPenaltyCount + 1,
    turnScore: next.turnScore - 1,
    scores: { ...next.scores, [unitId]: (next.scores[unitId] ?? 0) - 1 },
    roundScores: next.roundScores.map((round, index) =>
      index === roundIdx
        ? { ...round, [unitId]: (round[unitId] ?? 0) - 1 }
        : { ...round },
    ),
    currentEntry: null,
  }
  const { state: afterOutcome, boundary } = resolveEntryOutcome(next, now)
  next = afterOutcome
  const seq = bumpSeq(next)
  next = { ...next, seq }

  if (boundary === 'continue') {
    return ok(
      next,
      [
        {
          seq,
          type: 'entryPenalized',
          payload: {
            scores: next.scores,
            hatSize: next.hat.length,
            turnScore: next.turnScore,
            turn: scopedTurnWire(next, next.describerId),
            ...(next.currentEntry
              ? { entry: entryWire(next.currentEntry) }
              : {}),
          },
        },
      ],
      now,
    )
  }

  if (boundary === 'turnEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'turnEnded',
          payload: {
            reason: 'hatExhausted',
            scores: next.scores,
            hatSize: next.hat.length,
            turn: scopedTurnWire(next, next.describerId),
          },
        },
      ],
      now,
    )
  }

  if (boundary === 'roundEnded') {
    return ok(
      next,
      [
        {
          seq,
          type: 'roundEnded',
          payload: {
            round: state.round,
            roundScores: next.roundScores.map((round) => ({ ...round })),
            intermissionDeadline: next.intermissionUntil ?? 0,
          },
        },
      ],
      now,
    )
  }

  return ok(
    next,
    [
      {
        seq,
        type: 'stageChanged',
        payload: {
          stage: 'finished',
          scoreboard: scoreboardWire(next),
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
    turnRecap: null,
    recapDeadline: null,
    turnPenaltyCount: 0,
    turnScore: 0,
  }
}

export { engineToGameView }
