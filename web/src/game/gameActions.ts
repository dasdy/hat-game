import type { Stroke, StrokePoint } from '../drawing/types'
import type { GameConnection } from './connection'
import type {
  PlayFormat,
  ReviseTurnOutcomePayload,
  UpdateSettingsPayload,
} from './protocol'

type GameCommandMethod =
  | 'pickTeam'
  | 'assignTeam'
  | 'renameTeam'
  | 'addTeam'
  | 'removeTeam'
  | 'updateSettings'
  | 'setPlayFormat'
  | 'resetAssignments'
  | 'shuffleAssignments'
  | 'lockRoster'
  | 'rematch'
  | 'submitEntry'
  | 'editEntry'
  | 'removeEntry'
  | 'startPlay'
  | 'startNextRound'
  | 'startTurn'
  | 'gotIt'
  | 'penalty'
  | 'confirmTurnRecap'
  | 'reviseTurnOutcome'
  | 'addPlayer'
  | 'removePlayer'
  | 'renamePlayer'
  | 'activatePlayer'
  | 'strokeStart'
  | 'strokePoints'
  | 'strokeEnd'
  | 'strokeFill'
  | 'strokeUndo'
  | 'strokeClear'

/** UI-facing command surface; delivery failures surface via onSendFailed, not return values. */
export type GameActions = {
  [K in GameCommandMethod]: GameConnection[K] extends (
    ...args: infer Args
  ) => boolean
    ? (...args: Args) => void
    : never
} & {
  recordStrokeBaselineSample: (strokeId: string, point: StrokePoint) => void
}

interface BindOptions {
  onSendFailed?: () => void
}

function reportSend(ok: boolean | undefined, onSendFailed?: () => void): void {
  if (ok === false) {
    onSendFailed?.()
  }
}

export function bindGameActions(
  connectionRef: {
    current: GameConnection | null
  },
  options?: BindOptions,
): GameActions {
  const conn = () => connectionRef.current
  const onSendFailed = options?.onSendFailed
  const send = <Args extends unknown[]>(
    run: (connection: GameConnection, ...args: Args) => boolean,
  ) => {
    return (...args: Args): void => {
      const connection = conn()
      if (!connection) {
        onSendFailed?.()
        return
      }
      reportSend(run(connection, ...args), onSendFailed)
    }
  }

  return {
    pickTeam: send((c, teamId) => c.pickTeam(teamId)),
    assignTeam: send((c, playerId, teamId) => c.assignTeam(playerId, teamId)),
    renameTeam: send((c, teamId, name) => c.renameTeam(teamId, name)),
    addTeam: send((c, name) => c.addTeam(name)),
    removeTeam: send((c, teamId) => c.removeTeam(teamId)),
    updateSettings: send((c, payload: UpdateSettingsPayload) =>
      c.updateSettings(payload),
    ),
    setPlayFormat: send((c, playFormat: PlayFormat) =>
      c.setPlayFormat(playFormat),
    ),
    resetAssignments: send((c) => c.resetAssignments()),
    shuffleAssignments: send((c) => c.shuffleAssignments()),
    lockRoster: send((c) => c.lockRoster()),
    rematch: send((c) => c.rematch()),
    submitEntry: send((c, text) => c.submitEntry(text)),
    editEntry: send((c, id, text) => c.editEntry(id, text)),
    removeEntry: send((c, id) => c.removeEntry(id)),
    startPlay: send((c) => c.startPlay()),
    startNextRound: send((c) => c.startNextRound()),
    startTurn: send((c) => c.startTurn()),
    gotIt: send((c, guesserId?: string) => c.gotIt(guesserId)),
    penalty: send((c) => c.penalty()),
    confirmTurnRecap: send((c) => c.confirmTurnRecap()),
    reviseTurnOutcome: send(
      (c, revisions: ReviseTurnOutcomePayload['revisions']) =>
        c.reviseTurnOutcome(revisions),
    ),
    addPlayer: send((c, nickname) => c.addPlayer(nickname)),
    removePlayer: send((c, playerId) => c.removePlayer(playerId)),
    renamePlayer: send((c, playerId, name) => c.renamePlayer(playerId, name)),
    activatePlayer: send((c, playerId) => c.activatePlayer(playerId)),
    strokeStart: send((c, stroke: Stroke) => c.strokeStart(stroke)),
    strokePoints: send((c, strokeId, points: StrokePoint[]) =>
      c.strokePoints(strokeId, points),
    ),
    strokeEnd: send((c, stroke: Stroke) => c.strokeEnd(stroke)),
    strokeFill: send((c, stroke: Stroke) => c.strokeFill(stroke)),
    strokeUndo: send((c) => c.strokeUndo()),
    strokeClear: send((c) => c.strokeClear()),
    recordStrokeBaselineSample: (strokeId, point) => {
      conn()?.recordStrokeBaselineSample(strokeId, point)
    },
  }
}

export function guardGameActions(
  actions: GameActions,
  isOnline: () => boolean,
  onSendFailed: () => void,
): GameActions {
  const guard = <Args extends unknown[]>(fn: (...args: Args) => void) => {
    return (...args: Args): void => {
      if (!isOnline()) {
        onSendFailed()
        return
      }
      fn(...args)
    }
  }

  return {
    pickTeam: guard(actions.pickTeam),
    assignTeam: guard(actions.assignTeam),
    renameTeam: guard(actions.renameTeam),
    addTeam: guard(actions.addTeam),
    removeTeam: guard(actions.removeTeam),
    updateSettings: guard(actions.updateSettings),
    setPlayFormat: guard(actions.setPlayFormat),
    resetAssignments: guard(actions.resetAssignments),
    shuffleAssignments: guard(actions.shuffleAssignments),
    lockRoster: guard(actions.lockRoster),
    rematch: guard(actions.rematch),
    submitEntry: guard(actions.submitEntry),
    editEntry: guard(actions.editEntry),
    removeEntry: guard(actions.removeEntry),
    startPlay: guard(actions.startPlay),
    startNextRound: guard(actions.startNextRound),
    startTurn: guard(actions.startTurn),
    gotIt: guard(actions.gotIt),
    penalty: guard(actions.penalty),
    confirmTurnRecap: guard(actions.confirmTurnRecap),
    reviseTurnOutcome: guard(actions.reviseTurnOutcome),
    addPlayer: guard(actions.addPlayer),
    removePlayer: guard(actions.removePlayer),
    renamePlayer: guard(actions.renamePlayer),
    activatePlayer: guard(actions.activatePlayer),
    strokeStart: guard(actions.strokeStart),
    strokePoints: guard(actions.strokePoints),
    strokeEnd: guard(actions.strokeEnd),
    strokeFill: guard(actions.strokeFill),
    strokeUndo: guard(actions.strokeUndo),
    strokeClear: guard(actions.strokeClear),
    recordStrokeBaselineSample: guard(actions.recordStrokeBaselineSample),
  }
}
