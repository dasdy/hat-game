// Configuration- and Submission-stage command handlers (ADR 0006, 0007, 0008).
// Owns: roster edits (add/remove/rename players, team assignment/creation),
// lobby settings, play-format switching (ADR 0008 — clears teams on FFA),
// roster lock into Submission, entry submission, and shared-device handoff
// (activatePlayer, ADR 0007). Each mutation bumps seq and emits its event.
// No Play mechanics here — those live in playCommands.ts.

import { lobbyStartBlockReason } from '../../game/gameView'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TEAMS,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
} from '../../game/lobbyBounds'
import { isLobbyTurnDurations } from '../../game/turnDurations'
import type {
  Envelope,
  EntryWire,
  PlayFormat,
  TeamWire,
} from '../../game/protocol'
import { handoffSafe } from './flow'
import {
  err,
  guardConfiguration,
  guardFinished,
  guardSubmission,
  ok,
} from './guards'
import { nextDefaultTeamName, rematchState } from './lifecycle'
import type { EngineResult, LocalEngineState, LocalPlayer } from './types'
import { bumpSeq, randomId, type ShuffleFn } from './util'
import { engineToGameView } from './view'

export function handleAddPlayer(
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

export function handleRemovePlayer(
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

export function handleRenamePlayer(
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

export function handlePickTeam(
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

export function handleAssignTeam(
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

/** Where one Player landed after a bulk roster change (issue 96); an empty teamId is the Bench. */
export interface TeamAssignment {
  playerId: string
  teamId: string
}

export interface DealResult {
  players: LocalPlayer[]
  changed: TeamAssignment[]
}

/**
 * Re-rolls every Player onto a Team, round-robin: shuffle the Team list and the Player list
 * through the injected seam (ADR 0015 — identity by default, so the core stays deterministic and
 * tests pin a known permutation), then deal players[i] onto teams[i % teams.length]. Team sizes
 * land at floor or ceil of |P|/|T| — a spread of at most one — and shuffling the Teams as well as
 * the Players makes the |P| mod |T| oversized Teams uniformly random instead of always the ones
 * earliest in roster order.
 *
 * The returned roster keeps its original order (the lobby renders it by join order); only
 * `changed` reports the Players who actually moved, so a deal that reproduces a seat is silent.
 * Startability is deliberately not checked: lobbyStartBlockReason owns that rule.
 *
 * Mirrors Game.DealAssignments in server/domain/lifecycle.go; both are checked against the shared fixture
 * testdata/team_deal_cases.json.
 */
export function dealAssignments(
  players: LocalPlayer[],
  teams: TeamWire[],
  shuffle: ShuffleFn,
): DealResult {
  if (teams.length === 0) {
    return { players, changed: [] }
  }
  const teamIds = shuffle(teams.map((team) => team.id))
  const dealt = new Map<string, string>()
  shuffle(players).forEach((player, index) => {
    dealt.set(player.id, teamIds[index % teamIds.length])
  })
  const changed: TeamAssignment[] = []
  const nextPlayers = players.map((player) => {
    const teamId = dealt.get(player.id) ?? player.teamId
    if (teamId === player.teamId) {
      return player
    }
    changed.push({ playerId: player.id, teamId })
    return { ...player, teamId }
  })
  return { players: nextPlayers, changed }
}

// teamAssignmentEvents stamps one playerTeamChanged per moved Player onto a single seq, matching
// handleSetPlayFormat: the whole batch folds and persists atomically (ADR 0006).
function teamAssignmentEvents(
  seq: number,
  changed: TeamAssignment[],
): Envelope[] {
  return changed.map((moved) => ({
    seq,
    type: 'playerTeamChanged',
    payload: { playerId: moved.playerId, teamId: moved.teamId },
  }))
}

/** Host-only bulk clear: every Player returns to the Bench (issue 96). */
export function handleResetAssignments(
  state: LocalEngineState,
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.playFormat !== 'teams') {
    return err('NOT_TEAMS_FORMAT')
  }
  const changed: TeamAssignment[] = state.players
    .filter((player) => player.teamId !== '')
    .map((player) => ({ playerId: player.id, teamId: '' }))
  if (changed.length === 0) {
    return ok(state, [], now)
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    players: state.players.map((player) =>
      player.teamId === '' ? player : { ...player, teamId: '' },
    ),
  }
  return ok(next, teamAssignmentEvents(seq, changed), now)
}

/** Host-only bulk deal: re-rolls all Players — not just the Bench — onto Teams (issue 96). */
export function handleShuffleAssignments(
  state: LocalEngineState,
  now: number,
  shuffle: ShuffleFn,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  if (state.playFormat !== 'teams') {
    return err('NOT_TEAMS_FORMAT')
  }
  const { players, changed } = dealAssignments(
    state.players,
    state.teams,
    shuffle,
  )
  if (changed.length === 0) {
    return ok(state, [], now)
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = { ...state, seq, players }
  return ok(next, teamAssignmentEvents(seq, changed), now)
}

export function handleRenameTeam(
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

export function handleAddTeam(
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

export function handleRemoveTeam(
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

export function handleUpdateSettings(
  state: LocalEngineState,
  payload: Record<string, unknown>,
  now: number,
): EngineResult {
  const stageErr = guardConfiguration(state)
  if (stageErr) {
    return err(stageErr)
  }
  let entriesPerPlayer = state.entriesPerPlayer
  let turnDurationsSec = state.turnDurationsSec
  let round2Mode = state.round2Mode
  let penaltyMode = state.penaltyMode
  if (typeof payload.entriesPerPlayer === 'number') {
    if (
      payload.entriesPerPlayer < MIN_ENTRIES_PER_PLAYER ||
      payload.entriesPerPlayer > MAX_ENTRIES_PER_PLAYER
    ) {
      return err('SETTINGS_BOUNDS')
    }
    entriesPerPlayer = payload.entriesPerPlayer
  }
  if (payload.turnDurationsSec !== undefined) {
    if (!isLobbyTurnDurations(payload.turnDurationsSec)) {
      return err('SETTINGS_BOUNDS')
    }
    turnDurationsSec = payload.turnDurationsSec
  }
  if (typeof payload.round2Mode === 'string') {
    if (payload.round2Mode !== 'charades' && payload.round2Mode !== 'drawing') {
      return err('SETTINGS_BOUNDS')
    }
    round2Mode = payload.round2Mode
  }
  if (typeof payload.penaltyMode === 'string') {
    if (payload.penaltyMode !== 'easy' && payload.penaltyMode !== 'hard') {
      return err('SETTINGS_BOUNDS')
    }
    penaltyMode = payload.penaltyMode
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = {
    ...state,
    seq,
    entriesPerPlayer,
    turnDurationsSec,
    round2Mode,
    penaltyMode,
  }
  return ok(
    next,
    [
      {
        seq,
        type: 'settingsChanged',
        payload: {
          entriesPerPlayer,
          turnDurationsSec,
          playFormat: state.playFormat,
          round2Mode,
          penaltyMode,
        },
      },
    ],
    now,
  )
}

export function handleSetPlayFormat(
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
      turnDurationsSec: state.turnDurationsSec,
      playFormat: payload.playFormat,
      round2Mode: state.round2Mode,
      penaltyMode: state.penaltyMode,
    },
  })
  return ok(next, events, now)
}

export function handleLockRoster(
  state: LocalEngineState,
  now: number,
): EngineResult {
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

/**
 * Rematch: a Finished Game goes back to the lobby with the same roster and settings and fresh
 * Entries (rematchState). Online, the server answers with a fresh snapshot rather than an event;
 * the local view is rebuilt from state, so no event is needed here either.
 */
export function handleRematch(
  state: LocalEngineState,
  now: number,
): EngineResult {
  const stageErr = guardFinished(state)
  if (stageErr) {
    return err(stageErr)
  }
  return ok(rematchState(state, now), [], now)
}

export function handleSubmitEntry(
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

export function handleEditEntry(
  state: LocalEngineState,
  payload: { id: string; text: string },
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
  const idx = existing.findIndex((entry) => entry.id === payload.id)
  if (idx < 0) {
    return err('ENTRY_NOT_FOUND')
  }
  const entry: EntryWire = { id: payload.id, text: trimmed }
  const nextEntries = existing.slice()
  nextEntries[idx] = entry
  const count = nextEntries.length
  const done = count >= state.entriesPerPlayer
  const submissions = {
    ...state.submissions,
    [playerId]: nextEntries,
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = { ...state, seq, submissions }
  return ok(
    next,
    [
      {
        seq,
        type: 'entryEdited',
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

export function handleRemoveEntry(
  state: LocalEngineState,
  payload: { id: string },
  now: number,
): EngineResult {
  const stageErr = guardSubmission(state)
  if (stageErr) {
    return err(stageErr)
  }
  const playerId = state.activePlayerId
  const existing = state.submissions[playerId] ?? []
  const idx = existing.findIndex((entry) => entry.id === payload.id)
  if (idx < 0) {
    return err('ENTRY_NOT_FOUND')
  }
  const nextEntries = existing.slice()
  nextEntries.splice(idx, 1)
  const count = nextEntries.length
  const done = count >= state.entriesPerPlayer
  const submissions = {
    ...state.submissions,
    [playerId]: nextEntries,
  }
  const seq = bumpSeq(state)
  const next: LocalEngineState = { ...state, seq, submissions }
  return ok(
    next,
    [
      {
        seq,
        type: 'entryRemoved',
        payload: {
          playerId,
          id: payload.id,
          count,
          done,
        },
      },
    ],
    now,
  )
}

export function handleActivatePlayer(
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
