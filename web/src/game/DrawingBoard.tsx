import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  DEFAULT_BRUSH_WIDTH,
  DRAWING_PALETTE,
  DRAWING_WHITE,
  MAX_BRUSH_WIDTH,
  MIN_BRUSH_WIDTH,
} from '../drawing/constants'
import DrawingSurface from '../drawing/DrawingSurface'
import StrokeTrafficOverlay from '../drawing/StrokeTrafficOverlay'
import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { DrawingTool, Stroke, StrokePoint } from '../drawing/types'
import { Sticker } from '../ui/primitives'

const PALETTE_SWATCHES_PER_ROW = 4

interface DrawingBoardProps {
  /** The active Describer draws; everyone else sees the canvas read-only (ADR 0005). */
  isDescriber: boolean
  /** The shared canvas for the in-hand Entry: completed strokes + the one being drawn. */
  strokes: Stroke[]
  liveStroke: Stroke | null
  /** When false, the canvas and Describer tools are inactive (e.g. before Start). */
  active?: boolean
  /** Bumps canvas replay — used by the dev demo to simulate reconnect snapshot restore. */
  replayNonce?: number
  /** Dev-only stroke traffic counters (issue 36). */
  strokeTraffic?: StrokeTrafficSnapshot | null
  /** Bumps when the canvas is cleared; forces DrawingSurface replay. */
  clearNonce?: number
  /**
   * When true, the board grows to fill its parent (flex-1) instead of being capped at a fixed
   * aspect ratio and max width. Used by the two-pane drawing play layout so the canvas can be
   * the hero alongside the timer. Defaults to the legacy boxed sizing.
   */
  fill?: boolean
  onStrokeStart: (stroke: Stroke) => void
  onStrokePoints: (strokeId: string, points: StrokePoint[]) => void
  onStrokeEnd: (stroke: Stroke) => void
  onFill: (stroke: Stroke) => void
  onUndo: () => void
  onClear: () => void
  onRawSample?: (strokeId: string, point: StrokePoint) => void
}

/**
 * DrawingBoard renders the shared live canvas for a Round 2 Drawing Turn (issue 11). Issue 12 adds
 * eraser, fill bucket, undo, and brush size controls for the Describer.
 */
