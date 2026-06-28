import type { Stroke, StrokePoint } from '../drawing/types'
import { logConnection } from '../observability'
import type { CanvasSync } from './canvasSync'
import { persistActivePlayer } from './gamePersistence'
import { foldOptimisticActivation } from './foldGameEvent'
import type { GameView } from './gameView'
import type {
  ActivatePlayerPayload,
  AddPlayerPayload,
  AddTeamPayload,
  AssignTeamPayload,
  Command,
  GotItPayload,
  PickTeamPayload,
  PlayFormat,
  ReviseTurnOutcomePayload,
  RemoveTeamPayload,
  RemovePlayerPayload,
  RenameTeamPayload,
  SetPlayFormatPayload,
  SubmitEntryPayload,
  UpdateSettingsPayload,
} from './protocol'

type SendFn = (command: Command) => boolean

export interface ConnectionCommandContext {
  gameId: string
  send: SendFn
  getView: () => GameView
  setView: (view: GameView) => void
  emit: () => void
  setPendingActivation: (value: { previousYouId: string | null } | null) => void
  canvas: CanvasSync
}

export function pickTeam(ctx: ConnectionCommandContext, teamId: string): void {
  ctx.send({
    type: 'pickTeam',
    payload: { teamId } satisfies PickTeamPayload,
  })
}

export function assignTeam(
  ctx: ConnectionCommandContext,
  playerId: string,
  teamId: string,
): void {
  ctx.send({
    type: 'assignTeam',
    payload: { playerId, teamId } satisfies AssignTeamPayload,
  })
}

export function renameTeam(
  ctx: ConnectionCommandContext,
  teamId: string,
  name: string,
): void {
  ctx.send({
    type: 'renameTeam',
    payload: { teamId, name } satisfies RenameTeamPayload,
  })
}

export function addTeam(ctx: ConnectionCommandContext, name?: string): void {
  ctx.send({ type: 'addTeam', payload: { name } satisfies AddTeamPayload })
}

export function removeTeam(
  ctx: ConnectionCommandContext,
  teamId: string,
): void {
  ctx.send({
    type: 'removeTeam',
    payload: { teamId } satisfies RemoveTeamPayload,
  })
}

export function updateSettings(
  ctx: ConnectionCommandContext,
  payload: UpdateSettingsPayload,
): void {
  ctx.send({ type: 'updateSettings', payload })
}

export function setPlayFormat(
  ctx: ConnectionCommandContext,
  playFormat: PlayFormat,
): void {
  ctx.send({
    type: 'setPlayFormat',
    payload: { playFormat } satisfies SetPlayFormatPayload,
  })
}

export function lockRoster(ctx: ConnectionCommandContext): void {
  ctx.send({ type: 'lockRoster' })
}

export function submitEntry(ctx: ConnectionCommandContext, text: string): void {
  ctx.send({
    type: 'submitEntry',
    payload: { text } satisfies SubmitEntryPayload,
  })
}

export function startPlay(ctx: ConnectionCommandContext): void {
  ctx.send({ type: 'startPlay' })
}

export function startNextRound(ctx: ConnectionCommandContext): void {
  ctx.send({ type: 'startNextRound' })
}

export function startTurn(ctx: ConnectionCommandContext): void {
  ctx.send({ type: 'startTurn' })
}

export function gotIt(ctx: ConnectionCommandContext, guesserId?: string): void {
  ctx.send(
    guesserId
      ? { type: 'gotIt', payload: { guesserId } satisfies GotItPayload }
      : { type: 'gotIt' },
  )
}

export function penalty(ctx: ConnectionCommandContext): void {
  const view = ctx.getView()
  if (!view.turn?.entry) {
    return
  }
  logConnection('penalty_send', {
    gameId: ctx.gameId,
    hatSize: view.hatSize,
  })
  ctx.send({ type: 'penalty' })
}

export function confirmTurnRecap(ctx: ConnectionCommandContext): void {
  ctx.send({ type: 'confirmTurnRecap' })
}

export function reviseTurnOutcome(
  ctx: ConnectionCommandContext,
  revisions: ReviseTurnOutcomePayload['revisions'],
): void {
  ctx.send({
    type: 'reviseTurnOutcome',
    payload: { revisions } satisfies ReviseTurnOutcomePayload,
  })
}

