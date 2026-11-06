// Pure GameView fold for snapshot and sequenced domain events (issue 40). No DOM, WebSocket, or
// localStorage — connection and local transports own side effects and call these helpers.

import {
  emptyGameView,
  reconcileHost,
  rosterSubmissionProgress,
  type GameView,
} from './gameView'
import type {
  EntryGuessedPayload,
  EntryPenalizedPayload,
  EntrySubmittedPayload,
  EntryEditedPayload,
  EntryRemovedPayload,
  Envelope,
  HostChangedPayload,
  PlayerDisconnectedPayload,
  PlayerJoinedPayload,
  PlayerRemovedPayload,
  PlayerRenamedPayload,
  PlayerTeamChangedPayload,
  RoundEndedPayload,
  RoundStartedPayload,
  SeatsReclaimedPayload,
  SettingsChangedPayload,
  Snapshot,
  StageChangedPayload,
  TeamAddedPayload,
  TeamRemovedPayload,
  TeamRenamedPayload,
  TurnEndedPayload,
  TurnRecapPayload,
  TurnRecapConfirmedPayload,
  TurnStartedPayload,
  WelcomePayload,
} from './protocol'

/** Reset Turn-scoped HUD and recap fields when a Turn closes (issue 39). */
export function clearTurnScopedFields(): Pick<
  GameView,
  | 'turnPenaltyCount'
  | 'turnScore'
  | 'turnGuessed'
  | 'turnRecap'
  | 'recapDeadline'
> {
  return {
    turnPenaltyCount: 0,
    turnScore: 0,
    turnGuessed: [],
    turnRecap: null,
    recapDeadline: null,
  }
}

/** Fold a scoped snapshot into the current view (replaces roster and resyncs baseline fields). */
export function foldSnapshot(view: GameView, snapshot: Snapshot): GameView {
  return reconcileHost({
    ...view,
    joinCode: snapshot.joinCode,
    stage: snapshot.stage,
    teams: snapshot.teams,
    players: snapshot.players,
    hostId: snapshot.hostId,
    entriesPerPlayer: snapshot.entriesPerPlayer ?? 0,
    myEntries: snapshot.myEntries ?? [],
    submissionProgress: snapshot.submissionProgress ?? null,
    hatSize: snapshot.hatSize ?? 0,
    round: snapshot.round ?? 0,
    scores: snapshot.scores ?? {},
    turn: snapshot.turn ?? null,
    turnPenaltyCount: 0,
    turnScore: snapshot.turnScore ?? 0,
    turnGuessed: snapshot.turnGuessed ?? [],
    turnRecap: snapshot.turnRecap ?? null,
    recapDeadline:
      snapshot.recapDeadline ?? snapshot.turn?.recapDeadline ?? null,
    roundScores: snapshot.roundScores ?? [],
    intermissionDeadline: snapshot.intermissionDeadline ?? null,
    turnDurationsSec: snapshot.turnDurationsSec ?? view.turnDurationsSec,
    intermissionDurationSec:
      snapshot.intermissionDurationSec ?? view.intermissionDurationSec,
    scoreboard: snapshot.scoreboard ?? null,
    stats: snapshot.stats ?? null,
    playFormat: snapshot.playFormat ?? 'teams',
    round2Mode: snapshot.round2Mode ?? 'drawing',
    penaltyMode: snapshot.penaltyMode ?? 'easy',
  })
}

/** Private welcome ack: record seat binding and initial Active Player. */
export function foldWelcome(view: GameView, payload: WelcomePayload): GameView {
  const seated = view.seatedPlayerIds.includes(payload.playerId)
    ? view.seatedPlayerIds
    : [...view.seatedPlayerIds, payload.playerId]
  const isFirstSeat = view.youId === null
  return {
    ...view,
    seatedPlayerIds: seated,
    youId: isFirstSeat ? payload.playerId : view.youId,
  }
}

/** Multi-seat reclaim on reconnect (issue 10). */
export function foldSeatsReclaimed(
  view: GameView,
  payload: SeatsReclaimedPayload,
): GameView {
  const seated = payload.bound.map((seat) => seat.playerId)
  const active = payload.activePlayerId || seated[0] || null
  return {
    ...view,
    youId: active,
    seatedPlayerIds: seated,
  }
}

