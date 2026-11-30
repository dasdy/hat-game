import type { Stroke, StrokePoint } from '../drawing/types'
import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import { logConnection } from '../observability'
import { CanvasSync, type CanvasView } from './canvasSync'
import {
  activatePlayer,
  addPlayer,
  addTeam,
  assignTeam,
  confirmTurnRecap,
  gotIt,
  lockRoster,
  rematch,
  penalty,
  pickTeam,
  recordStrokeBaselineSample,
  removePlayer,
  removeTeam,
  renamePlayer,
  renameTeam,
  reviseTurnOutcome,
  sendCommand as dispatchCommand,
  resetAssignments,
  setPlayFormat,
  shuffleAssignments,
  startNextRound,
  startPlay,
  startTurn,
  strokeClear,
  strokeEnd,
  strokeFill,
  strokePoints,
  strokeStart,
  strokeUndo,
  submitEntry,
  editEntry,
  removeEntry,
  updateSettings,
  type ConnectionCommandContext,
} from './connectionCommands'
import { parseEnvelope } from './envelopeValidator'
import {
  foldDelta,
  foldOptimisticEdit,
  foldOptimisticRemove,
  foldOptimisticSubmit,
  foldPlayerRemoved,
  foldRevertActivation,
  foldSeatsReclaimed,
  foldSnapshot,
  foldWelcome,
  reconcileSubmittedEntry,
} from './foldGameEvent'
import {
  buildJoinCommand,
  buildReclaimCommand,
  clearGameCredentials,
  persistActivePlayer,
  persistSeatsReclaimed,
  persistWelcome,
  removePlayerSeat,
} from './gamePersistence'
import { GameWebSocket } from './gameWebSocket'
import { writeNickname } from '../storage'
import { emptyGameView, reconcileHost, type GameView } from './gameView'
import type {
  Command,
  Envelope,
  EntrySubmittedPayload,
  ErrorPayload,
  PlayerRemovedPayload,
  ReviseTurnOutcomePayload,
  Snapshot,
  StrokeClearedPayload,
  StrokeEndedPayload,
  StrokeFilledPayload,
  StrokePointsPayload,
  StrokeStartedPayload,
  StrokeUndonePayload,
  WelcomePayload,
  SeatsReclaimedPayload,
  UpdateSettingsPayload,
  PlayFormat,
} from './protocol'

export type { LobbyStartBlockReason } from './gameView'
export {
  allPlayersSubmitted,
  canHostCommands,
  lobbyStartBlockReason,
  rosterSubmissionProgress,
} from './gameView'
export type { GameActions } from './gameActions'
export { bindGameActions } from './gameActions'
export type { CanvasView } from './canvasSync'

export type EndedReason = 'reaped' | 'connectionLost'

export interface ConnectionHandlers {
  onState: (view: GameView) => void
  onError: (code: string) => void
  onEnded: (reason: EndedReason) => void
  onClosed: () => void
  /** This seat was reclaimed by another tab of the same browser (issue 19): stop and offer takeover. */
  onSuperseded: () => void
  /** The Host removed this client from the lobby (issue 84): stop reconnect and leave. */
  onKicked: () => void
  /** The live Drawing canvas changed (issue 11); separate from onState to keep stroke churn cheap. */
  onCanvas: (canvas: CanvasView) => void
  /** Dev-only stroke traffic counters (issue 36). */
  onStrokeTraffic?: (snapshot: StrokeTrafficSnapshot) => void
}

const ACTIVATE_REJECTION_CODES = new Set(['NOT_HANDOFF_SAFE', 'NOT_YOUR_SEAT'])

// How long an optimistic activation may stay unconfirmed before we revert it. Success arrives as a
// scoped snapshot and failure as an error code; this backstops the third case — a network stall
// where neither ever comes — so the optimistic youId can't orphan indefinitely (issue 63).
const ACTIVATION_TIMEOUT_MS = 5000

// Server error codes from an Entry mutation. On any of these the optimistic Submission state may
// have diverged from server truth, so the connection resyncs authoritatively via a resnapshot
// rather than attempting a fragile per-op rollback (issue 81).
const ENTRY_ERROR_CODES = new Set([
  'ENTRY_LIMIT',
  'ENTRY_INVALID',
  'ENTRY_NOT_FOUND',
])

