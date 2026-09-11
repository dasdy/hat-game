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
  RenamePlayerPayload,
  RenameTeamPayload,
  SetPlayFormatPayload,
  SubmitEntryPayload,
  EditEntryPayload,
  RemoveEntryPayload,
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

export function pickTeam(
  ctx: ConnectionCommandContext,
  teamId: string,
): boolean {
  return ctx.send({
    type: 'pickTeam',
    payload: { teamId } satisfies PickTeamPayload,
  })
}

export function assignTeam(
  ctx: ConnectionCommandContext,
  playerId: string,
  teamId: string,
): boolean {
  return ctx.send({
    type: 'assignTeam',
    payload: { playerId, teamId } satisfies AssignTeamPayload,
  })
}

export function renameTeam(
  ctx: ConnectionCommandContext,
  teamId: string,
  name: string,
): boolean {
  return ctx.send({
    type: 'renameTeam',
    payload: { teamId, name } satisfies RenameTeamPayload,
  })
}

export function renamePlayer(
  ctx: ConnectionCommandContext,
  playerId: string,
  name: string,
): boolean {
  return ctx.send({
    type: 'renamePlayer',
    payload: { playerId, name } satisfies RenamePlayerPayload,
  })
}

export function addTeam(ctx: ConnectionCommandContext, name?: string): boolean {
  return ctx.send({
    type: 'addTeam',
    payload: { name } satisfies AddTeamPayload,
  })
}

export function removeTeam(
  ctx: ConnectionCommandContext,
  teamId: string,
): boolean {
  return ctx.send({
    type: 'removeTeam',
    payload: { teamId } satisfies RemoveTeamPayload,
  })
}

export function updateSettings(
  ctx: ConnectionCommandContext,
  payload: UpdateSettingsPayload,
): boolean {
  return ctx.send({ type: 'updateSettings', payload })
}

export function setPlayFormat(
  ctx: ConnectionCommandContext,
  playFormat: PlayFormat,
): boolean {
  return ctx.send({
    type: 'setPlayFormat',
    payload: { playFormat } satisfies SetPlayFormatPayload,
  })
}

// resetAssignments and shuffleAssignments are the Host's bulk roster commands (issue 96). Both
// are payloadless: they act on the whole roster, and the Configuration/Teams gates are read off
// the Game. The server answers with one playerTeamChanged per moved Player, so nothing here needs
// a new fold branch.
export function resetAssignments(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'resetAssignments' })
}

export function shuffleAssignments(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'shuffleAssignments' })
}

export function lockRoster(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'lockRoster' })
}

export function submitEntry(
  ctx: ConnectionCommandContext,
  text: string,
): boolean {
  return ctx.send({
    type: 'submitEntry',
    payload: { text } satisfies SubmitEntryPayload,
  })
}

export function editEntry(
  ctx: ConnectionCommandContext,
  id: string,
  text: string,
): boolean {
  return ctx.send({
    type: 'editEntry',
    payload: { id, text } satisfies EditEntryPayload,
  })
}

export function removeEntry(
  ctx: ConnectionCommandContext,
  id: string,
): boolean {
  return ctx.send({
    type: 'removeEntry',
    payload: { id } satisfies RemoveEntryPayload,
  })
}

export function startPlay(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'startPlay' })
}

export function startNextRound(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'startNextRound' })
}

export function startTurn(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'startTurn' })
}

export function gotIt(
  ctx: ConnectionCommandContext,
  guesserId?: string,
): boolean {
  return ctx.send(
    guesserId
      ? { type: 'gotIt', payload: { guesserId } satisfies GotItPayload }
      : { type: 'gotIt' },
  )
}

export function penalty(ctx: ConnectionCommandContext): boolean {
  const view = ctx.getView()
  if (!view.turn?.entry) {
    return false
  }
  logConnection('penalty_send', {
    gameId: ctx.gameId,
    hatSize: view.hatSize,
  })
  return ctx.send({ type: 'penalty' })
}

export function confirmTurnRecap(ctx: ConnectionCommandContext): boolean {
  return ctx.send({ type: 'confirmTurnRecap' })
}

