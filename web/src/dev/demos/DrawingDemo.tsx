import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { STROKE_COMPRESSION_ENABLED } from '../../drawing/constants'
import { estimateStrokePointsPayloadBytes } from '../../drawing/strokeCompression'
import {
  emptyStrokeTrafficSnapshot,
  type StrokeTrafficSnapshot,
} from '../../drawing/strokeTraffic'
import type { Stroke, StrokePoint } from '../../drawing/types'
import DrawingBoard from '../../game/DrawingBoard'
import { ChunkyButton, Pill } from '../../ui/primitives'
import { DEMO_TURN_SECONDS, MOCK_ENTRIES } from './drawing/constants'

type DemoPhase = 'awaitingStart' | 'inProgress'

export default function DrawingDemo() {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<DemoPhase>('awaitingStart')
  const [entryIndex, setEntryIndex] = useState(0)
  const [strokeBuffer, setStrokeBuffer] = useState<Stroke[]>([])
  const [liveStroke, setLiveStroke] = useState<Stroke | null>(null)
  const [timeLeft, setTimeLeft] = useState(DEMO_TURN_SECONDS)
  const [watcherReplayNonce, setWatcherReplayNonce] = useState(0)
  const [strokeTraffic, setStrokeTraffic] = useState<StrokeTrafficSnapshot>(
    emptyStrokeTrafficSnapshot(),
  )
  const [clearNonce, setClearNonce] = useState(0)

  const entry = MOCK_ENTRIES[entryIndex % MOCK_ENTRIES.length]
  const inProgress = phase === 'inProgress'

  useEffect(() => {
    if (!inProgress) {
      return
    }
    const id = window.setInterval(() => {
      setTimeLeft((seconds) => Math.max(0, seconds - 1))
    }, 1000)
    return () => {
      window.clearInterval(id)
    }
  }, [inProgress])

  const resetTraffic = useCallback(() => {
    setStrokeTraffic(emptyStrokeTrafficSnapshot())
  }, [])

  const handleStart = () => {
    setPhase('inProgress')
    setTimeLeft(DEMO_TURN_SECONDS)
    setStrokeBuffer([])
    setLiveStroke(null)
    resetTraffic()
    setClearNonce((nonce) => nonce + 1)
  }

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
      const bytes = JSON.stringify({
        type: 'strokePoints',
        payload: { id: strokeId, points },
      }).length
      setStrokeTraffic((prev) => ({
        ...prev,
        actual: {
          messages: prev.actual.messages + 1,
          points: prev.actual.points + points.length,
          bytes: prev.actual.bytes + bytes,
        },
        compressionEnabled: STROKE_COMPRESSION_ENABLED,
      }))
    },
    [],
  )

  const handleRawSample = useCallback(
    (strokeId: string, point: StrokePoint) => {
      setStrokeTraffic((prev) => ({
        ...prev,
        baseline: {
          messages: prev.baseline.messages + 1,
          points: prev.baseline.points + 1,
          bytes:
            prev.baseline.bytes +
            estimateStrokePointsPayloadBytes(strokeId, [point]),
        },
        compressionEnabled: STROKE_COMPRESSION_ENABLED,
      }))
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
    resetTraffic()
    setClearNonce((nonce) => nonce + 1)
  }, [resetTraffic])

  const handleGotIt = () => {
    setPhase('awaitingStart')
    setStrokeBuffer([])
    setLiveStroke(null)
    resetTraffic()
    setClearNonce((nonce) => nonce + 1)
    setEntryIndex((index) => (index + 1) % MOCK_ENTRIES.length)
  }

  const handleReconnect = () => {
    setWatcherReplayNonce((nonce) => nonce + 1)
  }

  const describerActions = {
    onStrokeStart: handleStrokeStart,
    onStrokePoints: handleStrokePoints,
    onStrokeEnd: handleStrokeEnd,
    onFill: handleFill,
    onUndo: handleUndo,
    onClear: handleClear,
    onRawSample: handleRawSample,
  }

  const watcherActions = {
    onStrokeStart: handleStrokeStart,
    onStrokePoints: handleStrokePoints,
    onStrokeEnd: handleStrokeEnd,
    onFill: handleFill,
    onUndo: handleUndo,
    onClear: handleClear,
  }

  return (
    <div className="bg-cream text-ink flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 md:px-10">
        <Pill className="bg-toy-purple text-[15px] text-white md:text-[17px]">
          {t('demo.drawing.banner')}
        </Pill>
        <div className="bg-ink text-cream rounded-full px-5 py-2 text-[20px] font-bold tabular-nums md:text-[22px]">
          ⏱ {timeLeft}s
        </div>
        {!inProgress && (
          <div className="text-ink-muted text-sm font-semibold">
            {t('demo.drawing.awaitingStart')}
          </div>
        )}
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-8 px-4 pb-6 md:flex-row md:gap-6 md:px-10 md:pb-8">
        <section className="flex min-h-[320px] flex-1 flex-col items-center gap-4 md:min-h-0">
          <h2 className="text-ink-muted self-start text-sm font-bold tracking-wide uppercase">
            {t('demo.drawing.describerPane')}
          </h2>
          {inProgress && (
            <div className="border-ink bg-toy-yellow w-full max-w-xl rounded-[28px] border-[6px] px-8 py-5 text-center shadow-[9px_9px_0_#1a1a2e]">
              <div className="text-ink-muted mb-1.5 text-sm font-bold tracking-widest">
                {t('flow.play.describeThis')}
              </div>
              <div className="text-[28px] font-bold md:text-[32px]">
                {entry}
              </div>
            </div>
          )}
          <DrawingBoard
            isDescriber
            active={inProgress}
            strokes={strokeBuffer}
            liveStroke={liveStroke}
            strokeTraffic={strokeTraffic}
            clearNonce={clearNonce}
            {...describerActions}
          />
          {inProgress ? (
            <ChunkyButton
              className="rounded-3xl border-[6px] px-14 py-5 text-3xl shadow-[7px_7px_0_#1a1a2e]"
              onClick={handleGotIt}
            >
              {t('flow.play.gotIt')}
            </ChunkyButton>
          ) : (
            <ChunkyButton
              className="rounded-3xl border-[6px] px-14 py-5 text-3xl shadow-[7px_7px_0_#1a1a2e]"
              onClick={handleStart}
            >
              {t('demo.drawing.start')}
            </ChunkyButton>
          )}
        </section>

        <section className="flex min-h-[320px] flex-1 flex-col items-center gap-4 md:min-h-0">
          <h2 className="text-ink-muted self-start text-sm font-bold tracking-wide uppercase">
            {t('demo.drawing.watcherPane')}
          </h2>
          <DrawingBoard
            isDescriber={false}
            active={inProgress}
            replayNonce={watcherReplayNonce}
            clearNonce={clearNonce}
            strokes={strokeBuffer}
            liveStroke={liveStroke}
            {...watcherActions}
          />
          <button
            type="button"
            className="border-ink cursor-pointer self-center rounded-2xl border-4 bg-white px-5 py-2.5 text-base font-bold shadow-[4px_4px_0_#1a1a2e] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!inProgress || strokeBuffer.length === 0}
            onClick={handleReconnect}
          >
            {t('demo.drawing.reconnect')}
          </button>
        </section>
      </main>
    </div>
  )
}