/** Revert an optimistic activatePlayer when the server rejects the switch. */
export function foldRevertActivation(
  view: GameView,
  previousYouId: string | null,
): GameView {
  return { ...view, youId: previousYouId }
}

/** Optimistic Active Player switch before server ack (issue 10). */
export function foldOptimisticActivation(
  view: GameView,
  playerId: string,
): GameView {
  return { ...view, youId: playerId }
}

export type FoldDeltaResult =
  | { kind: 'applied'; view: GameView; needsSubmissionResnapshot?: boolean }
  | { kind: 'ignored' }

const DELTA_EVENT_TYPES = new Set([
  'playerJoined',
  'playerRemoved',
  'playerDisconnected',
  'hostChanged',
  'teamAdded',
  'teamRemoved',
  'teamRenamed',
  'playerTeamChanged',
  'playerRenamed',
  'settingsChanged',
  'stageChanged',
  'entrySubmitted',
  'entryEdited',
  'entryRemoved',
  'turnStarted',
  'entryGuessed',
  'entryPenalized',
  'turnEnded',
  'turnRecap',
  'turnRecapRevised',
  'turnRecapConfirmed',
  'roundEnded',
  'roundStarted',
])

export function isFoldableDelta(type: string): boolean {
  return DELTA_EVENT_TYPES.has(type)
}

/** Fold one sequenced roster/play delta. Caller owns sequence gap detection. */
export function foldDelta(view: GameView, env: Envelope): FoldDeltaResult {
  switch (env.type) {
    case 'playerJoined':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldPlayerJoined(view, env.payload as PlayerJoinedPayload),
        ),
      }
    case 'playerRemoved':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldPlayerRemoved(view, env.payload as PlayerRemovedPayload),
        ),
      }
    case 'playerDisconnected':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldPlayerDisconnected(
            view,
            env.payload as PlayerDisconnectedPayload,
          ),
        ),
      }
    case 'hostChanged':
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          hostId: (env.payload as HostChangedPayload).hostId,
        }),
      }
    case 'teamAdded':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldTeamAdded(view, env.payload as TeamAddedPayload),
        ),
      }
    case 'teamRemoved':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldTeamRemoved(view, env.payload as TeamRemovedPayload),
        ),
      }
    case 'teamRenamed':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldTeamRenamed(view, env.payload as TeamRenamedPayload),
        ),
      }
    case 'playerTeamChanged':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldPlayerTeamChanged(view, env.payload as PlayerTeamChangedPayload),
        ),
      }
    case 'playerRenamed':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldPlayerRenamed(view, env.payload as PlayerRenamedPayload),
        ),
      }
    case 'settingsChanged': {
      const payload = env.payload as SettingsChangedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          entriesPerPlayer: payload.entriesPerPlayer,
          turnDurationsSec: payload.turnDurationsSec,
          playFormat: payload.playFormat,
          round2Mode: payload.round2Mode,
          penaltyMode: payload.penaltyMode,
        }),
      }
    }
    case 'stageChanged':
      return foldStageChanged(view, env.payload as StageChangedPayload)
    case 'entrySubmitted':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldEntrySubmitted(view, env.payload as EntrySubmittedPayload),
        ),
      }
    case 'entryEdited':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldEntryEdited(view, env.payload as EntryEditedPayload),
        ),
      }
    case 'entryRemoved':
      return {
        kind: 'applied',
        view: reconcileHost(
          foldEntryRemoved(view, env.payload as EntryRemovedPayload),
        ),
      }
    case 'turnStarted': {
      const payload = env.payload as TurnStartedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          turn: payload.turn,
          hatSize: payload.hatSize,
          turnPenaltyCount: 0,
          turnScore: payload.turnScore,
          turnGuessed: [],
        }),
      }
    }
    case 'entryGuessed': {
      const payload = env.payload as EntryGuessedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          turn: payload.turn,
          hatSize: payload.hatSize,
          scores: payload.scores,
          turnScore: payload.turnScore,
          // Append the just-guessed (already revealed) Entry text (issue 73, ADR 0002).
          turnGuessed: payload.guessedText
            ? [...(view.turnGuessed ?? []), payload.guessedText]
            : view.turnGuessed,
        }),
      }
    }
    case 'entryPenalized': {
      const payload = env.payload as EntryPenalizedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          turn: payload.turn,
          hatSize: payload.hatSize,
          scores: payload.scores,
          turnPenaltyCount: (view.turnPenaltyCount ?? 0) + 1,
          turnScore: payload.turnScore,
        }),
      }
    }
    case 'turnEnded': {
      const payload = env.payload as TurnEndedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          turn: payload.turn,
          hatSize: payload.hatSize,
          scores: payload.scores,
          ...clearTurnScopedFields(),
        }),
      }
    }
    case 'turnRecap':
    case 'turnRecapRevised': {
      const payload = env.payload as TurnRecapPayload
      return {
        kind: 'applied',
        view: reconcileHost(foldTurnRecap(view, payload)),
      }
    }
    case 'turnRecapConfirmed': {
      const payload = env.payload as TurnRecapConfirmedPayload
      // When the confirmed Turn also ends a Round or the Game, the same event carries the
      // intermission/finish state so the client lands there directly — without flashing the next
      // Describer's awaitingStart handoff (a shared-device glitch). The follow-up
      // roundEnded/stageChanged events are then idempotent.
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          stage: payload.stage ?? view.stage,
          turn: payload.turn,
          hatSize: payload.hatSize,
          scores: payload.scores,
          ...clearTurnScopedFields(),
          round: payload.round ?? view.round,
          roundScores: payload.roundScores ?? view.roundScores,
          intermissionDeadline:
            payload.intermissionDeadline ?? view.intermissionDeadline,
          scoreboard: payload.scoreboard ?? view.scoreboard,
          stats: payload.stats ?? view.stats,
        }),
      }
    }
    case 'roundEnded': {
      const payload = env.payload as RoundEndedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          turn: null,
          scores: payload.scores,
          roundScores: payload.roundScores,
          intermissionDeadline: payload.intermissionDeadline,
          ...clearTurnScopedFields(),
        }),
      }
    }
    case 'roundStarted': {
      const payload = env.payload as RoundStartedPayload
      return {
        kind: 'applied',
        view: reconcileHost({
          ...view,
          round: payload.round,
          hatSize: payload.hatSize,
          scores: payload.scores,
          turn: payload.turn,
          intermissionDeadline: null,
          turnPenaltyCount: 0,
          turnScore: 0,
          turnGuessed: [],
        }),
      }
    }
    default:
      return { kind: 'ignored' }
  }
}