// How long an optimistic submit may stay unreconciled before we resync. The echo normally lands in
// a round-trip; this backstops a dropped echo that opened no sequence gap (e.g. the last-listener
// seq-counter reset), so a pending Entry can't linger forever (issue 81).
const OPTIMISTIC_SUBMIT_TIMEOUT_MS = 5000

/**
 * GameConnection owns a single WebSocket to one Game. It folds the scoped snapshot and the
 * sequence-numbered event stream into a local GameView, detects gaps via the per-Game sequence
 * number, and re-requests a snapshot on a gap (ADR 0002). The server is the source of truth;
 * this class never asserts state, only folds what the server sends.
 */
export class GameConnection {
  private lastSeq = 0
  private snapshotRequested = false
  private clockOffsetMs = 0
  private view: GameView = emptyGameView
  private pendingActivation: { previousYouId: string | null } | null = null
  private activationTimeout: ReturnType<typeof setTimeout> | null = null
  // FIFO queue of optimistic submits awaiting their server echo (issue 81). Each holds the temp id
  // and the submitted text so an incoming `entrySubmitted` can be matched and the temp id rewritten
  // to the server-assigned one, plus a timeout backstop for a dropped echo.
  private pendingSubmits: {
    tempId: string
    text: string
    timeout: ReturnType<typeof setTimeout>
  }[] = []
  private readonly gameId: string
  private readonly nickname: string
  private readonly handlers: ConnectionHandlers
  private readonly ws: GameWebSocket
  private readonly canvas: CanvasSync
  private readonly commandCtx: ConnectionCommandContext

  constructor(gameId: string, nickname: string, handlers: ConnectionHandlers) {
    this.gameId = gameId
    this.nickname = nickname
    this.handlers = handlers
    this.canvas = new CanvasSync({
      onCanvas: handlers.onCanvas,
      onStrokeTraffic: handlers.onStrokeTraffic,
    })
    this.commandCtx = {
      gameId,
      send: (command) => this.send(command),
      getView: () => this.view,
      setView: (view) => {
        this.view = view
      },
      emit: () => {
        this.emit()
      },
      setPendingActivation: (value) => {
        this.setPendingActivation(value)
      },
      canvas: this.canvas,
    }
    this.ws = new GameWebSocket(gameId, {
      onOpen: (send) => {
        this.onSocketOpen(send)
      },
      onMessage: (data) => {
        this.handleMessage(data)
      },
      onClose: () => {
        this.handlers.onClosed()
      },
      onReconnectGiveUp: () => {
        this.handlers.onEnded('connectionLost')
      },
    })
  }

  connect(): void {
    this.ws.connect()
  }

  retryConnection(): void {
    this.ws.retryNow()
  }

  close(): void {
    this.setPendingActivation(null)
    this.clearPendingSubmits()
    this.ws.close()
  }

  pickTeam(teamId: string): boolean {
    return pickTeam(this.commandCtx, teamId)
  }

  assignTeam(playerId: string, teamId: string): boolean {
    return assignTeam(this.commandCtx, playerId, teamId)
  }

  renameTeam(teamId: string, name: string): boolean {
    return renameTeam(this.commandCtx, teamId, name)
  }

  renamePlayer(playerId: string, name: string): boolean {
    // Renaming your own seat updates the saved nickname so a later rejoin
    // pre-fills the corrected name (the roster update itself arrives via the event).
    if (playerId === this.view.youId) {
      writeNickname(name)
    }
    return renamePlayer(this.commandCtx, playerId, name)
  }

  addTeam(name?: string): boolean {
    return addTeam(this.commandCtx, name)
  }

  removeTeam(teamId: string): boolean {
    return removeTeam(this.commandCtx, teamId)
  }

  updateSettings(payload: UpdateSettingsPayload): boolean {
    return updateSettings(this.commandCtx, payload)
  }

  setPlayFormat(playFormat: PlayFormat): boolean {
    return setPlayFormat(this.commandCtx, playFormat)
  }

  resetAssignments(): boolean {
    return resetAssignments(this.commandCtx)
  }

  shuffleAssignments(): boolean {
    return shuffleAssignments(this.commandCtx)
  }

  lockRoster(): boolean {
    return lockRoster(this.commandCtx)
  }

  rematch(): boolean {
    return rematch(this.commandCtx)
  }

  // Entry mutations apply optimistically so the list updates instantly; the server's sequenced echo
  // is still the source of truth and reconciles (idempotently) when it folds in (issue 81).

