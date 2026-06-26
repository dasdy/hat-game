import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DRAWING_PALETTE, MEDIUM_BRUSH_WIDTH } from '../drawing/constants'
import DrawingSurface from '../drawing/DrawingSurface'
import type { Stroke, StrokePoint } from '../drawing/types'
import { Sticker } from '../toybox/ui'

interface DrawingBoardProps {
  /** The active Describer draws; everyone else sees the canvas read-only (ADR 0005). */
  isDescriber: boolean
  /** The shared canvas for the in-hand Entry: completed strokes + the one being drawn. */
  strokes: Stroke[]
  liveStroke: Stroke | null
  onStrokeStart: (stroke: Stroke) => void
  onStrokePoint: (strokeId: string, point: StrokePoint) => void
  onStrokeEnd: (stroke: Stroke) => void
}

/**
 * DrawingBoard renders the shared live canvas for a Round 2 Drawing Turn (issue 11). Both the
 * Describer and the watchers render from the same synced strokes; only the Describer's surface is
 * drawable, and their frames relay to everyone via the stroke channel. The Describer also picks a
 * pen color from the fixed palette (single brush size, no eraser/fill/undo in v1).
 */
export default function DrawingBoard({
  isDescriber,
  strokes,
  liveStroke,
  onStrokeStart,
  onStrokePoint,
  onStrokeEnd,
}: DrawingBoardProps) {
  const { t } = useTranslation()
  const [color, setColor] = useState<string>(DRAWING_PALETTE[0])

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
          active
          color={color}
          brushWidth={MEDIUM_BRUSH_WIDTH}
          onStrokeStart={onStrokeStart}
          onStrokePoint={onStrokePoint}
          onStrokeEnd={onStrokeEnd}
        />
      </Sticker>
      {isDescriber && (
        <div className="flex flex-wrap justify-center gap-2">
          {DRAWING_PALETTE.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={t('flow.play.pickColor', { color: swatch })}
              aria-pressed={color === swatch}
              onClick={() => {
                setColor(swatch)
              }}
              className={`border-ink h-8 w-8 cursor-pointer rounded-full border-[3px] transition-transform ${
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
  )
}
