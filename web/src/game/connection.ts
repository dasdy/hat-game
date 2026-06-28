import type { Stroke, StrokePoint } from '../drawing/types'
import { STROKE_COMPRESSION_ENABLED } from '../drawing/constants'
import { estimateStrokePointsPayloadBytes } from '../drawing/strokeCompression'
import {
  emptyStrokeTrafficSnapshot,
  type StrokeTrafficSnapshot,
} from '../drawing/strokeTraffic'
import { logConnection, logStrokeTraffic } from '../observability'
import {
  foldDelta,
  foldOptimisticActivation,
  foldPlayerRemoved,
  foldRevertActivation,
  foldSeatsReclaimed,
  foldSnapshot,
  foldWelcome,
} from './foldGameEvent'
import { emptyGameView, reconcileHost, type GameView } from './gameView'
import {
  readOrCreateClientKey,
  readSeatTokens,
  removeSeatToken,
  writeActivePlayerId,
  writeSeatToken,
} from '../storage'
import type {
  ActivatePlayerPayload,
  AddPlayerPayload,
  AddTeamPayload,
  AssignTeamPayload,
  Command,
  Envelope,
  ErrorPayload,
  GotItPayload,
  JoinPayload,
  PickTeamPayload,
  PlayFormat,
  ReviseTurnOutcomePayload,
  PlayerRemovedPayload,
  ReclaimSeatsPayload,
  RemoveTeamPayload,
  RemovePlayerPayload,
  RenameTeamPayload,
  SeatsReclaimedPayload,
  SetPlayFormatPayload,
  Snapshot,
  StrokeEndedPayload,
  StrokeFilledPayload,
  StrokeFillPayload,
  StrokePointsPayload,
  StrokeStartedPayload,
  StrokeStartPayload,
  StrokeUndonePayload,
  SubmitEntryPayload,
  UpdateSettingsPayload,
  WelcomePayload,
} from './protocol'

export type { GameView, LobbyStartBlockReason } from './gameView'
export {
  allPlayersSubmitted,
  canHostCommands,
  lobbyStartBlockReason,
  rosterSubmissionProgress,
} from './gameView'
export type { GameActions } from './gameActions'
export { bindGameActions } from './gameActions'

/**
 * The live Drawing canvas (issue 11, ADR 0005): the completed strokes for the in-hand Entry plus
 * the one being drawn. It is folded separately from GameView because strokes are high-frequency and
 * out-of-band — re-emitting the whole GameView per sample would be wasteful.
 */
export interface CanvasView {
  strokes: Stroke[]
  liveStroke: Stroke | null
  /** Bumps when the canvas is wiped (clear command or Entry boundary); forces surface replay. */
  clearNonce: number
}

export interface ConnectionHandlers {
  onState: (view: GameView) => void
  onError: (code: string) => void
  onEnded: () => void
  onClosed: () => void
  /** This seat was reclaimed by another tab of the same browser (issue 19): stop and offer takeover. */
  onSuperseded: () => void
  /** The live Drawing canvas changed (issue 11); separate from onState to keep stroke churn cheap. */
  onCanvas: (canvas: CanvasView) => void
  /** Dev-only stroke traffic counters (issue 36). */
  onStrokeTraffic?: (snapshot: StrokeTrafficSnapshot) => void
}

// Auto-reconnect backoff bounds. A dropped socket is retried with full jitter between these, so
// the server's grace window (and the rejoin token) restore the seat without a manual refresh.
const minReconnectDelayMs = 500
const maxReconnectDelayMs = 5000
// Consecutive reconnect attempts that fail to re-seat (no welcome) before giving up. Games are
// process-local (ADR 0001): once one is reaped or the server restarts it is gone for good, so a
// reconnect that never succeeds within this window — at the backoff ceiling, well past the 30s
// grace window — is futile and would otherwise loop forever. The counter resets on each welcome.
const maxReconnectAttempts = 8

// Error codes only handleActivatePlayer emits, used to attribute a server error to an in-flight
// activatePlayer so unrelated errors do not roll back the optimistic Active Player (issue 10).
const ACTIVATE_REJECTION_CODES = new Set(['NOT_HANDOFF_SAFE', 'NOT_YOUR_SEAT'])

/**
 * GameConnection owns a single WebSocket to one Game. It folds the scoped snapshot and the
 * sequence-numbered event stream into a local GameView, detects gaps via the per-Game sequence
 * number, and re-requests a snapshot on a gap (ADR 0002). The server is the source of truth;
 * this class never asserts state, only folds what the server sends.
 */
