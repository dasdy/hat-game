import { CanvasStore } from '../drawing/canvasStore'
import type { GameActions } from '../game/gameActions'
import { foldSnapshot } from '../game/foldGameEvent'
import type {
  GameTransport,
  GameTransportHandlers,
} from '../game/GameTransport'
import { emptyGameView, type GameView } from '../game/gameView'
import type { Command, PlayFormat } from '../game/protocol'
import { drawingCanvasKey } from './drawingCanvasKey'
import {
  createLocalGame,
  dispatch,
  persistState,
  restoreState,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import { startLocalTurnClock, type TurnClockStop } from './localTurnClock'
import { shuffle, type ShuffleFn } from './engine/util'

// E2E pins the identity rotation order (issue 71, ADR 0015) so Local-game scoring and handoff
// assertions stay reproducible against the real build, mirroring the server's
// HAT_DETERMINISTIC_ROTATION seam. Local games are pure client-side, so there is no server env to
// read: key off navigator.webdriver, which is true only under browser automation and never for
// real players.
const identityShuffle: ShuffleFn = (items) => [...items]

function rotationShuffle(): ShuffleFn {
  return navigator.webdriver ? identityShuffle : shuffle
}

/** In-process transport for Local games (issues 14–15, ADR 0006). */
export class LocalEngineTransport implements GameTransport {
  private state: LocalEngineState
  private view: GameView = emptyGameView
  private handlers: GameTransportHandlers | null = null
  private readonly commandSink: GameActions
  private readonly canvas = new CanvasStore()
  private turnClockStop: TurnClockStop | null = null

  constructor(state: LocalEngineState) {
    this.state = state
    this.view = this.rebuildView()
    this.commandSink = this.buildCommandSink()
  }

  static restore(): LocalEngineTransport | null {
    const restored = restoreState()
    if (!restored) {
      return null
    }
    return new LocalEngineTransport(restored)
  }

  getActions(): GameActions {
    return this.commandSink
  }

  subscribe(handlers: GameTransportHandlers): () => void {
    this.handlers = handlers
    handlers.onState(this.view)
    this.emitCanvas()
    this.turnClockStop = startLocalTurnClock(
      () => this.state,
      (state) => {
        this.applyState(state)
      },
    )
    return () => {
      this.handlers = null
      this.turnClockStop?.()
      this.turnClockStop = null
    }
  }

  getSnapshot(): GameView | null {
    return this.view
  }

  send(command: Command): boolean {
    this.runCommand(command)
    return true
  }

  getState(): LocalEngineState {
    return this.state
  }

  private rebuildView(): GameView {
    const snapshot = toSnapshot(this.state, this.state.activePlayerId)
    const view = foldSnapshot(emptyGameView, snapshot)
    return {
      ...view,
      youId: this.state.activePlayerId,
      seatedPlayerIds: this.state.players.map((player) => player.id),
      turnPenaltyCount: this.state.turnPenaltyCount,
    }
  }

  private applyState(state: LocalEngineState): void {
    const prev = this.state
    this.maybeClearCanvas(prev, state)
    this.state = state
    this.view = this.rebuildView()
    persistState(this.state)
    this.handlers?.onState(this.view)
  }

  private maybeClearCanvas(
    prev: LocalEngineState,
    next: LocalEngineState,
  ): void {
    if (drawingCanvasKey(prev) === drawingCanvasKey(next)) {
      return
    }
    this.canvas.clear()
    this.emitCanvas()
  }

  private runCommand(command: Command): void {
    // Inject the real shuffle so live Local games randomize the Turn-rotation order at Play start
    // (issue 71, ADR 0015); the engine core defaults to a deterministic identity shuffle.
    const result = dispatch(this.state, command, Date.now(), rotationShuffle())
    if (!result.ok) {
      this.handlers?.onError?.(result.code)
      return
    }
    this.applyState(result.state)
  }

  private canDraw(): boolean {
    return this.state.activePlayerId === this.state.describerId
  }

  private emitCanvas(): void {
    this.handlers?.onCanvas?.(this.canvas.getView())
  }

  private buildCommandSink(): GameActions {
    return {
      pickTeam: (teamId) => {
        this.send({ type: 'pickTeam', payload: { teamId } })
      },
      assignTeam: (playerId, teamId) => {
        this.send({
          type: 'assignTeam',
          payload: { playerId, teamId },
        })
      },
      renameTeam: (teamId, name) => {
        this.send({ type: 'renameTeam', payload: { teamId, name } })
      },
      addTeam: (name) => {
        this.send({ type: 'addTeam', payload: { name } })
      },
      removeTeam: (teamId) => {
        this.send({ type: 'removeTeam', payload: { teamId } })
      },
      updateSettings: (payload) => {
        this.send({ type: 'updateSettings', payload })
      },
      setPlayFormat: (playFormat: PlayFormat) => {
        this.send({ type: 'setPlayFormat', payload: { playFormat } })
      },
      resetAssignments: () => {
        this.send({ type: 'resetAssignments' })
      },
      shuffleAssignments: () => {
        this.send({ type: 'shuffleAssignments' })
      },
      lockRoster: () => {
        this.send({ type: 'lockRoster' })
      },
      rematch: () => {
        this.send({ type: 'rematch' })
      },
      submitEntry: (text) => {
        this.send({ type: 'submitEntry', payload: { text } })
      },
      editEntry: (id, text) => {
        this.send({ type: 'editEntry', payload: { id, text } })
      },
      removeEntry: (id) => {
        this.send({ type: 'removeEntry', payload: { id } })
      },
      startPlay: () => {
        this.send({ type: 'startPlay' })
      },
      startNextRound: () => {
        this.send({ type: 'startNextRound' })
      },
      startTurn: () => {
        this.send({ type: 'startTurn' })
      },
      gotIt: (guesserId) => {
        this.send({
          type: 'gotIt',
          ...(guesserId ? { payload: { guesserId } } : {}),
        })
      },
      penalty: () => {
        this.send({ type: 'penalty' })
      },
      confirmTurnRecap: () => {
        this.send({ type: 'confirmTurnRecap' })
      },
      reviseTurnOutcome: (revisions) => {
        this.send({ type: 'reviseTurnOutcome', payload: { revisions } })
      },
      addPlayer: (nickname) => {
        this.send({ type: 'addPlayer', payload: { nickname } })
      },
      removePlayer: (playerId) => {
        this.send({ type: 'removePlayer', payload: { playerId } })
      },
      renamePlayer: (playerId, name) => {
        this.send({ type: 'renamePlayer', payload: { playerId, name } })
      },
      activatePlayer: (playerId) => {
        this.send({ type: 'activatePlayer', payload: { playerId } })
      },
      strokeStart: (stroke) => {
        if (!this.canDraw()) {
          return
        }
        this.canvas.strokeStart(stroke)
        this.emitCanvas()
      },
      strokePoints: (strokeId, points) => {
        if (!this.canDraw()) {
          return
        }
        this.canvas.strokePoints(strokeId, points)
        this.emitCanvas()
      },
      strokeEnd: (stroke) => {
        if (!this.canDraw()) {
          return
        }
        this.canvas.strokeEnd(stroke)
        this.emitCanvas()
      },
      strokeFill: (stroke) => {
        if (!this.canDraw()) {
          return
        }
        this.canvas.strokeFill(stroke)
        this.emitCanvas()
      },
      strokeUndo: () => {
        if (!this.canDraw()) {
          return
        }
        this.canvas.strokeUndo()
        this.emitCanvas()
      },
      strokeClear: () => {
        if (!this.canDraw()) {
          return
        }
        this.canvas.strokeClear()
        this.emitCanvas()
      },
      recordStrokeBaselineSample: () => undefined,
    }
  }
}

export function createLocalEngineTransport(
  hostNickname: string,
): LocalEngineTransport {
  const transport = new LocalEngineTransport(createLocalGame(hostNickname))
  persistState(transport.getState())
  return transport
}

export function restoreLocalEngineTransport(): LocalEngineTransport | null {
  return LocalEngineTransport.restore()
}
