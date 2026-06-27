import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill, Sticker } from '../toybox/ui'
import { DRAWING_PALETTE, MEDIUM_BRUSH_WIDTH } from '../drawing/constants'
import DrawingSurface from '../drawing/DrawingSurface'
import type { Stroke, StrokePoint } from '../drawing/types'
import { DEMO_TURN_SECONDS, MOCK_ENTRIES } from './drawing/constants'

type DemoPhase = 'awaitingStart' | 'inProgress'

export default function DrawingDemo() {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<DemoPhase>('awaitingStart')
  const [entryIndex, setEntryIndex] = useState(0)
  const [strokeBuffer, setStrokeBuffer] = useState<Stroke[]>([])
  const [liveStroke, setLiveStroke] = useState<Stroke | null>(null)
  const [selectedColor, setSelectedColor] = useState<string>(DRAWING_PALETTE[0])
  const [timeLeft, setTimeLeft] = useState(DEMO_TURN_SECONDS)
  const [watcherReplayNonce, setWatcherReplayNonce] = useState(0)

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

  const handleStart = () => {
    setPhase('inProgress')
    setTimeLeft(DEMO_TURN_SECONDS)
    setStrokeBuffer([])
    setLiveStroke(null)
  }

  const handleStrokeStart = useCallback((stroke: Stroke) => {
    setLiveStroke(stroke)
  }, [])

  const handleStrokePoint = useCallback(
    (strokeId: string, point: StrokePoint) => {
      setLiveStroke((current) => {
        if (current?.id !== strokeId) {
          return current
        }
        return { ...current, points: [...current.points, point] }
      })
    },
    [],
  )

  const handleStrokeEnd = useCallback((stroke: Stroke) => {
    setStrokeBuffer((buffer) => [...buffer, stroke])
    setLiveStroke(null)
  }, [])

  const handleGotIt = () => {
    setPhase('awaitingStart')
    setStrokeBuffer([])
    setLiveStroke(null)
    setEntryIndex((index) => (index + 1) % MOCK_ENTRIES.length)
  }

  const handleReconnect = () => {
    setWatcherReplayNonce((nonce) => nonce + 1)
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
        {inProgress ? (
          <div className="border-ink rounded-full border-4 bg-white px-5 py-2 text-[15px] font-bold md:text-[17px]">
            {t('demo.drawing.honorReminder')}
          </div>
        ) : (
          <div className="text-sm font-semibold opacity-50">
            {t('demo.drawing.awaitingStart')}
          </div>
        )}
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-6 md:flex-row md:gap-6 md:px-10 md:pb-8">
        <section className="flex min-h-[320px] flex-1 flex-col gap-3 md:min-h-0">
          <h2 className="text-sm font-bold tracking-wide uppercase opacity-55">
            {t('demo.drawing.describerPane')}
          </h2>
          <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:gap-[18px]">
            <Sticker className="relative flex min-h-[240px] flex-1 flex-col overflow-hidden [background-image:repeating-linear-gradient(45deg,#faf6ea_0_14px,#fff_14px_28px)]">
              <DrawingSurface
                strokes={strokeBuffer}
                liveStroke={liveStroke}
                active={inProgress}
                tool="pen"
                color={selectedColor}
                brushWidth={MEDIUM_BRUSH_WIDTH}
                onStrokeStart={handleStrokeStart}
                onStrokePoint={handleStrokePoint}
                onStrokeEnd={handleStrokeEnd}
              />
            </Sticker>

            <div className="flex w-full flex-none flex-col gap-3 lg:w-52">
              <div className="border-ink bg-toy-yellow rounded-2xl border-4 p-3.5 text-center">
                <div className="text-[13px] font-bold opacity-55">
                  {t('toybox.scribble.youDraw')}
                </div>
                <div className="text-[24px] font-bold md:text-[26px]">
                  {entry}
                </div>
              </div>

              <div className="border-ink rounded-2xl border-4 bg-white p-3">
                <div className="mb-2 text-xs font-bold opacity-55">
                  {t('toybox.scribble.brush')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {DRAWING_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={t('demo.drawing.pickColor', { color })}
                      aria-pressed={selectedColor === color}
                      disabled={!inProgress}
                      onClick={() => {
                        setSelectedColor(color)
                      }}
                      className={`border-ink h-8 w-8 rounded-full border-[3px] transition-transform ${
                        selectedColor === color
                          ? 'ring-toy-purple scale-110 ring-2 ring-offset-2'
                          : ''
                      } ${!inProgress ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                      style={{ background: color }}
                    />
                  ))}
                </div>
                <div className="mt-2 text-xs font-semibold opacity-45">
                  {t('demo.drawing.brushSize')}
                </div>
              </div>

              {inProgress ? (
                <ChunkyButton
                  className="mt-auto rounded-2xl border-4 py-3.5"
                  onClick={handleGotIt}
                >
                  {t('toybox.scribble.gotIt')}
                </ChunkyButton>
              ) : (
                <ChunkyButton
                  className="mt-auto rounded-2xl border-4 py-3.5"
                  onClick={handleStart}
                >
                  {t('demo.drawing.start')}
                </ChunkyButton>
              )}
            </div>
          </div>
        </section>

        <section className="flex min-h-[320px] flex-1 flex-col gap-3 md:min-h-0">
          <h2 className="text-sm font-bold tracking-wide uppercase opacity-55">
            {t('demo.drawing.watcherPane')}
          </h2>
          <Sticker className="relative flex min-h-[240px] flex-1 flex-col overflow-hidden [background-image:repeating-linear-gradient(45deg,#faf6ea_0_14px,#fff_14px_28px)]">
            <DrawingSurface
              strokes={strokeBuffer}
              liveStroke={liveStroke}
              readOnly
              active={inProgress}
              tool="pen"
              color={selectedColor}
              brushWidth={MEDIUM_BRUSH_WIDTH}
              replayNonce={watcherReplayNonce}
            />
          </Sticker>
          <button
            type="button"
            className="border-ink cursor-pointer self-start rounded-2xl border-4 bg-white px-5 py-2.5 text-base font-bold shadow-[4px_4px_0_#1a1a2e] disabled:cursor-not-allowed disabled:opacity-50"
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
