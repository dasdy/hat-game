import { describe, expect, it, vi } from 'vitest'
import { floodFillAt, floodFillImageData } from './floodFill'

function rgba(
  width: number,
  height: number,
  fill: [number, number, number, number],
): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0]
    data[i + 1] = fill[1]
    data[i + 2] = fill[2]
    data[i + 3] = fill[3]
  }
  return data
}

describe('floodFillImageData', () => {
  it('fills a uniform region starting from the seed', () => {
    const width = 4
    const height = 4
    const data = rgba(width, height, [255, 255, 255, 255])
    const filled = floodFillImageData(data, width, height, 1, 1, '#ff0000')
    expect(filled[20]).toBe(255)
    expect(filled[21]).toBe(0)
    expect(filled[22]).toBe(0)
    expect(filled[23]).toBe(255)
  })

  it('fills only the enclosed area when a border is present', () => {
    const width = 5
    const height = 5
    const data = rgba(width, height, [255, 255, 255, 255])
    for (let x = 0; x < width; x += 1) {
      const top = (0 * width + x) * 4
      const bottom = ((height - 1) * width + x) * 4
      data[top] = 0
      data[top + 1] = 0
      data[top + 2] = 0
      data[bottom] = 0
      data[bottom + 1] = 0
      data[bottom + 2] = 0
    }
    for (let y = 0; y < height; y += 1) {
      const left = (y * width + 0) * 4
      const right = (y * width + (width - 1)) * 4
      data[left] = 0
      data[left + 1] = 0
      data[left + 2] = 0
      data[right] = 0
      data[right + 1] = 0
      data[right + 2] = 0
    }

    const filled = floodFillImageData(data, width, height, 2, 2, '#0000ff')
    const inner = (2 * width + 2) * 4
    const outer = (0 * width + 0) * 4
    expect(filled[inner + 2]).toBe(255)
    expect(filled[outer + 2]).toBe(0)
  })
})

describe('floodFillAt', () => {
  it('reads and writes using the canvas backing-store dimensions', () => {
    vi.stubGlobal(
      'ImageData',
      class {
        width: number
        height: number
        data: Uint8ClampedArray
        constructor(data: Uint8ClampedArray, width: number, height: number) {
          this.data = data
          this.width = width
          this.height = height
        }
      },
    )

    const getImageData = vi.fn(() => ({
      width: 800,
      height: 600,
      data: new Uint8ClampedArray(800 * 600 * 4).fill(255),
    }))
    const putImageData = vi.fn()
    const ctx = {
      canvas: { width: 800, height: 600 },
      getImageData,
      putImageData,
    } as unknown as CanvasRenderingContext2D

    floodFillAt(ctx, { x: 0.5, y: 0.5 }, '#ff0000')

    expect(getImageData).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(putImageData).toHaveBeenCalledWith(
      expect.objectContaining({ width: 800, height: 600 }),
      0,
      0,
    )

    vi.unstubAllGlobals()
  })
})