export class GameConnection {
  private socket: WebSocket | null = null
  private lastSeq = 0
  private snapshotRequested = false
  private view: GameView = emptyGameView
  // The live Drawing canvas for the in-hand Entry (issue 11). Folded out-of-band from the sequenced
  // event stream and emitted on its own channel so high-frequency strokes don't churn GameView.
  private strokes: Stroke[] = []
  private liveStroke: Stroke | null = null
  private clearNonce = 0
  private strokeTraffic = emptyStrokeTrafficSnapshot()
  // stopped is set once the connection is finished for good (deliberate close or game ended) so
  // a closing socket does not trigger another reconnect attempt.
  private stopped = false
  private reconnectAttempts = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  // The seat that was Active before an in-flight activatePlayer (issue 10). activatePlayer flips
  // youId optimistically; if the server rejects the switch we restore this so the scoped view does
  // not drift from the server's Active Player. Cleared once a snapshot confirms the new scope.
  private pendingActivation: { previousYouId: string | null } | null = null
  private readonly gameId: string
  private readonly nickname: string
  private readonly handlers: ConnectionHandlers

  constructor(gameId: string, nickname: string, handlers: ConnectionHandlers) {
    this.gameId = gameId
    this.nickname = nickname
    this.handlers = handlers
  }

  // connect opens the socket. It doubles as the "take over here" entry point after this tab was
  // superseded (issue 19): it clears the stopped flag and resets the backoff so the takeover gets a
  // fresh round of reconnect attempts. Reclaiming the seat here in turn supersedes the other tab.
  connect(): void {
    this.stopped = false
    this.reconnectAttempts = 0
    this.openSocket()
  }

  close(): void {
    this.stopped = true
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.socket?.close()
    this.socket = null
  }

  pickTeam(teamId: string): void {
    this.send({
      type: 'pickTeam',
      payload: { teamId } satisfies PickTeamPayload,
    })
  }

  assignTeam(playerId: string, teamId: string): void {
    this.send({
      type: 'assignTeam',
      payload: { playerId, teamId } satisfies AssignTeamPayload,
    })
  }

  renameTeam(teamId: string, name: string): void {
    this.send({
      type: 'renameTeam',
      payload: { teamId, name } satisfies RenameTeamPayload,
    })
  }

  addTeam(name?: string): void {
    this.send({ type: 'addTeam', payload: { name } satisfies AddTeamPayload })
  }

  removeTeam(teamId: string): void {
    this.send({
      type: 'removeTeam',
      payload: { teamId } satisfies RemoveTeamPayload,
    })
  }

  updateSettings(payload: UpdateSettingsPayload): void {
    this.send({ type: 'updateSettings', payload })
  }

  setPlayFormat(playFormat: PlayFormat): void {
    this.send({
      type: 'setPlayFormat',
      payload: { playFormat } satisfies SetPlayFormatPayload,
    })
  }

  lockRoster(): void {
    this.send({ type: 'lockRoster' })
  }

  submitEntry(text: string): void {
    this.send({
      type: 'submitEntry',
      payload: { text } satisfies SubmitEntryPayload,
    })
  }

  startPlay(): void {
    this.send({ type: 'startPlay' })
  }

  startNextRound(): void {
    this.send({ type: 'startNextRound' })
  }

  startTurn(): void {
    this.send({ type: 'startTurn' })
  }

  gotIt(guesserId?: string): void {
    this.send(
      guesserId
        ? { type: 'gotIt', payload: { guesserId } satisfies GotItPayload }
        : { type: 'gotIt' },
    )
  }

  penalty(): void {
    if (!this.view.turn?.entry) {
      return
    }
    logConnection('penalty_send', {
      gameId: this.gameId,
      hatSize: this.view.hatSize,
    })
    this.send({ type: 'penalty' })
  }

  confirmTurnRecap(): void {
    this.send({ type: 'confirmTurnRecap' })
  }

  reviseTurnOutcome(revisions: ReviseTurnOutcomePayload['revisions']): void {
    this.send({
      type: 'reviseTurnOutcome',
      payload: { revisions } satisfies ReviseTurnOutcomePayload,
    })
  }

