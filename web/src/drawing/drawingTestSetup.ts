import { vi } from 'vitest'
import { generateCircularScribble } from './strokeCompression'
import type { Stroke } from './types'

/** jsdom has no ResizeObserver; DrawingSurface uses one on its container. */
export class ResizeObserverStub {
  observe(): void {
    // no-op
  }
  unobserve(): void {
    // no-op
  }
  disconnect(): void {
    // no-op
  }
}

let uuidCounter = 0
let originalGetContext:
  | typeof HTMLCanvasElement.prototype.getContext
  | undefined

export function mockHtmlCanvasGetContext(): void {
  originalGetContext = HTMLCanvasElement.prototype.getContext.bind(
    HTMLCanvasElement.prototype,
  )
  HTMLCanvasElement.prototype.getContext = vi.fn(() => {
    return {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
      getImageData: vi.fn(),
      putImageData: vi.fn(),
      strokeStyle: '',
      globalCompositeOperation: 'source-over',
      lineWidth: 0,
      lineCap: 'butt',
      lineJoin: 'miter',
    } as unknown as CanvasRenderingContext2D
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext
}

export function restoreHtmlCanvasGetContext(): void {
  if (originalGetContext !== undefined) {
    HTMLCanvasElement.prototype.getContext = originalGetContext
    originalGetContext = undefined
  }
}

export function installDrawingTestGlobals(): void {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  vi.stubGlobal('crypto', {
    randomUUID: () => {
      uuidCounter += 1
      return `test-stroke-${String(uuidCounter)}`
    },
  })
  mockHtmlCanvasGetContext()
}

export function restoreDrawingTestGlobals(): void {
  vi.unstubAllGlobals()
  restoreHtmlCanvasGetContext()
  uuidCounter = 0
}

export function sizeCanvasContainer(
  el: HTMLElement,
  width: number,
  height: number,
): void {
  Object.defineProperty(el, 'clientWidth', {
    configurable: true,
    value: width,
  })
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    value: height,
  })
}

export function mockCanvasRect(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): void {
  canvas.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
    toJSON: () => ({}),
  })
}

export function stubCanvasPointerCapture(canvas: HTMLCanvasElement): {
  setPointerCapture: ReturnType<typeof vi.fn>
  releasePointerCapture: ReturnType<typeof vi.fn>
  hasPointerCapture: ReturnType<typeof vi.fn>
} {
  const setPointerCapture = vi.fn()
  const releasePointerCapture = vi.fn()
  const hasPointerCapture = vi.fn(() => true)
  canvas.setPointerCapture = setPointerCapture
  canvas.releasePointerCapture = releasePointerCapture
  canvas.hasPointerCapture = hasPointerCapture
  return { setPointerCapture, releasePointerCapture, hasPointerCapture }
}

export function dispatchPointer(
  target: EventTarget,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number,
  clientY: number,
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerId: 1,
      clientX,
      clientY,
    }),
  )
}

const scribblePoints = generateCircularScribble(5)

export const sampleStrokes: Stroke[] = [
  {
    id: 'fixture-stroke-1',
    color: '#ff5a5f',
    width: 5,
    points: scribblePoints.slice(0, 3),
  },
  {
    id: 'fixture-stroke-2',
    color: '#3d8bff',
    width: 5,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.9 },
    ],
  },
]