  submitEntry(text: string): boolean {
    const tempId = `optimistic:${crypto.randomUUID()}`
    this.view = foldOptimisticSubmit(this.view, tempId, text)
    this.emit()
    const sent = submitEntry(this.commandCtx, text)
    if (!sent) {
      // Socket wasn't open — undo the optimistic add so the list matches reality.
      this.view = foldOptimisticRemove(this.view, tempId)
      this.emit()
      return false
    }
    const timeout = setTimeout(() => {
      this.dropPendingSubmit(tempId)
      this.requestResnapshot('submit-timeout')
    }, OPTIMISTIC_SUBMIT_TIMEOUT_MS)
    this.pendingSubmits.push({ tempId, text, timeout })
    return true
  }

  editEntry(id: string, text: string): boolean {
    this.view = foldOptimisticEdit(this.view, id, text)
    this.emit()
    return editEntry(this.commandCtx, id, text)
  }

  removeEntry(id: string): boolean {
    this.view = foldOptimisticRemove(this.view, id)
    this.emit()
    return removeEntry(this.commandCtx, id)
  }

  startPlay(): boolean {
    return startPlay(this.commandCtx)
  }

  startNextRound(): boolean {
    return startNextRound(this.commandCtx)
  }

  startTurn(): boolean {
    return startTurn(this.commandCtx)
  }

  gotIt(guesserId?: string): boolean {
    return gotIt(this.commandCtx, guesserId)
  }

  penalty(): boolean {
    return penalty(this.commandCtx)
  }

  confirmTurnRecap(): boolean {
    return confirmTurnRecap(this.commandCtx)
  }

  reviseTurnOutcome(revisions: ReviseTurnOutcomePayload['revisions']): boolean {
    return reviseTurnOutcome(this.commandCtx, revisions)
  }

  strokeStart(stroke: Stroke): boolean {
    if (!this.ws.isOpen()) {
      return false
    }
    strokeStart(this.commandCtx, stroke)
    return true
  }

  strokePoints(strokeId: string, points: StrokePoint[]): boolean {
    if (!this.ws.isOpen()) {
      return false
    }
    strokePoints(this.commandCtx, strokeId, points)
    return true
  }

  recordStrokeBaselineSample(strokeId: string, point: StrokePoint): boolean {
    recordStrokeBaselineSample(this.commandCtx, strokeId, point)
    return true
  }

  strokeEnd(stroke: Stroke): boolean {
    if (!this.ws.isOpen()) {
      return false
    }
    strokeEnd(this.commandCtx, stroke)
    return true
  }

  strokeFill(stroke: Stroke): boolean {
    if (!this.ws.isOpen()) {
      return false
    }
    strokeFill(this.commandCtx, stroke)
    return true
  }

  strokeUndo(): boolean {
    if (!this.ws.isOpen()) {
      return false
    }
    strokeUndo(this.commandCtx)
    return true
  }

  strokeClear(): boolean {
    if (!this.ws.isOpen()) {
      return false
    }
    strokeClear(this.commandCtx)
    return true
  }

  addPlayer(nickname: string): boolean {
    return addPlayer(this.commandCtx, nickname)
  }

  removePlayer(playerId: string): boolean {
    return removePlayer(this.commandCtx, playerId)
  }

  activatePlayer(playerId: string): boolean {
    return activatePlayer(this.commandCtx, playerId)
  }

  sendCommand(command: Command): boolean {
    return dispatchCommand(this.commandCtx, command)
  }

  private onSocketOpen(send: (cmd: Command) => boolean): void {
    const reclaim = buildReclaimCommand(this.gameId)
    if (reclaim) {
      send(reclaim)
      return
    }
    send(buildJoinCommand(this.gameId, this.nickname))
  }

  /** Returns false when the socket is not open — the command was not sent. */
  private send(command: Command): boolean {
    return this.ws.send(command)
  }