  // The three stroke methods relay one Drawing frame to the server and optimistically fold it into
  // the local canvas, so the Describer's own canvas updates without waiting for a round trip. The
  // server suppresses the echo back to the sender, so this optimistic apply is never doubled.
  strokeStart(stroke: Stroke): void {
    this.liveStroke = stroke
    this.emitCanvas()
    const payload: StrokeStartPayload = {
      id: stroke.id,
      color: stroke.color,
      width: stroke.width,
      point: stroke.points[0],
    }
    if (stroke.tool && stroke.tool !== 'pen') {
      payload.tool = stroke.tool
    }
    this.send({ type: 'strokeStart', payload })
  }

  strokePoints(strokeId: string, points: StrokePoint[]): void {
    if (points.length === 0) {
      return
    }
    if (this.liveStroke?.id === strokeId) {
      this.liveStroke = {
        ...this.liveStroke,
        points: [...this.liveStroke.points, ...points],
      }
      this.emitCanvas()
    }
    const command = {
      type: 'strokePoints' as const,
      payload: { id: strokeId, points },
    }
    this.recordActualOutbound(strokeId, points, JSON.stringify(command).length)
    this.send(command)
  }

  /** Dev observability: counterfactual single-point message per raw rAF sample. */
  recordStrokeBaselineSample(strokeId: string, point: StrokePoint): void {
    if (!import.meta.env.DEV) {
      return
    }
    this.strokeTraffic.baseline.messages += 1
    this.strokeTraffic.baseline.points += 1
    this.strokeTraffic.baseline.bytes += estimateStrokePointsPayloadBytes(
      strokeId,
      [point],
    )
    this.emitStrokeTraffic()
  }

  strokeEnd(stroke: Stroke): void {
    if (this.liveStroke?.id === stroke.id) {
      // Commit the authoritative full stroke from the surface (it carries the final sample the
      // per-frame strokePoints relay may not have flushed yet).
      this.strokes = [...this.strokes, stroke]
      this.liveStroke = null
      this.emitCanvas()
    }
    this.send({ type: 'strokeEnd', payload: { id: stroke.id } })
    logStrokeTraffic('outbound', this.strokeTraffic)
  }

  strokeFill(stroke: Stroke): void {
    this.strokes = [...this.strokes, stroke]
    this.emitCanvas()
    this.send({
      type: 'strokeFill',
      payload: {
        id: stroke.id,
        color: stroke.color,
        point: stroke.points[0],
      } satisfies StrokeFillPayload,
    })
  }

  strokeUndo(): void {
    if (this.strokes.length === 0 || this.liveStroke !== null) {
      return
    }
    this.strokes = this.strokes.slice(0, -1)
    this.emitCanvas()
    this.send({ type: 'strokeUndo' })
  }

  strokeClear(): void {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return
    }
    if (
      this.strokeTraffic.actual.messages > 0 ||
      this.strokeTraffic.baseline.messages > 0
    ) {
      logStrokeTraffic('outbound', this.strokeTraffic)
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
    this.resetStrokeTraffic()
    this.emitCanvas()
    this.send({ type: 'strokeClear' })
  }

  addPlayer(nickname: string): void {
    this.send({
      type: 'addPlayer',
      payload: { nickname } satisfies AddPlayerPayload,
    })
  }

  removePlayer(playerId: string): void {
    this.send({
      type: 'removePlayer',
      payload: { playerId } satisfies RemovePlayerPayload,
    })
  }

  activatePlayer(playerId: string): void {
    this.pendingActivation = { previousYouId: this.view.youId }
    writeActivePlayerId(this.gameId, playerId)
    this.view = foldOptimisticActivation(this.view, playerId)
    this.emit()
    this.send({
      type: 'activatePlayer',
      payload: { playerId } satisfies ActivatePlayerPayload,
    })
  }

