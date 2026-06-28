import type { GameActions } from '../game/gameActions'
import { foldSnapshot } from '../game/foldGameEvent'
import type {
  GameTransport,
  GameTransportHandlers,
} from '../game/GameTransport'
import { emptyGameView, type GameView } from '../game/gameView'
import type { Command, PlayFormat } from '../game/protocol'
import {
  createLocalGame,
  dispatch,
  persistState,
  restoreState,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import { startLocalTurnClock, type TurnClockStop } from './localTurnClock'

/** In-process transport for Local games (issues 14–15, ADR 0006). */
export class LocalEngineTransport implements GameTransport {
  private state: LocalEngineState
  private view: GameView = emptyGameView
  private handlers: GameTransportHandlers | null = null
  private readonly commandSink: GameActions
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

  send(command: Command): void {
    this.runCommand(command)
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
    }
  }

  private applyState(state: LocalEngineState): void {
    this.state = state
    this.view = this.rebuildView()
    persistState(this.state)
    this.handlers?.onState(this.view)
  }

  private runCommand(command: Command): void {
    const result = dispatch(this.state, command)
    if (!result.ok) {
      this.handlers?.onError?.(result.code)
      return
    }
    this.applyState(result.state)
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
      lockRoster: () => {
        this.send({ type: 'lockRoster' })
      },
      submitEntry: (text) => {
        this.send({ type: 'submitEntry', payload: { text } })
      },
      startPlay: () => {
        this.send({ type: 'startPlay' })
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
        this.handlers?.onError?.('WRONG_STAGE')
      },
      addPlayer: (nickname) => {
        this.send({ type: 'addPlayer', payload: { nickname } })
      },
      removePlayer: (playerId) => {
        this.send({ type: 'removePlayer', payload: { playerId } })
      },
      activatePlayer: (playerId) => {
        this.send({ type: 'activatePlayer', payload: { playerId } })
      },
      strokeStart: () => undefined,
      strokePoints: () => undefined,
      strokeEnd: () => undefined,
      strokeFill: () => undefined,
      strokeUndo: () => undefined,
      strokeClear: () => undefined,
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