function foldPlayerJoined(
  view: GameView,
  payload: PlayerJoinedPayload,
): GameView {
  const exists = view.players.some((player) => player.id === payload.player.id)
  const players = exists
    ? view.players.map((player) =>
        player.id === payload.player.id ? payload.player : player,
      )
    : [...view.players, payload.player]
  return { ...view, players, hostId: payload.hostId }
}

function foldPlayerDisconnected(
  view: GameView,
  payload: PlayerDisconnectedPayload,
): GameView {
  return {
    ...view,
    players: view.players.map((player) =>
      player.id === payload.playerId ? { ...player, connected: false } : player,
    ),
  }
}

export function foldPlayerRemoved(
  view: GameView,
  payload: PlayerRemovedPayload,
): GameView {
  const { playerId } = payload
  const seated = view.seatedPlayerIds.filter((id) => id !== playerId)
  let youId = view.youId
  if (youId === playerId) {
    youId = seated.includes(view.hostId) ? view.hostId : (seated[0] ?? null)
  }
  return {
    ...view,
    players: view.players.filter((player) => player.id !== playerId),
    seatedPlayerIds: seated,
    youId,
  }
}

function foldTeamAdded(view: GameView, payload: TeamAddedPayload): GameView {
  if (view.teams.some((team) => team.id === payload.team.id)) {
    return view
  }
  return { ...view, teams: [...view.teams, payload.team] }
}

function foldTeamRemoved(
  view: GameView,
  payload: TeamRemovedPayload,
): GameView {
  return {
    ...view,
    teams: view.teams.filter((team) => team.id !== payload.teamId),
    players: view.players.map((player) =>
      player.teamId === payload.teamId ? { ...player, teamId: '' } : player,
    ),
  }
}

function foldTeamRenamed(
  view: GameView,
  payload: TeamRenamedPayload,
): GameView {
  return {
    ...view,
    teams: view.teams.map((team) =>
      team.id === payload.teamId ? { ...team, name: payload.name } : team,
    ),
  }
}