  /** Generic command dispatch for GameTransport.send (issue 40). */
  sendCommand(command: Command): void {
    switch (command.type) {
      case 'pickTeam':
        this.pickTeam((command.payload as PickTeamPayload).teamId)
        break
      case 'assignTeam': {
        const p = command.payload as AssignTeamPayload
        this.assignTeam(p.playerId, p.teamId)
        break
      }
      case 'renameTeam': {
        const p = command.payload as RenameTeamPayload
        this.renameTeam(p.teamId, p.name)
        break
      }
      case 'addTeam':
        this.addTeam((command.payload as AddTeamPayload | undefined)?.name)
        break
      case 'removeTeam':
        this.removeTeam((command.payload as RemoveTeamPayload).teamId)
        break
      case 'updateSettings':
        this.updateSettings(command.payload as UpdateSettingsPayload)
        break
      case 'setPlayFormat':
        this.setPlayFormat((command.payload as SetPlayFormatPayload).playFormat)
        break
      case 'lockRoster':
        this.lockRoster()
        break
      case 'submitEntry':
        this.submitEntry((command.payload as SubmitEntryPayload).text)
        break
      case 'startPlay':
        this.startPlay()
        break
      case 'startNextRound':
        this.startNextRound()
        break
      case 'startTurn':
        this.startTurn()
        break
      case 'gotIt':
        this.gotIt((command.payload as GotItPayload | undefined)?.guesserId)
        break
      case 'penalty':
        this.penalty()
        break
      case 'addPlayer':
        this.addPlayer((command.payload as AddPlayerPayload).nickname)
        break
      case 'removePlayer':
        this.removePlayer((command.payload as RemovePlayerPayload).playerId)
        break
      case 'activatePlayer':
        this.activatePlayer((command.payload as ActivatePlayerPayload).playerId)
        break
      case 'join':
      case 'requestSnapshot':
      case 'reclaimSeats':
      case 'strokeStart':
      case 'strokePoints':
      case 'strokeEnd':
      case 'strokeFill':
      case 'strokeUndo':
      case 'strokeClear':
        this.send(command)
        break
    }
  }

  // sendJoin re-seats this connection with a single stored token (or as a fresh Player when none
  // matches). It is the fallback for both the single-seat reconnect and a multi-seat reclaim that
  // bound nothing, so a shared device never strands on an empty roster.
  private sendJoin(): void {
    const seats = readSeatTokens(this.gameId)
    const tokens = seats ? Object.values(seats.tokens) : []
    this.send({
      type: 'join',
      payload: {
        nickname: this.nickname,
        rejoinToken: tokens[0] ?? undefined,
        clientKey: readOrCreateClientKey(this.gameId),
      } satisfies JoinPayload,
    })
  }

