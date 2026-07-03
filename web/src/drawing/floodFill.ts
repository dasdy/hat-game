import type { StrokePoint } from './types'

function parseColor(color: string): [number, number, number, number] {
  const hex = color.trim()
  if (hex.startsWith('#') && hex.length === 7) {
    return [
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16),
      255,
    ]
  }
  return [0, 0, 0, 255]
}

function colorsMatch(
  data: Uint8ClampedArray,
  index: number,
  target: [number, number, number, number],
  tolerance: number,
): boolean {
  const r = data[index]
  const g = data[index + 1]
  const b = data[index + 2]
  const a = data[index + 3]
  if (a < 10) {
    return target[3] < 10
  }
  return (
    Math.abs(r - target[0]) <= tolerance &&
    Math.abs(g - target[1]) <= tolerance &&
    Math.abs(b - target[2]) <= tolerance
  )
}

// The buffer is ArrayBuffer-backed (not Shared), which is what ImageData requires — so callers can
// pass the result straight to `new ImageData(...)` without re-copying it.
export function floodFillImageData(
  data: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  fillColor: string,
  tolerance = 32,
): Uint8ClampedArray<ArrayBuffer> {
  const x = Math.floor(seedX)
  const y = Math.floor(seedY)
  if (x < 0 || y < 0 || x >= width || y >= height) {
    return data
  }

  const out = new Uint8ClampedArray(data)
  const startIndex = (y * width + x) * 4
  const target: [number, number, number, number] = [
    out[startIndex],
    out[startIndex + 1],
    out[startIndex + 2],
    out[startIndex + 3],
  ]
  const fill = parseColor(fillColor)
  if (colorsMatch(out, startIndex, fill, 0)) {
    return out
  }

  const stack: [number, number][] = [[x, y]]
  const visited = new Uint8Array(width * height)

  while (stack.length > 0) {
    const next = stack.pop()
    if (!next) {
      continue
    }
    const [px, py] = next
    if (px < 0 || py < 0 || px >= width || py >= height) {
      continue
    }
    const visitIndex = py * width + px
    if (visited[visitIndex]) {
      continue
    }
    const pixelIndex = visitIndex * 4
    if (!colorsMatch(out, pixelIndex, target, tolerance)) {
      continue
    }
    visited[visitIndex] = 1
    out[pixelIndex] = fill[0]
    out[pixelIndex + 1] = fill[1]
    out[pixelIndex + 2] = fill[2]
    out[pixelIndex + 3] = fill[3]
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1])
  }

  return out
}

/** Flood fill at a normalized seed on the current canvas contents. */
export function floodFillAt(
  ctx: CanvasRenderingContext2D,
  seed: StrokePoint,
  fillColor: string,
): void {
  const canvas = ctx.canvas
  const deviceWidth = canvas.width
  const deviceHeight = canvas.height
  if (deviceWidth === 0 || deviceHeight === 0) {
    return
  }
  const seedX = seed.x * deviceWidth
  const seedY = seed.y * deviceHeight
  const imageData = ctx.getImageData(0, 0, deviceWidth, deviceHeight)
  const filled = floodFillImageData(
    imageData.data,
    deviceWidth,
    deviceHeight,
    seedX,
    seedY,
    fillColor,
  )
  ctx.putImageData(new ImageData(filled, deviceWidth, deviceHeight), 0, 0)
}
