import { logConnection } from '../observability'
import type { Command } from './protocol'

// Auto-reconnect backoff bounds. A dropped socket is retried with full jitter between these, so
// the server's grace window (and the rejoin token) restore the seat without a manual refresh.
const minReconnectDelayMs = 500
const maxReconnectDelayMs = 5000
// Consecutive reconnect attempts that fail to re-seat (no welcome) before giving up. Games are
// process-local (ADR 0001): once one is reaped or the server restarts it is gone for good, so a
// reconnect that never succeeds within this window — at the backoff ceiling, well past the 30s
// grace window — is futile and would otherwise loop forever. The counter resets on each welcome.
const maxReconnectAttempts = 8

export interface GameWebSocketHandlers {
  onOpen: (send: (cmd: Command) => boolean) => void
  onMessage: (data: string) => void
  onClose: () => void
  onReconnectGiveUp: () => void
}

/**
 * Low-level WebSocket lifecycle for one Game: connect, reconnect with backoff, and send.
 * Domain fold and persistence live in GameConnection.
 */
export class GameWebSocket {
  private socket: WebSocket | null = null
  private reconnectAttempts = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private readonly gameId: string
  private readonly handlers: GameWebSocketHandlers

  constructor(gameId: string, handlers: GameWebSocketHandlers) {
    this.gameId = gameId
    this.handlers = handlers
  }

  connect(): void {
    this.stopped = false
    this.reconnectAttempts = 0
    this.openSocket()
  }

  resetReconnect(): void {
    this.reconnectAttempts = 0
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

  stopReconnect(): void {
    this.stopped = true
  }

  /** Open a socket immediately instead of waiting for the scheduled backoff. */
  retryNow(): void {
    if (this.stopped || this.socket?.readyState === WebSocket.OPEN) {
      return
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.openSocket()
  }

  /**
   * Send a command on the wire. Returns false when the socket is not open — the command was not
   * sent. Callers that require delivery should check the return value.
   */
  send(command: Command): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return false
    }
    this.socket.send(JSON.stringify(command))
    return true
  }

  isOpen(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }

  private openSocket(): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${proto}//${window.location.host}/ws?game=${encodeURIComponent(this.gameId)}`
    // Assign the new socket before closing the previous one so a late close from the old
    // instance cannot null the live socket or schedule a duplicate reconnect.
    const previous = this.socket
    const socket = new WebSocket(url)
    this.socket = socket
    socket.addEventListener('open', (event) => {
      if (event.target !== this.socket) {
        return
      }
      logConnection('open', { gameId: this.gameId })
      this.handlers.onOpen((cmd) => this.send(cmd))
    })
    socket.addEventListener('message', (event) => {
      if (event.target !== this.socket) {
        return
      }
      this.handlers.onMessage(event.data as string)
    })
    socket.addEventListener('close', (event) => {
      if (event.target !== this.socket) {
        return
      }
      logConnection('close', { gameId: this.gameId })
      this.socket = null
      this.handlers.onClose()
      if (!this.stopped) {
        this.scheduleReconnect()
      }
    })
    if (previous !== null && previous !== socket) {
      previous.close()
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= maxReconnectAttempts) {
      this.stopped = true
      logConnection('reconnect_give_up', {
        gameId: this.gameId,
        attempts: this.reconnectAttempts,
      })
      this.handlers.onReconnectGiveUp()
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
}
