import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  DRAWING_PALETTE,
  DRAWING_PALETTE_PRIMARY,
  DRAWING_WHITE,
  MAX_BRUSH_WIDTH,
  MIN_BRUSH_WIDTH,
} from '../drawing/constants'
import type { DrawingTool } from '../drawing/types'

const TOOLS = ['pen', 'eraser', 'fill'] as const

const TOOL_GLYPHS: Record<DrawingTool, string> = {
  pen: '✎',
  eraser: '⌫',
  fill: '▨',
}

/** How many primary swatches the phone dock shows before the "more" popover. */
const DOCK_SWATCHES = 4

export interface DrawingToolsProps {
  /** `rail`: the vertical strip hugging the canvas on lg+. `dock`: one row under it on a phone. */
  orientation: 'rail' | 'dock'
  active: boolean
  tool: DrawingTool
  color: string
  brushWidth: number
  canUndo: boolean
  canClear: boolean
  onTool: (tool: DrawingTool) => void
  onColor: (color: string) => void
  onBrushWidth: (width: number) => void
  onUndo: () => void
  onClear: () => void
}

function Swatch({
  swatch,
  selected,
  active,
  onPick,
}: {
  swatch: string
  selected: boolean
  active: boolean
  onPick: () => void
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      aria-label={t('flow.play.pickColor', { color: swatch })}
      aria-pressed={selected}
      disabled={!active}
      onClick={onPick}
      className={`border-ink h-7 w-7 shrink-0 rounded-full border-[3px] transition-transform disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'cursor-pointer' : ''
      } ${selected ? 'ring-ink scale-110 ring-[3px] ring-offset-2' : ''}`}
      style={
        swatch === DRAWING_WHITE
          ? {
              background:
                'repeating-conic-gradient(#d4d4d4 0% 25%, #ffffff 0% 50%) 50% / 8px 8px',
            }
          : { background: swatch }
      }
    />
  )
}

/**
 * The Describer's drawing tools (Drawing layout A): pen / eraser / fill, brush size, a trimmed
 * palette of eight with the rest behind "more", undo and clear. The rail hugs the canvas's left
 * edge on lg+; on a phone the same tools collapse into a single dock row, and brush size, the
 * remaining colors, and Clear move into the "more" popover so the row never wraps.
 */
