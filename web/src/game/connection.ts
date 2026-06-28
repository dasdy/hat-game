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
  penalty,
  pickTeam,
  recordStrokeBaselineSample,
  removePlayer,
  removeTeam,
  renameTeam,
  reviseTurnOutcome,
  sendCommand as dispatchCommand,
  setPlayFormat,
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
  updateSettings,
  type ConnectionCommandContext,
} from './connectionCommands'
import { parseEnvelope } from './envelopeValidator'
import {
  foldDelta,
  foldPlayerRemoved,
  foldRevertActivation,
  foldSeatsReclaimed,
  foldSnapshot,
  foldWelcome,
} from './foldGameEvent'
import {
  buildJoinCommand,
  buildReclaimCommand,
  persistActivePlayer,
  persistSeatsReclaimed,
  persistWelcome,
  removePlayerSeat,
} from './gamePersistence'
import { GameWebSocket } from './gameWebSocket'
import { emptyGameView, reconcileHost, type GameView } from './gameView'
import type {
  Command,
  Envelope,
  ErrorPayload,
  PlayerRemovedPayload,
  ReviseTurnOutcomePayload,
  Snapshot,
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

export type { GameView, LobbyStartBlockReason } from './gameView'
export {
  allPlayersSubmitted,
  canHostCommands,
  lobbyStartBlockReason,
  rosterSubmissionProgress,
} from './gameView'
export type { GameActions } from './gameActions'
export { bindGameActions } from './gameActions'
export type { CanvasView } from './canvasSync'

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

const ACTIVATE_REJECTION_CODES = new Set(['NOT_HANDOFF_SAFE', 'NOT_YOUR_SEAT'])

/**
 * GameConnection owns a single WebSocket to one Game. It folds the scoped snapshot and the
 * sequence-numbered event stream into a local GameView, detects gaps via the per-Game sequence
 * number, and re-requests a snapshot on a gap (ADR 0002). The server is the source of truth;
 * this class never asserts state, only folds what the server sends.
 */
export class GameConnection {
  private lastSeq = 0
  private snapshotRequested = false
  private view: GameView = emptyGameView
  private pendingActivation: { previousYouId: string | null } | null = null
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
        this.pendingActivation = value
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
        this.handlers.onEnded()
      },
    })
  }

  connect(): void {
    this.ws.connect()
  }

  close(): void {
    this.ws.close()
  }

  pickTeam(teamId: string): void {
    pickTeam(this.commandCtx, teamId)
  }

  assignTeam(playerId: string, teamId: string): void {
    assignTeam(this.commandCtx, playerId, teamId)
  }

  renameTeam(teamId: string, name: string): void {
    renameTeam(this.commandCtx, teamId, name)
  }

  addTeam(name?: string): void {
    addTeam(this.commandCtx, name)
  }

  removeTeam(teamId: string): void {
    removeTeam(this.commandCtx, teamId)
  }

  updateSettings(payload: UpdateSettingsPayload): void {
    updateSettings(this.commandCtx, payload)
  }

  setPlayFormat(playFormat: PlayFormat): void {
    setPlayFormat(this.commandCtx, playFormat)
  }

  lockRoster(): void {
    lockRoster(this.commandCtx)
  }

  submitEntry(text: string): void {
    submitEntry(this.commandCtx, text)
  }

  startPlay(): void {
    startPlay(this.commandCtx)
  }

  startNextRound(): void {
    startNextRound(this.commandCtx)
  }

  startTurn(): void {
    startTurn(this.commandCtx)
  }

  gotIt(guesserId?: string): void {
    gotIt(this.commandCtx, guesserId)
  }

  penalty(): void {
    penalty(this.commandCtx)
  }

  confirmTurnRecap(): void {
    confirmTurnRecap(this.commandCtx)
  }

  reviseTurnOutcome(revisions: ReviseTurnOutcomePayload['revisions']): void {
    reviseTurnOutcome(this.commandCtx, revisions)
  }

  strokeStart(stroke: Stroke): void {
    strokeStart(this.commandCtx, stroke)
  }

  strokePoints(strokeId: string, points: StrokePoint[]): void {
    strokePoints(this.commandCtx, strokeId, points)
  }

  recordStrokeBaselineSample(strokeId: string, point: StrokePoint): void {
    recordStrokeBaselineSample(this.commandCtx, strokeId, point)
  }

  strokeEnd(stroke: Stroke): void {
    strokeEnd(this.commandCtx, stroke)
  }

  strokeFill(stroke: Stroke): void {
    strokeFill(this.commandCtx, stroke)
  }

  strokeUndo(): void {
    strokeUndo(this.commandCtx)
  }

  strokeClear(): void {
    strokeClear(this.commandCtx)
  }

  addPlayer(nickname: string): void {
    addPlayer(this.commandCtx, nickname)
  }

  removePlayer(playerId: string): void {
    removePlayer(this.commandCtx, playerId)
  }

  activatePlayer(playerId: string): void {
    activatePlayer(this.commandCtx, playerId)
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
    switch (env.type) {
      case 'snapshot':
        this.pendingActivation = null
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
        this.handlers.onEnded()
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
        this.canvas.applyStrokeCleared()
        break
    }
  }

  private applySnapshot(env: Envelope): void {
    const snapshot = env.payload as Snapshot
    this.lastSeq = env.seq
    this.snapshotRequested = false
    this.view = foldSnapshot(this.view, snapshot)
    this.canvas.loadSnapshot(snapshot.strokes ?? [])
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

  private revertPendingActivation(): void {
    if (!this.pendingActivation) {
      return
    }
    const { previousYouId } = this.pendingActivation
    this.pendingActivation = null
    if (previousYouId) {
      persistActivePlayer(this.gameId, previousYouId)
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
        removePlayerSeat(this.gameId, payload.playerId)
      }
      this.view = reconcileHost(foldPlayerRemoved(this.view, payload))
      if (this.view.youId && this.view.youId !== previousYouId) {
        persistActivePlayer(this.gameId, this.view.youId)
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
      this.canvas.clearCanvas()
    }
    this.emit()
  }

  private emit(): void {
    this.handlers.onState(this.view)
  }
}