export function strokeStart(
  ctx: ConnectionCommandContext,
  stroke: Stroke,
): void {
  ctx.canvas.strokeStart(stroke, ctx.send)
}

export function strokePoints(
  ctx: ConnectionCommandContext,
  strokeId: string,
  points: StrokePoint[],
): void {
  ctx.canvas.strokePoints(strokeId, points, ctx.send)
}

export function recordStrokeBaselineSample(
  ctx: ConnectionCommandContext,
  strokeId: string,
  point: StrokePoint,
): void {
  ctx.canvas.recordStrokeBaselineSample(strokeId, point)
}

export function strokeEnd(ctx: ConnectionCommandContext, stroke: Stroke): void {
  ctx.canvas.strokeEnd(stroke, ctx.send)
}

export function strokeFill(
  ctx: ConnectionCommandContext,
  stroke: Stroke,
): void {
  ctx.canvas.strokeFill(stroke, ctx.send)
}

export function strokeUndo(ctx: ConnectionCommandContext): void {
  ctx.canvas.strokeUndo(ctx.send)
}

export function strokeClear(ctx: ConnectionCommandContext): void {
  ctx.canvas.strokeClear(ctx.send)
}

export function addPlayer(
  ctx: ConnectionCommandContext,
  nickname: string,
): void {
  ctx.send({
    type: 'addPlayer',
    payload: { nickname } satisfies AddPlayerPayload,
  })
}

export function removePlayer(
  ctx: ConnectionCommandContext,
  playerId: string,
): void {
  ctx.send({
    type: 'removePlayer',
    payload: { playerId } satisfies RemovePlayerPayload,
  })
}

export function activatePlayer(
  ctx: ConnectionCommandContext,
  playerId: string,
): void {
  const view = ctx.getView()
  ctx.setPendingActivation({ previousYouId: view.youId })
  persistActivePlayer(ctx.gameId, playerId)
  ctx.setView(foldOptimisticActivation(view, playerId))
  ctx.emit()
  ctx.send({
    type: 'activatePlayer',
    payload: { playerId } satisfies ActivatePlayerPayload,
  })
}

/** Generic command dispatch for GameTransport.send (issue 40). */
export function sendCommand(
  ctx: ConnectionCommandContext,
  command: Command,
): boolean {
  switch (command.type) {
    case 'pickTeam':
      pickTeam(ctx, (command.payload as PickTeamPayload).teamId)
      return true
    case 'assignTeam': {
      const p = command.payload as AssignTeamPayload
      assignTeam(ctx, p.playerId, p.teamId)
      return true
    }
    case 'renameTeam': {
      const p = command.payload as RenameTeamPayload
      renameTeam(ctx, p.teamId, p.name)
      return true
    }
    case 'addTeam':
      addTeam(ctx, (command.payload as AddTeamPayload | undefined)?.name)
      return true
    case 'removeTeam':
      removeTeam(ctx, (command.payload as RemoveTeamPayload).teamId)
      return true
    case 'updateSettings':
      updateSettings(ctx, command.payload as UpdateSettingsPayload)
      return true
    case 'setPlayFormat':
      setPlayFormat(ctx, (command.payload as SetPlayFormatPayload).playFormat)
      return true
    case 'lockRoster':
      lockRoster(ctx)
      return true
    case 'submitEntry':
      submitEntry(ctx, (command.payload as SubmitEntryPayload).text)
      return true
    case 'startPlay':
      return ctx.send({ type: 'startPlay' })
    case 'startNextRound':
      startNextRound(ctx)
      return true
    case 'startTurn':
      startTurn(ctx)
      return true
    case 'gotIt':
      gotIt(ctx, (command.payload as GotItPayload | undefined)?.guesserId)
      return true
    case 'penalty':
      penalty(ctx)
      return true
    case 'addPlayer':
      addPlayer(ctx, (command.payload as AddPlayerPayload).nickname)
      return true
    case 'removePlayer':
      removePlayer(ctx, (command.payload as RemovePlayerPayload).playerId)
      return true
    case 'activatePlayer':
      activatePlayer(ctx, (command.payload as ActivatePlayerPayload).playerId)
      return true
    case 'join':
    case 'requestSnapshot':
    case 'reclaimSeats':
    case 'strokeStart':
    case 'strokePoints':
    case 'strokeEnd':
    case 'strokeFill':
    case 'strokeUndo':
    case 'strokeClear':
      return ctx.send(command)
    default:
      return false
  }
}
