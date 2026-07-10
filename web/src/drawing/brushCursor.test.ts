import { describe, expect, it } from 'vitest'
import { BRUSH_SIZES, DRAWING_WHITE } from './constants'
import { buildBrushCursor } from './brushCursor'

function decodeCursorSvg(cursor: string): string {
  const match = /^url\("data:image\/svg\+xml,([^"]+)"\)/.exec(cursor)
  if (match === null) {
    throw new Error('expected cursor data url')
  }
  return decodeURIComponent(match[1])
}

function hotspot(cursor: string): { x: number; y: number } {
  const match = /\) ([\d.]+) ([\d.]+), none$/.exec(cursor)
  if (match === null) {
    throw new Error('expected cursor hotspot')
  }
  return { x: Number(match[1]), y: Number(match[2]) }
}

describe('buildBrushCursor', () => {
  it('returns a data-url svg cursor with none fallback', () => {
    const cursor = buildBrushCursor({
      tool: 'pen',
      color: '#ff5a5f',
      brushWidth: 5,
    })
    expect(cursor).toMatch(/^url\("data:image\/svg\+xml,/)
    expect(cursor).toMatch(/, none$/)
  })

  it.each(Object.values(BRUSH_SIZES))(
    'pen cursor uses brush width %i for svg size and hotspot',
    (brushWidth) => {
      const cursor = buildBrushCursor({
        tool: 'pen',
        color: '#3d8bff',
        brushWidth,
      })
      const svg = decodeCursorSvg(cursor)
      expect(svg).toContain(`width="${String(brushWidth)}"`)
      expect(svg).toContain(`height="${String(brushWidth)}"`)
      expect(svg).toContain('fill="#3d8bff"')
      expect(hotspot(cursor)).toEqual({ x: brushWidth / 2, y: brushWidth / 2 })
    },
  )

  it('fill cursor matches pen styling', () => {
    const cursor = buildBrushCursor({
      tool: 'fill',
      color: '#2ec27e',
      brushWidth: 10,
    })
    const svg = decodeCursorSvg(cursor)
    expect(svg).toContain('fill="#2ec27e"')
    expect(svg).toContain('width="10"')
    expect(hotspot(cursor)).toEqual({ x: 5, y: 5 })
  })

  it('white pen cursor has a black border for visibility', () => {
    const cursor = buildBrushCursor({
      tool: 'pen',
      color: DRAWING_WHITE,
      brushWidth: 5,
    })
    const svg = decodeCursorSvg(cursor)
    expect(svg).toContain(`fill="${DRAWING_WHITE}"`)
    expect(svg).toContain('stroke="black"')
  })

  it.each(Object.values(BRUSH_SIZES))(
    'eraser cursor is white with black border at width %i',
    (brushWidth) => {
      const cursor = buildBrushCursor({
        tool: 'eraser',
        color: '#000000',
        brushWidth,
      })
      const svg = decodeCursorSvg(cursor)
      const size = brushWidth + 2
      expect(svg).toContain(`width="${String(size)}"`)
      expect(svg).toContain(`height="${String(size)}"`)
      expect(svg).toContain('fill="white"')
      expect(svg).toContain('stroke="black"')
      expect(hotspot(cursor)).toEqual({ x: size / 2, y: size / 2 })
    },
  )
})