export function reviseTurnOutcome(
  ctx: ConnectionCommandContext,
  revisions: ReviseTurnOutcomePayload['revisions'],
): boolean {
  return ctx.send({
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
): boolean {
  return ctx.send({
    type: 'addPlayer',
    payload: { nickname } satisfies AddPlayerPayload,
  })
}

export function removePlayer(
  ctx: ConnectionCommandContext,
  playerId: string,
): boolean {
  return ctx.send({
    type: 'removePlayer',
    payload: { playerId } satisfies RemovePlayerPayload,
  })
}

export function activatePlayer(
  ctx: ConnectionCommandContext,
  playerId: string,
): boolean {
  const view = ctx.getView()
  ctx.setPendingActivation({ previousYouId: view.youId })
  persistActivePlayer(ctx.gameId, playerId)
  ctx.setView(foldOptimisticActivation(view, playerId))
  ctx.emit()
  return ctx.send({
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
      return pickTeam(ctx, (command.payload as PickTeamPayload).teamId)
    case 'assignTeam': {
      const p = command.payload as AssignTeamPayload
      return assignTeam(ctx, p.playerId, p.teamId)
    }
    case 'renameTeam': {
      const p = command.payload as RenameTeamPayload
      return renameTeam(ctx, p.teamId, p.name)
    }
    case 'renamePlayer': {
      const p = command.payload as RenamePlayerPayload
      return renamePlayer(ctx, p.playerId, p.name)
    }
    case 'addTeam':
      return addTeam(ctx, (command.payload as AddTeamPayload | undefined)?.name)
    case 'removeTeam':
      return removeTeam(ctx, (command.payload as RemoveTeamPayload).teamId)
    case 'updateSettings':
      return updateSettings(ctx, command.payload as UpdateSettingsPayload)
    case 'setPlayFormat':
      return setPlayFormat(
        ctx,
        (command.payload as SetPlayFormatPayload).playFormat,
      )
    case 'resetAssignments':
      return resetAssignments(ctx)
    case 'shuffleAssignments':
      return shuffleAssignments(ctx)
    case 'lockRoster':
      return lockRoster(ctx)
    case 'submitEntry':
      return submitEntry(ctx, (command.payload as SubmitEntryPayload).text)
    case 'editEntry': {
      const payload = command.payload as EditEntryPayload
      return editEntry(ctx, payload.id, payload.text)
    }
    case 'removeEntry':
      return removeEntry(ctx, (command.payload as RemoveEntryPayload).id)
    case 'startPlay':
      return startPlay(ctx)
    case 'startNextRound':
      return startNextRound(ctx)
    case 'startTurn':
      return startTurn(ctx)
    case 'gotIt':
      return gotIt(
        ctx,
        (command.payload as GotItPayload | undefined)?.guesserId,
      )
    case 'penalty':
      return penalty(ctx)
    case 'addPlayer':
      return addPlayer(ctx, (command.payload as AddPlayerPayload).nickname)
    case 'removePlayer':
      return removePlayer(
        ctx,
        (command.payload as RemovePlayerPayload).playerId,
      )
    case 'activatePlayer':
      return activatePlayer(
        ctx,
        (command.payload as ActivatePlayerPayload).playerId,
      )
    // The stroke/join/snapshot group is relayed verbatim. So are the developer-mode commands
    // (issue 78, ADR 0017): the server honors them only when started with HAT_DEV_MODE, otherwise
    // it answers UNKNOWN_COMMAND — no client-side gating needed here.
    case 'join':
    case 'requestSnapshot':
    case 'reclaimSeats':
    case 'strokeStart':
    case 'strokePoints':
    case 'strokeEnd':
    case 'strokeFill':
    case 'strokeUndo':
    case 'strokeClear':
    case 'devSkipTimer':
    case 'devJumpToRound':
    case 'devJumpToFinished':
    case 'devDemoFinished':
    case 'devFillEntries':
      return ctx.send(command)
    default:
      return false
  }
}
