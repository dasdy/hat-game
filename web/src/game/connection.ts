import { readRejoinToken, writeRejoinToken } from '../storage'
import type {
  Command,
  Envelope,
  ErrorPayload,
  JoinPayload,
  PlayerJoinedPayload,
  PlayerLeftPayload,
  RosterPlayer,
  Snapshot,
  Stage,
  WelcomePayload,
} from './protocol'

/** The folded, render-ready view of a Game the connection maintains from snapshot + events. */
export interface GameView {
  joinCode: string
  stage: Stage
  players: RosterPlayer[]
  hostId: string
  youId: string | null
}

export interface ConnectionHandlers {
  onState: (view: GameView) => void
  onError: (code: string) => void
  onEnded: () => void
  onClosed: () => void
}

const emptyView: GameView = {
  joinCode: '',
  stage: 'configuration',
  players: [],
  hostId: '',
  youId: null,
}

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
  private view: GameView = emptyView
  private readonly gameId: string
  private readonly nickname: string
  private readonly handlers: ConnectionHandlers

  constructor(gameId: string, nickname: string, handlers: ConnectionHandlers) {
    this.gameId = gameId
    this.nickname = nickname
    this.handlers = handlers
  }

  connect(): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${proto}//${window.location.host}/ws?game=${encodeURIComponent(this.gameId)}`
    const socket = new WebSocket(url)
    this.socket = socket
    socket.addEventListener('open', () => {
      this.send({
        type: 'join',
        payload: {
          nickname: this.nickname,
          rejoinToken: readRejoinToken(this.gameId) ?? undefined,
        } satisfies JoinPayload,
      })
    })
    socket.addEventListener('message', (event) => {
      this.handleMessage(event.data as string)
    })
    socket.addEventListener('close', () => {
      this.handlers.onClosed()
    })
  }

  close(): void {
    this.socket?.close()
    this.socket = null
  }

  private send(command: Command): void {
    this.socket?.send(JSON.stringify(command))
  }

  private handleMessage(data: string): void {
    const env = JSON.parse(data) as Envelope
    switch (env.type) {
      case 'snapshot':
        this.applySnapshot(env)
        break
      case 'welcome':
        this.applyWelcome(env.payload as WelcomePayload)
        break
      case 'error':
        this.handlers.onError((env.payload as ErrorPayload).code)
        break
      case 'playerJoined':
      case 'playerLeft':
        this.applyDelta(env)
        break
      case 'gameEnded':
        this.handlers.onEnded()
        break
    }
  }

  // A snapshot is a fresh baseline: replace the roster and resync the sequence cursor.
  private applySnapshot(env: Envelope): void {
    const snapshot = env.payload as Snapshot
    this.lastSeq = env.seq
    this.snapshotRequested = false
    this.view = {
      ...this.view,
      joinCode: snapshot.joinCode,
      stage: snapshot.stage,
      players: snapshot.players,
      hostId: snapshot.players.find((player) => player.isHost)?.id ?? '',
    }
    this.reconcileHost()
    this.emit()
  }

  // The welcome ack is private to this connection; persist the rejoin token (used in issue 02)
  // and record our own player id so the lobby can mark "you". It carries the current seq and
  // does not advance the cursor.
  private applyWelcome(payload: WelcomePayload): void {
    writeRejoinToken(this.gameId, payload.rejoinToken)
    this.view = { ...this.view, youId: payload.playerId }
    this.emit()
  }

  // A roster delta only applies when it is exactly the next expected sequence number; a gap
  // triggers a resnapshot, and a stale/duplicate event is ignored.
  private applyDelta(env: Envelope): void {
    const expected = this.lastSeq + 1
    if (env.seq < expected) {
      return
    }
    if (env.seq > expected) {
      // One resnapshot recovers the whole gap; suppress further requests until it arrives so a
      // burst of higher-seq deltas can't fan out into a snapshot-request storm.
      if (!this.snapshotRequested) {
        this.snapshotRequested = true
        this.send({ type: 'requestSnapshot' })
      }
      return
    }
    this.lastSeq = env.seq
    if (env.type === 'playerJoined') {
      const payload = env.payload as PlayerJoinedPayload
      const others = this.view.players.filter(
        (player) => player.id !== payload.player.id,
      )
      this.view = {
        ...this.view,
        players: [...others, payload.player],
        hostId: payload.hostId,
      }
    } else {
      const payload = env.payload as PlayerLeftPayload
      this.view = {
        ...this.view,
        players: this.view.players.filter(
          (player) => player.id !== payload.playerId,
        ),
        hostId: payload.hostId,
      }
    }
    this.reconcileHost()
    this.emit()
  }

  // Keep each player's isHost flag consistent with the authoritative hostId, since deltas carry
  // the host separately from the per-player flag.
  private reconcileHost(): void {
    this.view = {
      ...this.view,
      players: this.view.players.map((player) => ({
        ...player,
        isHost: player.id === this.view.hostId,
      })),
    }
  }

  private emit(): void {
    this.handlers.onState(this.view)
  }
}
