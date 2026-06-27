import type { StrokePoint } from './types'

export function strokeDistance(a: StrokePoint, b: StrokePoint): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.hypot(dx, dy)
}

export function shouldSendPoint(
  point: StrokePoint,
  lastSent: StrokePoint | null,
  minDistance: number,
): boolean {
  if (lastSent === null) {
    return true
  }
  return strokeDistance(point, lastSent) >= minDistance
}

export function filterPointsForSend(
  points: StrokePoint[],
  lastSent: StrokePoint | null,
  minDistance: number,
): { accepted: StrokePoint[]; lastSent: StrokePoint | null } {
  const accepted: StrokePoint[] = []
  let cursor = lastSent
  for (const point of points) {
    if (shouldSendPoint(point, cursor, minDistance)) {
      accepted.push(point)
      cursor = point
    }
  }
  return { accepted, lastSent: cursor }
}

/** JSON byte length of a strokePoints command (for traffic observability and tests). */
export function estimateStrokePointsPayloadBytes(
  id: string,
  points: StrokePoint[],
): number {
  return JSON.stringify({
    type: 'strokePoints',
    payload: { id, points },
  }).length
}

export interface SimulatedCompressionResult {
  rawSamples: number
  messages: number
  pointsSent: number
  bytesSent: number
}

/**
 * Simulates outbound strokePoints traffic for a path of raw samples.
 * When compression is enabled, applies min-distance filtering and batching.
 */
export function simulateStrokeTraffic(
  strokeId: string,
  samples: StrokePoint[],
  options: {
    compressionEnabled: boolean
    minDistance: number
    batchIntervalSamples: number
  },
): SimulatedCompressionResult {
  if (!options.compressionEnabled) {
    let bytesSent = 0
    for (const point of samples) {
      bytesSent += estimateStrokePointsPayloadBytes(strokeId, [point])
    }
    return {
      rawSamples: samples.length,
      messages: samples.length,
      pointsSent: samples.length,
      bytesSent,
    }
  }

  let lastSent: StrokePoint | null = null
  let batch: StrokePoint[] = []
  let messages = 0
  let pointsSent = 0
  let bytesSent = 0
  const flushBatch = () => {
    if (batch.length === 0) {
      return
    }
    messages += 1
    pointsSent += batch.length
    bytesSent += estimateStrokePointsPayloadBytes(strokeId, batch)
    batch = []
  }

  for (let i = 0; i < samples.length; i++) {
    const point = samples[i]
    if (shouldSendPoint(point, lastSent, options.minDistance)) {
      batch.push(point)
      lastSent = point
    }
    const atBatchBoundary =
      batch.length > 0 && (i + 1) % options.batchIntervalSamples === 0
    if (atBatchBoundary) {
      flushBatch()
    }
  }
  flushBatch()

  return {
    rawSamples: samples.length,
    messages,
    pointsSent,
    bytesSent,
  }
}

/** Generates a circular scribble path (~60 Hz for durationSeconds). */
export function generateCircularScribble(
  sampleCount: number,
  radius = 0.35,
  center = { x: 0.5, y: 0.5 },
): StrokePoint[] {
  const points: StrokePoint[] = []
  for (let i = 0; i < sampleCount; i++) {
    const angle = (i / sampleCount) * Math.PI * 12
    const wobble = 0.08 * Math.sin(i * 0.17)
    points.push({
      x: center.x + (radius + wobble) * Math.cos(angle),
      y: center.y + (radius + wobble) * Math.sin(angle),
    })
  }
  return points
}