export default function DrawingTools({
  orientation,
  active,
  tool,
  color,
  brushWidth,
  canUndo,
  canClear,
  onTool,
  onColor,
  onBrushWidth,
  onUndo,
  onClear,
}: DrawingToolsProps) {
  const { t } = useTranslation()
  const [moreOpen, setMoreOpen] = useState(false)
  const isRail = orientation === 'rail'

  useEffect(() => {
    if (!moreOpen) {
      return
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [moreOpen])

  // Picking a color always means "draw with it", so it leaves the eraser.
  const pick = (swatch: string) => {
    onColor(swatch)
    if (tool === 'eraser') {
      onTool('pen')
    }
    setMoreOpen(false)
  }

  const upFront = isRail
    ? DRAWING_PALETTE_PRIMARY
    : DRAWING_PALETTE_PRIMARY.slice(0, DOCK_SWATCHES)
  const upFrontSet = new Set<string>(upFront)
  const behindMore = [
    ...DRAWING_PALETTE_PRIMARY,
    ...DRAWING_PALETTE.filter(
      (swatch) =>
        !(DRAWING_PALETTE_PRIMARY as readonly string[]).includes(swatch),
    ),
  ].filter((swatch) => !upFrontSet.has(swatch))

  const pillBase = `border-ink flex items-center justify-center rounded-xl border-[3px] font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
    active ? 'cursor-pointer' : ''
  }`

  const toolButtons = TOOLS.map((item) => (
    <button
      key={item}
      type="button"
      aria-label={t(`flow.play.drawTool.${item}`)}
      aria-pressed={tool === item}
      disabled={!active}
      onClick={() => {
        onTool(item)
      }}
      className={`${pillBase} ${
        isRail
          ? 'w-full flex-col gap-0.5 py-1.5 text-[13px]'
          : 'h-9 w-9 text-lg'
      } ${tool === item ? 'bg-toy-yellow' : 'bg-white'}`}
    >
      <span aria-hidden className={isRail ? 'text-lg leading-none' : ''}>
        {TOOL_GLYPHS[item]}
      </span>
      {isRail && (
        <span aria-hidden className="leading-none">
          {t(`flow.play.drawTool.${item}`)}
        </span>
      )}
    </button>
  ))

  const sizeSlider = (
    <label className="flex items-center gap-2">
      <span
        className="border-ink flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-[3px] bg-white"
        aria-hidden="true"
      >
        <span
          className="rounded-full"
          style={{
            width: Math.min(brushWidth, 16),
            height: Math.min(brushWidth, 16),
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
          onBrushWidth(Number(event.target.value))
        }}
        style={{ accentColor: color }}
        className={`h-2 min-w-0 flex-1 disabled:cursor-not-allowed disabled:opacity-40 ${
          active && tool !== 'fill' ? 'cursor-pointer' : ''
        }`}
      />
    </label>
  )

  const undoButton = (
    <button
      type="button"
      aria-label={t('flow.play.undo')}
      disabled={!active || !canUndo}
      onClick={onUndo}
      className={`${pillBase} bg-white ${isRail ? 'w-full gap-1 py-1.5 text-sm' : 'h-9 w-9 text-lg'}`}
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 3 2 6l3 3" />
        <path d="M2 6h7.5a4 4 0 0 1 0 8H7" />
      </svg>
      {isRail && <span aria-hidden>{t('flow.play.undo')}</span>}
    </button>
  )

  const clearButton = (
    <button
      type="button"
      aria-label={t('flow.play.clear')}
      disabled={!active || !canClear}
      onClick={() => {
        setMoreOpen(false)
        onClear()
      }}
      className={`${pillBase} border-toy-red text-danger-ink w-full bg-white py-1.5 text-sm`}
    >
      {t('flow.play.clear')}
    </button>
  )

  const morePopover = moreOpen && (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('flow.play.info.close')}
        className="fixed inset-0 z-30 cursor-default"
        onClick={() => {
          setMoreOpen(false)
        }}
      />
      <div
        role="dialog"
        aria-label={t('flow.play.moreColors')}
        className={`border-ink absolute z-40 flex w-56 flex-col gap-3 rounded-[18px] border-4 bg-white p-3 shadow-[4px_4px_0_#1a1a2e] ${
          isRail ? 'bottom-0 left-full ml-3' : 'right-0 bottom-full mb-3'
        }`}
      >
        <div className="flex flex-wrap gap-2.5">
          {behindMore.map((swatch) => (
            <Swatch
              key={swatch}
              swatch={swatch}
              selected={color === swatch}
              active={active}
              onPick={() => {
                pick(swatch)
              }}
            />
          ))}
        </div>
        {!isRail && sizeSlider}
        {!isRail && clearButton}
      </div>
    </>
  )

  const moreButton = (
    <button
      type="button"
      aria-label={t('flow.play.moreColors')}
      aria-expanded={moreOpen}
      disabled={!active}
      onClick={() => {
        setMoreOpen((open) => !open)
      }}
      className={`${pillBase} ${isRail ? 'w-full py-1 text-sm' : 'h-9 w-9 text-lg'} ${
        moreOpen ? 'bg-toy-yellow' : 'bg-white'
      }`}
    >
      {isRail ? t('flow.play.moreColorsShort') : '⋯'}
    </button>
  )

  const swatches = upFront.map((swatch) => (
    <Swatch
      key={swatch}
      swatch={swatch}
      selected={color === swatch}
      active={active}
      onPick={() => {
        pick(swatch)
      }}
    />
  ))

  if (isRail) {
    return (
      <div className="border-ink relative flex w-[104px] shrink-0 flex-col gap-2 rounded-[20px] border-4 bg-white p-2 shadow-[4px_4px_0_#1a1a2e]">
        {toolButtons}
        <div className="[&_input]:w-full [&_label]:flex-col">{sizeSlider}</div>
        <div className="grid grid-cols-2 justify-items-center gap-2 py-1">
          {swatches}
        </div>
        <div className="relative">
          {moreButton}
          {morePopover}
        </div>
        <div className="mt-auto flex flex-col gap-2">
          {undoButton}
          {clearButton}
        </div>
      </div>
    )
  }

  return (
    <div className="border-ink relative flex w-full shrink-0 items-center justify-between gap-1.5 rounded-[18px] border-4 bg-white px-2 py-1.5 shadow-[4px_4px_0_#1a1a2e]">
      <div className="flex gap-1.5">{toolButtons}</div>
      <div className="flex items-center gap-1.5">{swatches}</div>
      <div className="flex gap-1.5">
        {moreButton}
        {undoButton}
      </div>
      {morePopover}
    </div>
  )
}