export default function DrawingBoard({
  isDescriber,
  strokes,
  liveStroke,
  active = true,
  replayNonce,
  strokeTraffic = null,
  clearNonce = 0,
  fill = false,
  onStrokeStart,
  onStrokePoints,
  onStrokeEnd,
  onFill,
  onUndo,
  onClear,
  onRawSample,
}: DrawingBoardProps) {
  const { t } = useTranslation()
  const [color, setColor] = useState<string>(DRAWING_PALETTE[0])
  const [tool, setTool] = useState<DrawingTool>('pen')
  const [brushWidth, setBrushWidth] = useState<number>(DEFAULT_BRUSH_WIDTH)

  const canUndo = isDescriber && strokes.length > 0 && liveStroke === null
  const canClear = isDescriber && (strokes.length > 0 || liveStroke !== null)
  const showTrafficOverlay = import.meta.env.DEV && isDescriber
  const paletteRows = Math.ceil(
    DRAWING_PALETTE.length / PALETTE_SWATCHES_PER_ROW,
  )

  return (
    <div
      className={`flex w-full flex-col items-center gap-3 ${
        fill ? 'lg:h-full lg:min-h-0' : 'max-w-xl'
      }`}
    >
      {isDescriber && (
        <div className="border-ink shrink-0 rounded-full border-3 bg-white px-4 py-1.5 text-sm font-bold">
          {t('flow.play.drawHonor')}
        </div>
      )}
      <Sticker
        className={`relative flex w-full flex-col overflow-hidden [background-image:repeating-linear-gradient(45deg,#faf6ea_0_14px,#fff_14px_28px)] ${
          fill ? 'min-h-[45vh] flex-1 lg:min-h-0' : 'aspect-[4/3]'
        }`}
      >
        {showTrafficOverlay && <StrokeTrafficOverlay traffic={strokeTraffic} />}
        <DrawingSurface
          strokes={strokes}
          liveStroke={liveStroke}
          readOnly={!isDescriber}
          active={active}
          replayNonce={replayNonce}
          clearNonce={clearNonce}
          tool={tool}
          color={color}
          brushWidth={brushWidth}
          onStrokeStart={onStrokeStart}
          onStrokePoints={onStrokePoints}
          onStrokeEnd={onStrokeEnd}
          onFill={onFill}
          onRawSample={onRawSample}
        />
      </Sticker>
      {isDescriber && (
        <div className="flex w-full shrink-0 flex-col items-center gap-2">
          <div className="flex flex-wrap justify-center gap-2">
            {(['pen', 'eraser', 'fill'] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={tool === item}
                disabled={!active}
                onClick={() => {
                  setTool(item)
                }}
                className={`border-ink rounded-full border-[3px] px-3 py-1 text-sm font-bold transition-transform disabled:cursor-not-allowed disabled:opacity-40 ${
                  active ? 'cursor-pointer' : ''
                } ${
                  tool === item
                    ? 'bg-toy-yellow ring-toy-purple scale-105 ring-2 ring-offset-2'
                    : 'bg-white'
                }`}
              >
                {t(`flow.play.drawTool.${item}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <label className="flex items-center gap-2">
              <span
                className="border-ink flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-[3px] bg-white"
                aria-hidden="true"
              >
                <span
                  className="rounded-full"
                  style={{
                    width: brushWidth,
                    height: brushWidth,
                    background: tool === 'eraser' ? '#d4d4d4' : color,
                  }}
                />
              </span>
              <input
                type="range"
                aria-label={t('flow.play.brushSize')}
                min={MIN_BRUSH_WIDTH}
                max={MAX_BRUSH_WIDTH}
                step={1}
                value={brushWidth}
                disabled={!active || tool === 'fill'}
                onChange={(event) => {
                  setBrushWidth(Number(event.target.value))
                }}
                style={{ accentColor: color }}
                className={`h-2 w-28 disabled:cursor-not-allowed disabled:opacity-40 ${
                  active && tool !== 'fill' ? 'cursor-pointer' : ''
                }`}
              />
            </label>
            <button
              type="button"
              aria-label={t('flow.play.undo')}
              disabled={!active || !canUndo}
              onClick={onUndo}
              className={`border-ink rounded-full border-[3px] bg-white px-3 py-1 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
                active ? 'cursor-pointer' : ''
              }`}
            >
              {t('flow.play.undo')}
            </button>
            <button
              type="button"
              aria-label={t('flow.play.clear')}
              disabled={!active || !canClear}
              onClick={onClear}
              className={`border-ink rounded-full border-[3px] bg-white px-3 py-1 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
                active ? 'cursor-pointer' : ''
              }`}
            >
              {t('flow.play.clear')}
            </button>
          </div>
          {tool !== 'eraser' && (
            <div className="flex flex-col items-center gap-2">
              {Array.from({ length: paletteRows }, (_, rowIndex) => (
                <div key={rowIndex} className="flex justify-center gap-2">
                  {DRAWING_PALETTE.slice(
                    rowIndex * PALETTE_SWATCHES_PER_ROW,
                    rowIndex * PALETTE_SWATCHES_PER_ROW +
                      PALETTE_SWATCHES_PER_ROW,
                  ).map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={t('flow.play.pickColor', { color: swatch })}
                      aria-pressed={color === swatch}
                      disabled={!active}
                      onClick={() => {
                        setColor(swatch)
                      }}
                      className={`border-ink h-8 w-8 rounded-full border-[3px] transition-transform disabled:cursor-not-allowed disabled:opacity-40 ${
                        active ? 'cursor-pointer' : ''
                      } ${
                        color === swatch
                          ? 'ring-toy-purple scale-110 ring-2 ring-offset-2'
                          : ''
                      }`}
                      style={
                        swatch === DRAWING_WHITE
                          ? {
                              background:
                                'repeating-conic-gradient(#d4d4d4 0% 25%, #ffffff 0% 50%) 50% / 8px 8px',
                            }
                          : { background: swatch }
                      }
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
