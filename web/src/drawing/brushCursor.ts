import { DRAWING_WHITE } from './constants'
import type { DrawingTool } from './types'

interface BuildBrushCursorOptions {
  tool: DrawingTool
  color: string
  brushWidth: number
}

export function buildBrushCursor({
  tool,
  color,
  brushWidth,
}: BuildBrushCursorOptions): string {
  const isEraser = tool === 'eraser'
  const padding = isEraser ? 1 : 0
  const size = brushWidth + padding * 2
  const center = size / 2
  const radius = brushWidth / 2

  const needsBorder = isEraser || color === DRAWING_WHITE
  const circle = needsBorder
    ? `<circle cx="${String(center)}" cy="${String(center)}" r="${String(isEraser ? radius - 0.5 : radius)}" fill="${isEraser ? 'white' : color}" stroke="black" stroke-width="1"/>`
    : `<circle cx="${String(center)}" cy="${String(center)}" r="${String(radius)}" fill="${color}"/>`

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}">${circle}</svg>`
  const encoded = encodeURIComponent(svg)

  return `url("data:image/svg+xml,${encoded}") ${String(center)} ${String(center)}, none`
}
