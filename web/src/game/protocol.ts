// Shared wire contract for online `/ws` and the local engine transport (ADR 0002, ADR 0006).
// Types here mirror the Go server (server/ws.go, server/game.go) and are the single reducer
// vocabulary for GameView. **Freeze policy:** extend this file only while landing online issues
// 01–06 (Configuration through Finished); treat the result as stable before heavy local-engine
// work in issues 14–15. When adding events or commands, update Go and TypeScript in the same
// change and mirror acceptance tests in both engines.

export type Stage = 'configuration' | 'submission' | 'play' | 'finished'

/** A Team as seen in the lobby snapshot and team deltas. */
export interface TeamWire {
  id: string
  name: string
}

/** A Player as seen in the roster. The secret rejoin token is never part of this view. */
export interface RosterPlayer {
  id: string
  nickname: string
  teamId: string
  isHost: boolean
  /** False while the seat is held without a live socket (dropped, awaiting reconnect). */
  connected: boolean
}

/** The scoped full state sent on connect and on a resnapshot request. */
export interface Snapshot {
  id: string
  joinCode: string
  stage: Stage
  hostId: string
  teams: TeamWire[]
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
  | 'playerDisconnected'
  | 'hostChanged'
  | 'gameEnded'
  | 'teamAdded'
  | 'teamRemoved'
  | 'teamRenamed'
  | 'playerTeamChanged'
  | 'stageChanged'

/** Private ack delivered only to the joining connection; carries the secret rejoin token. */
export interface WelcomePayload {
  playerId: string
  rejoinToken: string
}

/** A new seat, or a held seat reclaimed by its rejoin token (folded as an in-place upsert). */
export interface PlayerJoinedPayload {
  player: RosterPlayer
  hostId: string
}

/** A seat whose socket dropped; held in the roster, marked disconnected. Host is unaffected. */
export interface PlayerDisconnectedPayload {
  playerId: string
}

/** The Host role moved to another connected Player after the dropped Host's grace window. */
export interface HostChangedPayload {
  hostId: string
}

export interface TeamAddedPayload {
  team: TeamWire
}

export interface TeamRemovedPayload {
  teamId: string
}

export interface TeamRenamedPayload {
  teamId: string
  name: string
}

export interface PlayerTeamChangedPayload {
  playerId: string
  teamId: string
}

export interface StageChangedPayload {
  stage: Stage
}

export interface ErrorPayload {
  code: string
}

/** Client→server command. Validated against the Game's current stage before it takes effect. */
export interface Command {
  type: ClientCommandType
  payload?: unknown
}

export type ClientCommandType =
  | 'join'
  | 'requestSnapshot'
  | 'pickTeam'
  | 'assignTeam'
  | 'renameTeam'
  | 'addTeam'
  | 'removeTeam'
  | 'lockRoster'

export interface JoinPayload {
  nickname: string
  rejoinToken?: string
}

export interface PickTeamPayload {
  teamId: string
}

export interface AssignTeamPayload {
  playerId: string
  teamId: string
}

export interface RenameTeamPayload {
  teamId: string
  name: string
}

export interface AddTeamPayload {
  name?: string
}

export interface RemoveTeamPayload {
  teamId: string
}