function foldPlayerRenamed(
  view: GameView,
  payload: PlayerRenamedPayload,
): GameView {
  return {
    ...view,
    players: view.players.map((player) =>
      player.id === payload.playerId
        ? { ...player, nickname: payload.nickname }
        : player,
    ),
  }
}

function foldPlayerTeamChanged(
  view: GameView,
  payload: PlayerTeamChangedPayload,
): GameView {
  return {
    ...view,
    players: view.players.map((player) =>
      player.id === payload.playerId
        ? { ...player, teamId: payload.teamId }
        : player,
    ),
  }
}

function foldStageChanged(
  view: GameView,
  payload: StageChangedPayload,
): FoldDeltaResult {
  const finished = payload.stage === 'finished'
  const enteringSubmission = payload.stage === 'submission'
  const next: GameView = {
    ...view,
    stage: payload.stage,
    hatSize: payload.hatSize ?? view.hatSize,
    entriesPerPlayer: payload.entriesPerPlayer ?? view.entriesPerPlayer,
    submissionProgress: enteringSubmission
      ? rosterSubmissionProgress(view.players, view.submissionProgress)
      : null,
    myEntries: payload.stage === 'play' ? [] : view.myEntries,
    round: payload.round ?? view.round,
    scores: payload.scores ?? view.scores,
    turn: finished ? null : (payload.turn ?? view.turn),
    intermissionDeadline: finished ? null : view.intermissionDeadline,
    scoreboard: payload.scoreboard ?? view.scoreboard,
    stats: payload.stats ?? view.stats,
  }
  const needsSubmissionResnapshot =
    enteringSubmission && !view.submissionProgress
  return {
    kind: 'applied',
    view: reconcileHost(next),
    needsSubmissionResnapshot,
  }
}

function foldEntrySubmitted(
  view: GameView,
  payload: EntrySubmittedPayload,
): GameView {
  let next = view
  if (payload.entry && payload.playerId === view.youId) {
    const entry = payload.entry
    const exists = view.myEntries.some((existing) => existing.id === entry.id)
    const myEntries = exists ? view.myEntries : [...view.myEntries, entry]
    next = { ...next, myEntries }
  }
  if (view.stage !== 'submission') {
    return next
  }
  const base = rosterSubmissionProgress(view.players, next.submissionProgress)
  const players = base.players.map((player) =>
    player.playerId === payload.playerId
      ? { ...player, count: payload.count, done: payload.done }
      : player,
  )
  const doneCount = players.filter((player) => player.done).length
  return {
    ...next,
    submissionProgress: {
      players,
      doneCount,
      totalPlayers: view.players.length,
    },
  }
}

/** Recompute the roster submission-progress row for one author from an edit/remove payload. */
function foldSubmissionProgressRow(
  view: GameView,
  next: GameView,
  playerId: string,
  count: number,
  done: boolean,
): GameView {
  if (view.stage !== 'submission') {
    return next
  }
  const base = rosterSubmissionProgress(view.players, next.submissionProgress)
  const players = base.players.map((player) =>
    player.playerId === playerId ? { ...player, count, done } : player,
  )
  const doneCount = players.filter((player) => player.done).length
  return {
    ...next,
    submissionProgress: {
      players,
      doneCount,
      totalPlayers: view.players.length,
    },
  }
}

function foldEntryEdited(
  view: GameView,
  payload: EntryEditedPayload,
): GameView {
  let next = view
  if (payload.entry && payload.playerId === view.youId) {
    const entry = payload.entry
    const myEntries = view.myEntries.map((existing) =>
      existing.id === entry.id ? entry : existing,
    )
    next = { ...next, myEntries }
  }
  return foldSubmissionProgressRow(
    view,
    next,
    payload.playerId,
    payload.count,
    payload.done,
  )
}

function foldEntryRemoved(
  view: GameView,
  payload: EntryRemovedPayload,
): GameView {
  let next = view
  if (payload.playerId === view.youId) {
    const myEntries = view.myEntries.filter(
      (existing) => existing.id !== payload.id,
    )
    next = { ...next, myEntries }
  }
  return foldSubmissionProgressRow(
    view,
    next,
    payload.playerId,
    payload.count,
    payload.done,
  )
}

// --- Optimistic Submission mutations (issue 81, Online transport only) ---
// The connection applies these before the server echo so add/edit/delete land instantly; the
// idempotent echo folds above (dedup/map/filter by id) then reconcile against server truth.

