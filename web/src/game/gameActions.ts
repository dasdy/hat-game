import type { GameConnection } from './connection'

type GameCommandMethod =
  | 'pickTeam'
  | 'assignTeam'
  | 'renameTeam'
  | 'addTeam'
  | 'removeTeam'
  | 'updateSettings'
  | 'setPlayFormat'
  | 'lockRoster'
  | 'submitEntry'
  | 'startPlay'
  | 'startNextRound'
  | 'startTurn'
  | 'gotIt'
  | 'penalty'
  | 'confirmTurnRecap'
  | 'reviseTurnOutcome'
  | 'addPlayer'
  | 'removePlayer'
  | 'activatePlayer'
  | 'strokeStart'
  | 'strokePoints'
  | 'strokeEnd'
  | 'strokeFill'
  | 'strokeUndo'
  | 'strokeClear'

/** Compile-time-checked command surface for stage views and hooks. */
export type GameActions = Pick<GameConnection, GameCommandMethod> & {
  recordStrokeBaselineSample: GameConnection['recordStrokeBaselineSample']
}

export function bindGameActions(connectionRef: {
  current: GameConnection | null
}): GameActions {
  const conn = () => connectionRef.current
  return {
    pickTeam: (teamId) => {
      conn()?.pickTeam(teamId)
    },
    assignTeam: (playerId, teamId) => {
      conn()?.assignTeam(playerId, teamId)
    },
    renameTeam: (teamId, name) => {
      conn()?.renameTeam(teamId, name)
    },
    addTeam: (name) => {
      conn()?.addTeam(name)
    },
    removeTeam: (teamId) => {
      conn()?.removeTeam(teamId)
    },
    updateSettings: (payload) => {
      conn()?.updateSettings(payload)
    },
    setPlayFormat: (playFormat) => {
      conn()?.setPlayFormat(playFormat)
    },
    lockRoster: () => {
      conn()?.lockRoster()
    },
    submitEntry: (text) => {
      conn()?.submitEntry(text)
    },
    startPlay: () => {
      conn()?.startPlay()
    },
    startNextRound: () => {
      conn()?.startNextRound()
    },
    startTurn: () => {
      conn()?.startTurn()
    },
    gotIt: (guesserId) => {
      conn()?.gotIt(guesserId)
    },
    penalty: () => {
      conn()?.penalty()
    },
    confirmTurnRecap: () => {
      conn()?.confirmTurnRecap()
    },
    reviseTurnOutcome: (revisions) => {
      conn()?.reviseTurnOutcome(revisions)
    },
    addPlayer: (nickname) => {
      conn()?.addPlayer(nickname)
    },
    removePlayer: (playerId) => {
      conn()?.removePlayer(playerId)
    },
    activatePlayer: (playerId) => {
      conn()?.activatePlayer(playerId)
    },
    strokeStart: (stroke) => {
      conn()?.strokeStart(stroke)
    },
    strokePoints: (strokeId, points) => {
      conn()?.strokePoints(strokeId, points)
    },
    strokeEnd: (stroke) => {
      conn()?.strokeEnd(stroke)
    },
    strokeFill: (stroke) => {
      conn()?.strokeFill(stroke)
    },
    strokeUndo: () => {
      conn()?.strokeUndo()
    },
    strokeClear: () => {
      conn()?.strokeClear()
    },
    recordStrokeBaselineSample: (strokeId, point) => {
      conn()?.recordStrokeBaselineSample(strokeId, point)
    },
  }
}