  private openSocket(): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${proto}//${window.location.host}/ws?game=${encodeURIComponent(this.gameId)}`
    const socket = new WebSocket(url)
    this.socket = socket
    socket.addEventListener('open', () => {
      logConnection('open', { gameId: this.gameId })
      const seats = readSeatTokens(this.gameId)
      const tokens = seats ? Object.values(seats.tokens) : []
      if (tokens.length > 1) {
        this.send({
          type: 'reclaimSeats',
          payload: {
            rejoinTokens: tokens,
            activePlayerId: seats?.activePlayerId,
          } satisfies ReclaimSeatsPayload,
        })
        return
      }
      this.sendJoin()
    })
    socket.addEventListener('message', (event) => {
      this.handleMessage(event.data as string)
    })
    socket.addEventListener('close', () => {
      logConnection('close', { gameId: this.gameId })
      this.handlers.onClosed()
      if (!this.stopped) {
        this.scheduleReconnect()
      }
    })
  }

  // scheduleReconnect re-opens the socket after a full-jitter backoff. The seat is restored on
  // reconnect by replaying the same join (with the stored rejoin token); the server answers with
  // a fresh snapshot, so the sequence cursor resyncs and folding resumes.
  private scheduleReconnect(): void {
    // Give up once reconnects have failed to re-seat for long enough that the Game is gone
    // rather than briefly unreachable: stop the loop and surface a terminal "ended" state so the
    // UI stops claiming it is still recovering.
    if (this.reconnectAttempts >= maxReconnectAttempts) {
      this.stopped = true
      logConnection('reconnect_give_up', {
        gameId: this.gameId,
        attempts: this.reconnectAttempts,
      })
      this.handlers.onEnded()
      return
    }
    const ceiling = Math.min(
      maxReconnectDelayMs,
      minReconnectDelayMs * 2 ** this.reconnectAttempts,
    )
    this.reconnectAttempts++
    const delayMs = Math.random() * ceiling
    logConnection('reconnect', {
      gameId: this.gameId,
      attempt: this.reconnectAttempts,
      delayMs: Math.round(delayMs),
    })
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.stopped) {
        this.openSocket()
      }
    }, delayMs)
  }

  private send(command: Command): void {
    this.socket?.send(JSON.stringify(command))
  }

  private handleMessage(data: string): void {
    const env = JSON.parse(data) as Envelope
    switch (env.type) {
      case 'snapshot':
        // The server re-scopes to the Active Player on every snapshot, so an activatePlayer that
        // produced this snapshot is now confirmed; drop the rollback we were holding.
        this.pendingActivation = null
        this.applySnapshot(env)
        if (this.view.youId) {
          this.reconnectAttempts = 0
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
          // Another tab of this browser reclaimed the seat (issue 19). Stop so the imminent socket
          // close does not reconnect (which would supersede that tab right back, ping-ponging the
          // seat); surface a takeover screen instead of a generic error.
          this.stopped = true
          this.handlers.onSuperseded()
          break
        }
        // Only roll back an optimistic activatePlayer when this error is that command's own
        // rejection. The server processes a connection's commands in order, so an error from an
        // earlier in-flight command can arrive while an activation is pending; reverting on it
        // would strand youId on the old seat once the activate snapshot (which preserves youId)
        // lands. NOT_HANDOFF_SAFE and NOT_YOUR_SEAT are unique to handleActivatePlayer.
        if (ACTIVATE_REJECTION_CODES.has(code)) {
          this.revertPendingActivation()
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
      case 'settingsChanged':
      case 'stageChanged':
      case 'entrySubmitted':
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
        this.applyStrokeStarted(env.payload as StrokeStartedPayload)
        break
      case 'strokePoints':
        this.applyStrokePoints(env.payload as StrokePointsPayload)
        break
      case 'strokeEnded':
        this.applyStrokeEnded(env.payload as StrokeEndedPayload)
        break
      case 'strokeFilled':
        this.applyStrokeFilled(env.payload as StrokeFilledPayload)
        break
      case 'strokeUndone':
        this.applyStrokeUndone(env.payload as StrokeUndonePayload)
        break
      case 'strokeCleared':
        this.applyStrokeCleared()
        break
      case 'gameEnded':
        // The game is gone; stop so the imminent socket close does not trigger a reconnect.
        this.stopped = true
        logConnection('game_ended', { gameId: this.gameId })
        this.handlers.onEnded()
        break
    }
  }

  // Stroke relay is out-of-band (ADR 0005): it carries the current sequence value without advancing
  // it, so it is folded here rather than through applyDelta and never affects gap detection. The
  // sender never receives its own strokes (the server suppresses the echo), so applying them here
  // for watchers does not double-apply the Describer's own optimistic strokes.
  private applyStrokeStarted(payload: StrokeStartedPayload): void {
    this.liveStroke = {
      id: payload.id,
      tool: payload.tool,
      color: payload.color,
      width: payload.width,
      points: [payload.point],
    }
    this.emitCanvas()
  }

  private applyStrokePoints(payload: StrokePointsPayload): void {
    if (this.liveStroke?.id !== payload.id) {
      return
    }
    this.liveStroke = {
      ...this.liveStroke,
      points: [...this.liveStroke.points, ...payload.points],
    }
    this.recordActualInbound(payload.id, payload.points)
    this.emitCanvas()
  }

  private applyStrokeEnded(payload: StrokeEndedPayload): void {
    if (this.liveStroke?.id !== payload.id) {
      return
    }
    this.strokes = [...this.strokes, this.liveStroke]
    this.liveStroke = null
    this.emitCanvas()
  }

  private applyStrokeFilled(payload: StrokeFilledPayload): void {
    this.strokes = [
      ...this.strokes,
      {
        id: payload.id,
        tool: 'fill',
        color: payload.color,
        width: 0,
        points: [payload.point],
      },
    ]
    this.emitCanvas()
  }

  private applyStrokeUndone(payload: StrokeUndonePayload): void {
    this.strokes = this.strokes.filter((stroke) => stroke.id !== payload.id)
    this.emitCanvas()
  }

  private applyStrokeCleared(): void {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
    this.resetStrokeTraffic()
    this.emitCanvas()
  }

  // clearCanvas blanks the canvas when the in-hand Entry leaves play (the server wipes its buffer at
  // the same boundaries). It is a no-op emit when already empty so non-Drawing Rounds stay cheap.
  private clearCanvas(): void {
    if (this.strokes.length === 0 && this.liveStroke === null) {
      return
    }
    if (
      this.strokeTraffic.actual.messages > 0 ||
      this.strokeTraffic.baseline.messages > 0
    ) {
      logStrokeTraffic('outbound', this.strokeTraffic)
    }
    this.clearNonce += 1
    this.strokes = []
    this.liveStroke = null
    this.resetStrokeTraffic()
    this.emitCanvas()
  }

  private recordActualOutbound(
    _strokeId: string,
    points: StrokePoint[],
    bytes: number,
  ): void {
    if (!import.meta.env.DEV) {
      return
    }
    this.strokeTraffic.actual.messages += 1
    this.strokeTraffic.actual.points += points.length
    this.strokeTraffic.actual.bytes += bytes
    this.emitStrokeTraffic()
  }

  private recordActualInbound(strokeId: string, points: StrokePoint[]): void {
    if (!import.meta.env.DEV) {
      return
    }
    const bytes = estimateStrokePointsPayloadBytes(strokeId, points)
    this.strokeTraffic.actual.messages += 1
    this.strokeTraffic.actual.points += points.length
    this.strokeTraffic.actual.bytes += bytes
    for (const point of points) {
      this.strokeTraffic.baseline.messages += 1
      this.strokeTraffic.baseline.points += 1
      this.strokeTraffic.baseline.bytes += estimateStrokePointsPayloadBytes(
        strokeId,
        [point],
      )
    }
    this.emitStrokeTraffic()
  }

  private resetStrokeTraffic(): void {
    this.strokeTraffic = emptyStrokeTrafficSnapshot()
    this.emitStrokeTraffic()
  }

  private emitStrokeTraffic(): void {
    this.handlers.onStrokeTraffic?.({
      actual: { ...this.strokeTraffic.actual },
      baseline: { ...this.strokeTraffic.baseline },
      compressionEnabled: STROKE_COMPRESSION_ENABLED,
    })
  }

  private emitCanvas(): void {
    this.handlers.onCanvas({
      strokes: this.strokes,
      liveStroke: this.liveStroke,
      clearNonce: this.clearNonce,
    })
  }

  // A snapshot is a fresh baseline: replace the roster and resync the sequence cursor.
  private applySnapshot(env: Envelope): void {
    const snapshot = env.payload as Snapshot
    this.lastSeq = env.seq
    this.snapshotRequested = false
    this.view = foldSnapshot(this.view, snapshot)
    this.strokes = snapshot.strokes ?? []
    this.liveStroke = null
    this.emitCanvas()
    this.emit()
  }

  private applyWelcome(payload: WelcomePayload): void {
    this.reconnectAttempts = 0
    writeSeatToken(this.gameId, payload.playerId, payload.rejoinToken)
    this.view = foldWelcome(this.view, payload)
    this.emit()
  }

  private applySeatsReclaimed(payload: SeatsReclaimedPayload): void {
    if (payload.bound.length === 0) {
      this.sendJoin()
      return
    }
    this.reconnectAttempts = 0
    for (const seat of payload.bound) {
      writeSeatToken(this.gameId, seat.playerId, seat.rejoinToken)
    }
    const active = payload.activePlayerId || payload.bound[0]?.playerId || null
    if (active) {
      writeActivePlayerId(this.gameId, active)
    }
    this.view = foldSeatsReclaimed(this.view, payload)
    this.emit()
  }

  private revertPendingActivation(): void {
    if (!this.pendingActivation) {
      return
    }
    const { previousYouId } = this.pendingActivation
    this.pendingActivation = null
    if (previousYouId) {
      writeActivePlayerId(this.gameId, previousYouId)
    }
    this.view = foldRevertActivation(this.view, previousYouId)
    this.emit()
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
      if (!this.snapshotRequested) {
        this.snapshotRequested = true
        logConnection('resnapshot', { gameId: this.gameId, reason: 'gap' })
        this.send({ type: 'requestSnapshot' })
      }
      return
    }
    this.lastSeq = env.seq
    if (env.type === 'playerRemoved') {
      const payload = env.payload as PlayerRemovedPayload
      const previousYouId = this.view.youId
      if (this.view.seatedPlayerIds.includes(payload.playerId)) {
        removeSeatToken(this.gameId, payload.playerId)
      }
      this.view = reconcileHost(foldPlayerRemoved(this.view, payload))
      if (this.view.youId && this.view.youId !== previousYouId) {
        writeActivePlayerId(this.gameId, this.view.youId)
      }
      this.emit()
      return
    }
    const result = foldDelta(this.view, env)
    if (result.kind === 'ignored') {
      return
    }
    this.view = result.view
    if (result.needsSubmissionResnapshot && !this.snapshotRequested) {
      this.snapshotRequested = true
      logConnection('resnapshot', {
        gameId: this.gameId,
        reason: 'submission',
      })
      this.send({ type: 'requestSnapshot' })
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
      this.clearCanvas()
    }
    this.emit()
  }

  private emit(): void {
    this.handlers.onState(this.view)
  }
}
