import { useCallback, useEffect, useMemo, useState } from 'react'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { emptyStrokeTrafficSnapshot } from '../../drawing/strokeTraffic'
import type { Stroke, StrokePoint } from '../../drawing/types'
import type { GameView } from '../../game/gameView'
import DrawingPlayLayout from '../../game/play/DrawingPlayLayout'
import { DEMO_TURN_SECONDS, MOCK_ENTRIES } from './drawing/constants'

type DemoRole = 'describer' | 'guesser'

// Inert stub for the lobby/play actions this standalone demo does not exercise.
const noop = () => undefined

function drawingPlayView(
  role: DemoRole,
  entryText: string,
  deadline: number,
): GameView {
  return {
    joinCode: 'DEMO',
    stage: 'play',
    hostId: 'p1',
    youId: role === 'describer' ? 'p1' : 'p2',
    seatedPlayerIds: ['p1', 'p2', 'p3', 'p4'],
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: [
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: 't1',
        isHost: true,
        connected: true,
      },
      {
        id: 'p2',
        nickname: 'Theo',
        teamId: 't1',
        isHost: false,
        connected: true,
      },
      {
        id: 'p3',
        nickname: 'Iris',
        teamId: 't2',
        isHost: false,
        connected: true,
      },
      {
        id: 'p4',
        nickname: 'Jules',
        teamId: 't2',
        isHost: false,
        connected: true,
      },
    ],
    entriesPerPlayer: 0,
    myEntries: [],
    submissionProgress: null,
    hatSize: 11,
    round: 2,
    round2Mode: 'drawing',
    penaltyMode: 'easy',
    playFormat: 'teams',
    scores: { t1: 0, t2: 0 },
    roundScores: [
      { t1: 0, t2: 0 },
      { t1: 0, t2: 0 },
    ],
    intermissionDeadline: null,
    turnDurationsSec: [DEMO_TURN_SECONDS, DEMO_TURN_SECONDS, DEMO_TURN_SECONDS],
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    turnRecap: null,
    recapDeadline: null,
    turnPenaltyCount: 0,
    turnScore: 0,
    turn: {
      phase: 'inProgress',
      teamId: 't1',
      describerId: 'p1',
      deadline,
      entry: { id: 'e1', text: entryText },
    },
  }
}

export default function DrawingLayoutDemo() {
  const [role, setRole] = useState<DemoRole>('describer')
  const [entryIndex, setEntryIndex] = useState(0)
  const [strokeBuffer, setStrokeBuffer] = useState<Stroke[]>([])
  const [liveStroke, setLiveStroke] = useState<Stroke | null>(null)
  const [clearNonce, setClearNonce] = useState(0)
  const [deadline, setDeadline] = useState(
    () => Date.now() + DEMO_TURN_SECONDS * 1000,
  )
  const [now, setNow] = useState(() => Date.now())

  const entry = MOCK_ENTRIES[entryIndex % MOCK_ENTRIES.length]
  const view = useMemo(
    () => drawingPlayView(role, entry, deadline),
    [deadline, entry, role],
  )
  const isDescriber = role === 'describer'
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000))

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      window.clearInterval(id)
    }
  }, [])

  const handleStrokeStart = useCallback((stroke: Stroke) => {
    setLiveStroke(stroke)
  }, [])

  const handleStrokePoints = useCallback(
    (strokeId: string, points: StrokePoint[]) => {
      if (points.length === 0) {
        return
      }
      setLiveStroke((current) => {
        if (current?.id !== strokeId) {
          return current
        }
        return { ...current, points: [...current.points, ...points] }
      })
    },
    [],
  )

  const handleStrokeEnd = useCallback((stroke: Stroke) => {
    setStrokeBuffer((buffer) => [...buffer, stroke])
    setLiveStroke(null)
  }, [])

  const handleFill = useCallback((stroke: Stroke) => {
    setStrokeBuffer((buffer) => [...buffer, stroke])
  }, [])

  const handleUndo = useCallback(() => {
    setStrokeBuffer((buffer) => buffer.slice(0, -1))
  }, [])

  const handleClear = useCallback(() => {
    setStrokeBuffer([])
    setLiveStroke(null)
    setClearNonce((nonce) => nonce + 1)
  }, [])

  const actions = useMemo(
    () => ({
      pickTeam: noop,
      assignTeam: noop,
      renameTeam: noop,
      addTeam: noop,
      removeTeam: noop,
      updateSettings: noop,
      setPlayFormat: noop,
      resetAssignments: noop,
      shuffleAssignments: noop,
      lockRoster: noop,
      submitEntry: noop,
      editEntry: noop,
      removeEntry: noop,
      startPlay: noop,
      startNextRound: noop,
      startTurn: noop,
      gotIt: () => {
        setStrokeBuffer([])
        setLiveStroke(null)
        setClearNonce((nonce) => nonce + 1)
        setEntryIndex((index) => (index + 1) % MOCK_ENTRIES.length)
        setDeadline(Date.now() + DEMO_TURN_SECONDS * 1000)
      },
      penalty: noop,
      confirmTurnRecap: noop,
      reviseTurnOutcome: noop,
      addPlayer: noop,
      removePlayer: noop,
      renamePlayer: noop,
      activatePlayer: noop,
      strokeStart: handleStrokeStart,
      strokePoints: handleStrokePoints,
      strokeEnd: handleStrokeEnd,
      strokeFill: handleFill,
      strokeUndo: handleUndo,
      strokeClear: handleClear,
      recordStrokeBaselineSample: noop,
    }),
    [
      handleClear,
      handleFill,
      handleStrokeEnd,
      handleStrokePoints,
      handleStrokeStart,
      handleUndo,
    ],
  )

  return (
    <div className="bg-cream text-ink relative h-screen w-full overflow-auto">
      <div className="bg-cream/80 absolute top-4 right-4 z-10 flex items-center gap-3 rounded-lg px-2.5 py-1">
        <label className="flex items-center gap-2 text-sm font-bold">
          <span className="opacity-60">Role</span>
          <select
            className="border-ink rounded-lg border-2 bg-white px-2 py-1"
            value={role}
            onChange={(event) => {
              setRole(event.target.value as DemoRole)
            }}
          >
            <option value="describer">Describer</option>
            <option value="guesser">Guesser</option>
          </select>
        </label>
        <LanguageSwitcher />
      </div>

      <DrawingPlayLayout
        view={view}
        canvas={{ strokes: strokeBuffer, liveStroke, clearNonce }}
        actions={actions}
        strokeTraffic={emptyStrokeTrafficSnapshot()}
        isDescriber={isDescriber}
        isGuesser={!isDescriber}
        isFFA={false}
        youName={isDescriber ? 'Mara' : 'Theo'}
        describerName="Mara"
        teamName="Reds"
        remaining={remaining}
        ruleKey="flow.play.ruleDrawing"
        onLeave={() => {
          window.location.assign('/')
        }}
      />
    </div>
  )
}
