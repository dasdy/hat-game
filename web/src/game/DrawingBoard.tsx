import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_BRUSH_WIDTH, DRAWING_PALETTE } from '../drawing/constants'
import DrawingSurface from '../drawing/DrawingSurface'
import StrokeTrafficOverlay from '../drawing/StrokeTrafficOverlay'
import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { DrawingTool, Stroke, StrokePoint } from '../drawing/types'
import { Sticker } from '../ui/primitives'
import { LG_QUERY, useMediaQuery } from '../ui/useMediaQuery'
import DrawingTools from './DrawingTools'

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
   * When true, the board is the play screen's easel (Drawing layout A): the canvas grows to fill
   * its parent, the rule rides on it as a sticker, and the tools hug its left edge on lg+ or sit
   * in a one-row dock under it on a phone. Defaults to the legacy boxed sizing (the dev demo).
   */
  fill?: boolean
  /** Stickers pinned to the canvas's top-right corner in `fill` mode (the Hat count). */
  overlay?: ReactNode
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
  overlay,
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
  const wide = useMediaQuery(LG_QUERY)

  const canUndo = isDescriber && strokes.length > 0 && liveStroke === null
  const canClear = isDescriber && (strokes.length > 0 || liveStroke !== null)
  const showTrafficOverlay = import.meta.env.DEV && isDescriber
  const toolsOrientation = fill && wide ? 'rail' : 'dock'

  const tools = isDescriber && (
    <DrawingTools
      orientation={toolsOrientation}
      active={active}
      tool={tool}
      color={color}
      brushWidth={brushWidth}
      canUndo={canUndo}
      canClear={canClear}
      onTool={setTool}
      onColor={setColor}
      onBrushWidth={setBrushWidth}
      onUndo={onUndo}
      onClear={onClear}
    />
  )

  const honor = isDescriber && (
    <div
      className={`border-ink shrink-0 rounded-full border-3 bg-white px-3 py-1 text-sm font-bold ${
        fill ? 'pointer-events-none absolute top-3 left-3 z-10' : ''
      }`}
    >
      {t('flow.play.drawHonor')}
    </div>
  )

  const canvas = (
    <Sticker
      className={`relative flex w-full flex-col overflow-hidden [background-image:repeating-linear-gradient(45deg,#faf6ea_0_14px,#fff_14px_28px)] ${
        fill ? 'min-h-0 flex-1' : 'aspect-[4/3]'
      }`}
    >
      {showTrafficOverlay && <StrokeTrafficOverlay traffic={strokeTraffic} />}
      {fill && honor}
      {fill && overlay && (
        <div className="pointer-events-none absolute top-3 right-3 z-10 flex gap-2">
          {overlay}
        </div>
      )}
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
  )

  if (fill) {
    return (
      <div
        className={`flex min-h-0 w-full flex-1 gap-3 ${
          toolsOrientation === 'rail' ? 'flex-row' : 'flex-col'
        }`}
      >
        {toolsOrientation === 'rail' && tools}
        {canvas}
        {toolsOrientation === 'dock' && tools}
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-3">
      {honor}
      {canvas}
      {tools}
    </div>
  )
}
