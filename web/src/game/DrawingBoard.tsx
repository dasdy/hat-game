import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BRUSH_SIZES,
  DRAWING_PALETTE,
  type BrushSizeKey,
} from '../drawing/constants'
import DrawingSurface from '../drawing/DrawingSurface'
import type { DrawingTool, Stroke, StrokePoint } from '../drawing/types'
import { Sticker } from '../toybox/ui'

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
  onStrokeStart: (stroke: Stroke) => void
  onStrokePoint: (strokeId: string, point: StrokePoint) => void
  onStrokeEnd: (stroke: Stroke) => void
  onFill: (stroke: Stroke) => void
  onUndo: () => void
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
  onStrokeStart,
  onStrokePoint,
  onStrokeEnd,
  onFill,
  onUndo,
}: DrawingBoardProps) {
  const { t } = useTranslation()
  const [color, setColor] = useState<string>(DRAWING_PALETTE[0])
  const [tool, setTool] = useState<DrawingTool>('pen')
  const [brushSize, setBrushSize] = useState<BrushSizeKey>('medium')

  const brushWidth = BRUSH_SIZES[brushSize]
  const canUndo = isDescriber && strokes.length > 0 && liveStroke === null

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-3">
      {isDescriber && (
        <div className="border-ink rounded-full border-3 bg-white px-4 py-1.5 text-sm font-bold">
          {t('flow.play.drawHonor')}
        </div>
      )}
      <Sticker className="relative flex aspect-[4/3] w-full flex-col overflow-hidden [background-image:repeating-linear-gradient(45deg,#faf6ea_0_14px,#fff_14px_28px)]">
        <DrawingSurface
          strokes={strokes}
          liveStroke={liveStroke}
          readOnly={!isDescriber}
          active={active}
          replayNonce={replayNonce}
          tool={tool}
          color={color}
          brushWidth={brushWidth}
          onStrokeStart={onStrokeStart}
          onStrokePoint={onStrokePoint}
          onStrokeEnd={onStrokeEnd}
          onFill={onFill}
        />
      </Sticker>
      {isDescriber && (
        <div className="flex w-full flex-col items-center gap-2">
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
            {(Object.keys(BRUSH_SIZES) as BrushSizeKey[]).map((size) => (
              <button
                key={size}
                type="button"
                aria-label={t(`flow.play.brushSize.${size}`)}
                aria-pressed={brushSize === size}
                disabled={!active || tool === 'fill'}
                onClick={() => {
                  setBrushSize(size)
                }}
                className={`border-ink flex h-8 w-8 items-center justify-center rounded-full border-[3px] font-bold transition-transform disabled:cursor-not-allowed disabled:opacity-40 ${
                  active ? 'cursor-pointer' : ''
                } ${
                  brushSize === size
                    ? 'ring-toy-purple scale-110 ring-2 ring-offset-2'
                    : ''
                }`}
              >
                {t(`flow.play.brushSizeShort.${size}`)}
              </button>
            ))}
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
          </div>
          {tool !== 'eraser' && (
            <div className="flex flex-wrap justify-center gap-2">
              {DRAWING_PALETTE.map((swatch) => (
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
                  style={{ background: swatch }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