/** Recompute the author's own progress row from their optimistic Entry count. */
function foldMyProgress(view: GameView, next: GameView): GameView {
  if (view.youId === null) {
    return next
  }
  const count = next.myEntries.length
  return foldSubmissionProgressRow(
    view,
    next,
    view.youId,
    count,
    count >= view.entriesPerPlayer,
  )
}

/** Optimistically append a not-yet-confirmed Entry under a client temp id. */
export function foldOptimisticSubmit(
  view: GameView,
  tempId: string,
  text: string,
): GameView {
  if (view.youId === null) {
    return view
  }
  const myEntries = [...view.myEntries, { id: tempId, text, pending: true }]
  return foldMyProgress(view, { ...view, myEntries })
}

/** Optimistically update the text of one's own confirmed Entry. */
export function foldOptimisticEdit(
  view: GameView,
  id: string,
  text: string,
): GameView {
  const myEntries = view.myEntries.map((existing) =>
    existing.id === id ? { ...existing, text } : existing,
  )
  return { ...view, myEntries }
}

/** Optimistically remove one's own Entry. */
export function foldOptimisticRemove(view: GameView, id: string): GameView {
  if (view.youId === null || !view.myEntries.some((e) => e.id === id)) {
    return view
  }
  const myEntries = view.myEntries.filter((existing) => existing.id !== id)
  return foldMyProgress(view, { ...view, myEntries })
}

/**
 * Reconcile an optimistic submit's temp id to the server-assigned id when its `entrySubmitted`
 * echo arrives. Rewriting in place (rather than appending) lets the subsequent `foldEntrySubmitted`
 * dedup see the real id and avoid a duplicate. Returns the view unchanged if the temp id is gone.
 */
export function reconcileSubmittedEntry(
  view: GameView,
  tempId: string,
  entry: { id: string; text: string },
): GameView {
  if (!view.myEntries.some((e) => e.id === tempId)) {
    return view
  }
  const myEntries = view.myEntries.map((existing) =>
    existing.id === tempId ? { id: entry.id, text: entry.text } : existing,
  )
  return { ...view, myEntries }
}

/** Events handled outside the sequenced delta fold (strokes, welcome, snapshot). */
export const OUT_OF_BAND_FOLD_EVENTS = new Set([
  'snapshot',
  'welcome',
  'seatsReclaimed',
  'strokeStarted',
  'strokePoints',
  'strokeEnded',
  'strokeFilled',
  'strokeUndone',
  'strokeCleared',
  'error',
  'gameEnded',
])

/** Every ServerEventType that foldDelta handles (CI drift guard). */
export const FOLDED_DELTA_EVENT_TYPES = [
  'playerJoined',
  'playerRemoved',
  'playerDisconnected',
  'hostChanged',
  'teamAdded',
  'teamRemoved',
  'teamRenamed',
  'playerTeamChanged',
  'playerRenamed',
  'settingsChanged',
  'stageChanged',
  'entrySubmitted',
  'entryEdited',
  'entryRemoved',
  'turnStarted',
  'entryGuessed',
  'entryPenalized',
  'turnEnded',
  'turnRecap',
  'turnRecapRevised',
  'turnRecapConfirmed',
  'roundEnded',
  'roundStarted',
] as const

function foldTurnRecap(view: GameView, payload: TurnRecapPayload): GameView {
  return {
    ...view,
    turn: payload.turn,
    hatSize: payload.hatSize,
    scores: payload.scores,
    // Preserve the Turn's discard tally so Easy-mode recap can show "N discarded"
    // (issue 69). The count accrues via entryPenalized during play; the turnRecap
    // payload carries no discard count, so zeroing here loses it. Reset happens on
    // the next turnStarted.
    turnPenaltyCount: view.turnPenaltyCount ?? 0,
    turnScore: 0,
    // The guessed list belongs to the live Turn; recap clears it (matches turnGuessedForSnapshot,
    // which returns empty in recap). Issue 73.
    turnGuessed: [],
    turnRecap: {
      reason: payload.reason,
      turnScore: payload.turnScore,
      wordsReturning: payload.wordsReturning,
      log: payload.log,
    },
    recapDeadline: payload.recapDeadline,
  }
}

export { emptyGameView }
