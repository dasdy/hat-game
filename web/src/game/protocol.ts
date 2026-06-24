// Shared wire contract for online `/ws` and the local engine transport (ADR 0002, ADR 0006).
// Types here mirror the Go server (server/ws.go, server/game.go) and are the single reducer
// vocabulary for GameView. **Freeze policy:** extend this file only while landing online issues
// 01–06 (Configuration through Finished); treat the result as stable before heavy local-engine
// work in issues 14–15. When adding events or commands, update Go and TypeScript in the same
// change and mirror acceptance tests in both engines.

export type Stage = 'configuration' | 'submission' | 'play' | 'finished'

/** A Player as seen in the roster. The secret rejoin token is never part of this view. */
export interface RosterPlayer {
  id: string
  nickname: string
  isHost: boolean
}

/** The scoped full state sent on connect and on a resnapshot request. */
export interface Snapshot {
  id: string
  joinCode: string
  stage: Stage
  players: RosterPlayer[]
}

/** Every server→client message. `seq` is the per-Game monotonic sequence for gap detection. */
export interface Envelope {
  seq: number
  type: ServerEventType
  payload?: unknown
}

export type ServerEventType =
  | 'snapshot'
  | 'welcome'
  | 'error'
  | 'playerJoined'
  | 'playerLeft'
  | 'gameEnded'

/** Private ack delivered only to the joining connection; carries the secret rejoin token. */
export interface WelcomePayload {
  playerId: string
  rejoinToken: string
}

export interface PlayerJoinedPayload {
  player: RosterPlayer
  hostId: string
}

export interface PlayerLeftPayload {
  playerId: string
  hostId: string
}

export interface ErrorPayload {
  code: string
}

/** Client→server command. Validated against the Game's current stage before it takes effect. */
export interface Command {
  type: ClientCommandType
  payload?: unknown
}

export type ClientCommandType = 'join' | 'requestSnapshot'

export interface JoinPayload {
  nickname: string
  rejoinToken?: string
}