  private handleMessage(data: string): void {
    const env = parseEnvelope(data)
    if (!env) {
      return
    }
    if (typeof env.serverTime === 'number') {
      // Re-derive the clock offset from every frame so it tracks slow drift over a long game.
      this.clockOffsetMs = env.serverTime - Date.now()
    }
    switch (env.type) {
      case 'snapshot':
        this.setPendingActivation(null)
        this.applySnapshot(env)
        if (this.view.youId) {
          this.ws.resetReconnect()
        }
        break
      case 'welcome':
        this.applyWelcome(env.payload as WelcomePayload)
        break
      case 'seatsReclaimed':
        this.applySeatsReclaimed(env.payload as SeatsReclaimedPayload)
        break
      case 'error': {
        const code = (env.payload as ErrorPayload).code
        if (code === 'SUPERSEDED') {
          this.ws.stopReconnect()
          this.handlers.onSuperseded()
          break
        }
        if (code === 'KICKED') {
          this.ws.stopReconnect()
          clearGameCredentials(this.gameId)
          this.handlers.onKicked()
          break
        }
        if (ACTIVATE_REJECTION_CODES.has(code)) {
          this.revertPendingActivation()
        }
        if (ENTRY_ERROR_CODES.has(code)) {
          // An optimistic Entry mutation was rejected; resync to server truth (issue 81).
          this.clearPendingSubmits()
          this.requestResnapshot('entry-error')
        }
        this.handlers.onError(code)
        break
      }
      case 'playerJoined':
      case 'playerRemoved':
      case 'playerDisconnected':
      case 'hostChanged':
      case 'teamAdded':
      case 'teamRemoved':
      case 'teamRenamed':
      case 'playerTeamChanged':
      case 'playerRenamed':
      case 'settingsChanged':
      case 'stageChanged':
      case 'entrySubmitted':
      case 'entryEdited':
      case 'entryRemoved':
      case 'turnStarted':
      case 'entryGuessed':
      case 'entryPenalized':
      case 'turnEnded':
      case 'turnRecap':
      case 'turnRecapRevised':
      case 'turnRecapConfirmed':
      case 'roundEnded':
      case 'roundStarted':
        this.applyDelta(env)
        break
      case 'strokeStarted':
      case 'strokePoints':
      case 'strokeEnded':
      case 'strokeFilled':
      case 'strokeUndone':
      case 'strokeCleared':
        this.applyStrokeEvent(env)
        break
      case 'gameEnded':
        this.ws.stopReconnect()
        logConnection('game_ended', { gameId: this.gameId })
        this.handlers.onEnded('reaped')
        break
    }
  }

  private applyStrokeEvent(env: Envelope): void {
    switch (env.type) {
      case 'strokeStarted':
        this.canvas.applyStrokeStarted(env.payload as StrokeStartedPayload)
        break
      case 'strokePoints':
        this.canvas.applyStrokePoints(env.payload as StrokePointsPayload)
        break
      case 'strokeEnded':
        this.canvas.applyStrokeEnded(env.payload as StrokeEndedPayload)
        break
      case 'strokeFilled':
        this.canvas.applyStrokeFilled(env.payload as StrokeFilledPayload)
        break
      case 'strokeUndone':
        this.canvas.applyStrokeUndone(env.payload as StrokeUndonePayload)
        break
      case 'strokeCleared':
        this.canvas.applyStrokeCleared(
          env.payload as StrokeClearedPayload | undefined,
        )
        break
    }
  }

  private applySnapshot(env: Envelope): void {
    const snapshot = env.payload as Snapshot
    this.lastSeq = env.seq
    this.snapshotRequested = false
    // The snapshot is authoritative for myEntries, so any in-flight optimistic submits are now
    // resolved by server truth; drop their pending tracking (issue 81).
    this.clearPendingSubmits()
    this.view = foldSnapshot(this.view, snapshot)
    this.canvas.loadSnapshot(snapshot.strokes ?? [], snapshot.canvasGen)
    this.emit()
  }

  private applyWelcome(payload: WelcomePayload): void {
    this.ws.resetReconnect()
    persistWelcome(this.gameId, payload)
    this.view = foldWelcome(this.view, payload)
    this.emit()
  }

  private applySeatsReclaimed(payload: SeatsReclaimedPayload): void {
    if (payload.bound.length === 0) {
      this.send(buildJoinCommand(this.gameId, this.nickname))
      return
    }
    this.ws.resetReconnect()
    persistSeatsReclaimed(this.gameId, payload)
    this.view = foldSeatsReclaimed(this.view, payload)
    this.emit()
  }

  // Sets the pending-activation state and (re)arms or clears its timeout backstop in lockstep, so a
  // stalled activation can't leave the optimistic youId stuck (issue 63). All writes to
  // pendingActivation go through here.
  private setPendingActivation(
    value: { previousYouId: string | null } | null,
  ): void {
    if (this.activationTimeout !== null) {
      clearTimeout(this.activationTimeout)
      this.activationTimeout = null
    }
    this.pendingActivation = value
    if (value) {
      this.activationTimeout = setTimeout(() => {
        this.activationTimeout = null
        logConnection('activate_timeout', { gameId: this.gameId })
        this.revertPendingActivation()
      }, ACTIVATION_TIMEOUT_MS)
    }
  }

