import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { emptyCanvasView } from '../drawing/canvasStore'
import type { CanvasView } from '../game/connection'
import type { GameActions } from '../game/gameActions'
import { bindDevActions, type DevActions } from '../game/devActions'
import type { GameView } from '../game/gameView'
import {
  createLocalEngineTransport,
  restoreLocalEngineTransport,
  type LocalEngineTransport,
} from './LocalEngineTransport'
import { useLocalReaper } from './useLocalReaper'

export interface UseLocalGameResult {
  view: GameView | null
  errorCode: string | null
  actions: GameActions
  devActions: DevActions
  canvas: CanvasView
}

export function useLocalGame(
  hostNickname: string,
  resume: boolean,
  onDiscarded: () => void,
): UseLocalGameResult {
  const [view, setView] = useState<GameView | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [canvas, setCanvas] = useState<CanvasView>(emptyCanvasView)
  const transportRef = useRef<LocalEngineTransport | null>(null)

  // Latest-ref so a new onDiscarded identity (e.g. a parent useCallback over `t`, which changes
  // on a language switch) never re-runs the transport effect. Re-running it with resume=false
  // would create a fresh game and persist it over the current one.
  const onDiscardedRef = useRef(onDiscarded)
  useEffect(() => {
    onDiscardedRef.current = onDiscarded
  })
  const discard = useCallback(() => {
    onDiscardedRef.current()
  }, [])

  useLocalReaper(discard)

  useEffect(() => {
    const transport = resume
      ? restoreLocalEngineTransport()
      : createLocalEngineTransport(hostNickname)
    if (!transport) {
      discard()
      return
    }
    transportRef.current = transport
    const unsubscribe = transport.subscribe({
      onState: (next) => {
        setView(next)
        setErrorCode(null)
      },
      onError: setErrorCode,
      onCanvas: setCanvas,
    })
    return () => {
      unsubscribe()
      transportRef.current = null
    }
  }, [hostNickname, resume, discard])

  const actions = useMemo(
    () =>
      bindLocalActions({
        get current() {
          return transportRef.current
        },
      }),
    [],
  )

  const devActions = useMemo(
    () =>
      bindDevActions({
        get current() {
          return transportRef.current
        },
      }),
    [],
  )

  return { view, errorCode, actions, devActions, canvas }
}

function bindLocalActions(transportRef: {
  current: LocalEngineTransport | null
}): GameActions {
  const send = (fn: (actions: GameActions) => void) => {
    const actions = transportRef.current?.getActions()
    if (actions) {
      fn(actions)
    }
  }
  return {
    pickTeam: (teamId) => {
      send((actions) => {
        actions.pickTeam(teamId)
      })
    },
    assignTeam: (playerId, teamId) => {
      send((actions) => {
        actions.assignTeam(playerId, teamId)
      })
    },
    renameTeam: (teamId, name) => {
      send((actions) => {
        actions.renameTeam(teamId, name)
      })
    },
    addTeam: (name) => {
      send((actions) => {
        actions.addTeam(name)
      })
    },
    removeTeam: (teamId) => {
      send((actions) => {
        actions.removeTeam(teamId)
      })
    },
    updateSettings: (payload) => {
      send((actions) => {
        actions.updateSettings(payload)
      })
    },
    setPlayFormat: (playFormat) => {
      send((actions) => {
        actions.setPlayFormat(playFormat)
      })
    },
    resetAssignments: () => {
      send((actions) => {
        actions.resetAssignments()
      })
    },
    shuffleAssignments: () => {
      send((actions) => {
        actions.shuffleAssignments()
      })
    },
    lockRoster: () => {
      send((actions) => {
        actions.lockRoster()
      })
    },
    rematch: () => {
      send((actions) => {
        actions.rematch()
      })
    },
    submitEntry: (text) => {
      send((actions) => {
        actions.submitEntry(text)
      })
    },
    editEntry: (id, text) => {
      send((actions) => {
        actions.editEntry(id, text)
      })
    },
    removeEntry: (id) => {
      send((actions) => {
        actions.removeEntry(id)
      })
    },
    startPlay: () => {
      send((actions) => {
        actions.startPlay()
      })
    },
    startNextRound: () => {
      send((actions) => {
        actions.startNextRound()
      })
    },
    startTurn: () => {
      send((actions) => {
        actions.startTurn()
      })
    },
    gotIt: (guesserId) => {
      send((actions) => {
        actions.gotIt(guesserId)
      })
    },
    penalty: () => {
      send((actions) => {
        actions.penalty()
      })
    },
    confirmTurnRecap: () => {
      send((actions) => {
        actions.confirmTurnRecap()
      })
    },
    reviseTurnOutcome: (revisions) => {
      send((actions) => {
        actions.reviseTurnOutcome(revisions)
      })
    },
    addPlayer: (nickname) => {
      send((actions) => {
        actions.addPlayer(nickname)
      })
    },
    removePlayer: (playerId) => {
      send((actions) => {
        actions.removePlayer(playerId)
      })
    },
    renamePlayer: (playerId, name) => {
      send((actions) => {
        actions.renamePlayer(playerId, name)
      })
    },
    activatePlayer: (playerId) => {
      send((actions) => {
        actions.activatePlayer(playerId)
      })
    },
    strokeStart: (stroke) => {
      send((actions) => {
        actions.strokeStart(stroke)
      })
    },
    strokePoints: (strokeId, points) => {
      send((actions) => {
        actions.strokePoints(strokeId, points)
      })
    },
    strokeEnd: (stroke) => {
      send((actions) => {
        actions.strokeEnd(stroke)
      })
    },
    strokeFill: (stroke) => {
      send((actions) => {
        actions.strokeFill(stroke)
      })
    },
    strokeUndo: () => {
      send((actions) => {
        actions.strokeUndo()
      })
    },
    strokeClear: () => {
      send((actions) => {
        actions.strokeClear()
      })
    },
    recordStrokeBaselineSample: (strokeId, point) => {
      send((actions) => {
        actions.recordStrokeBaselineSample(strokeId, point)
      })
    },
  }
}