  private revertPendingActivation(): void {
    const pending = this.pendingActivation
    if (!pending) {
      return
    }
    this.setPendingActivation(null)
    const { previousYouId } = pending
    if (previousYouId) {
      persistActivePlayer(this.gameId, previousYouId)
    }
    this.view = foldRevertActivation(this.view, previousYouId)
    this.emit()
  }

  // Match an incoming own `entrySubmitted` to the oldest optimistic submit of the same text (FIFO,
  // since echoes preserve submission order) and rewrite its temp id to the server id. No match —
  // e.g. an Entry submitted from another seat, or already reconciled — leaves it to the normal
  // dedup-append fold (issue 81).
  private reconcileOwnSubmit(payload: EntrySubmittedPayload): void {
    if (payload.playerId !== this.view.youId || !payload.entry) {
      return
    }
    const entry = payload.entry
    const index = this.pendingSubmits.findIndex((p) => p.text === entry.text)
    if (index < 0) {
      return
    }
    const [pending] = this.pendingSubmits.splice(index, 1)
    clearTimeout(pending.timeout)
    this.view = reconcileSubmittedEntry(this.view, pending.tempId, entry)
  }

  private dropPendingSubmit(tempId: string): void {
    const index = this.pendingSubmits.findIndex((p) => p.tempId === tempId)
    if (index < 0) {
      return
    }
    clearTimeout(this.pendingSubmits[index].timeout)
    this.pendingSubmits.splice(index, 1)
  }

  private clearPendingSubmits(): void {
    for (const pending of this.pendingSubmits) {
      clearTimeout(pending.timeout)
    }
    this.pendingSubmits = []
  }

  // Ask the server for a fresh scoped snapshot to resync authoritatively, deduped by the same
  // snapshotRequested guard as gap recovery so concurrent triggers send only one request.
  private requestResnapshot(reason: string): void {
    if (this.snapshotRequested) {
      return
    }
    this.snapshotRequested = true
    logConnection('resnapshot', { gameId: this.gameId, reason })
    this.send({ type: 'requestSnapshot' })
  }

  private applyDelta(env: Envelope): void {
    const expected = this.lastSeq + 1
    if (env.seq < expected) {
      return
    }
    if (env.seq > expected) {
      logConnection('gap', {
        gameId: this.gameId,
        expected,
        received: env.seq,
      })
      this.requestResnapshot('gap')
      return
    }
    this.lastSeq = env.seq
    if (env.type === 'playerRemoved') {
      const payload = env.payload as PlayerRemovedPayload
      const previousYouId = this.view.youId
      if (this.view.seatedPlayerIds.includes(payload.playerId)) {
        removePlayerSeat(this.gameId, payload.playerId)
      }
      this.view = reconcileHost(foldPlayerRemoved(this.view, payload))
      if (this.view.youId && this.view.youId !== previousYouId) {
        persistActivePlayer(this.gameId, this.view.youId)
      }
      this.emit()
      return
    }
    if (env.type === 'entrySubmitted') {
      // Rewrite the matching optimistic temp id to the server id before folding, so the echo's
      // dedup sees the real Entry already present and doesn't append a duplicate (issue 81).
      this.reconcileOwnSubmit(env.payload as EntrySubmittedPayload)
    }
    const result = foldDelta(this.view, env)
    if (result.kind === 'ignored') {
      return
    }
    this.view = result.view
    if (result.needsSubmissionResnapshot) {
      this.requestResnapshot('submission')
    }
    if (
      env.type === 'stageChanged' ||
      env.type === 'turnStarted' ||
      env.type === 'entryGuessed' ||
      env.type === 'entryPenalized' ||
      env.type === 'turnEnded' ||
      env.type === 'turnRecap' ||
      env.type === 'turnRecapConfirmed' ||
      env.type === 'roundEnded' ||
      env.type === 'roundStarted'
    ) {
      const payload = env.payload as { canvasGen?: number } | undefined
      this.canvas.clearCanvas(payload?.canvasGen)
    }
    this.emit()
  }

  private emit(): void {
    // Stamp the latest clock offset onto the emitted view so countdowns render against the
    // server clock regardless of which fold path produced this.view.
    this.handlers.onState({ ...this.view, clockOffsetMs: this.clockOffsetMs })
  }
}
