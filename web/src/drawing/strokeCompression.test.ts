import { describe, expect, it } from 'vitest'
import {
  STROKE_BATCH_INTERVAL_MS,
  STROKE_COMPRESSION_ENABLED,
  STROKE_MIN_DISTANCE,
} from './constants'
import {
  estimateStrokePointsPayloadBytes,
  filterPointsForSend,
  generateCircularScribble,
  shouldSendPoint,
  simulateStrokeTraffic,
  strokeDistance,
} from './strokeCompression'
import type { StrokePoint } from './types'

describe('strokeDistance', () => {
  it('returns Euclidean distance in normalized space', () => {
    expect(strokeDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  })
})

describe('shouldSendPoint', () => {
  it('accepts the first point', () => {
    expect(shouldSendPoint({ x: 0.5, y: 0.5 }, null, 0.002)).toBe(true)
  })

  it('rejects points closer than epsilon', () => {
    const last = { x: 0.5, y: 0.5 }
    expect(shouldSendPoint({ x: 0.501, y: 0.5 }, last, 0.002)).toBe(false)
  })

  it('accepts points at or beyond epsilon', () => {
    const last = { x: 0.5, y: 0.5 }
    expect(shouldSendPoint({ x: 0.503, y: 0.5 }, last, 0.002)).toBe(true)
  })
})

describe('filterPointsForSend', () => {
  it('filters a run of near-collinear micro-moves', () => {
    const points: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 0.0005, y: 0 },
      { x: 0.001, y: 0 },
      { x: 0.01, y: 0 },
    ]
    const { accepted } = filterPointsForSend(points, null, 0.002)
    expect(accepted).toEqual([
      { x: 0, y: 0 },
      { x: 0.01, y: 0 },
    ])
  })
})

describe('estimateStrokePointsPayloadBytes', () => {
  it('matches JSON.stringify length', () => {
    const id = 'abc-123'
    const points = [{ x: 0.1, y: 0.2 }]
    const cmd = JSON.stringify({
      type: 'strokePoints',
      payload: { id, points },
    })
    expect(estimateStrokePointsPayloadBytes(id, points)).toBe(cmd.length)
  })
})

describe('scribble baseline fixture (~30s @ 60Hz)', () => {
  const strokeId = 'baseline-scribble'
  const sampleCount = 1800
  const samples = generateCircularScribble(sampleCount)
  // ~40ms batch at 60Hz ≈ 2-3 samples per batch
  const batchIntervalSamples = Math.max(
    1,
    Math.round((STROKE_BATCH_INTERVAL_MS / 1000) * 60),
  )

  it('uncompressed: one message per sample', () => {
    const result = simulateStrokeTraffic(strokeId, samples, {
      compressionEnabled: false,
      minDistance: STROKE_MIN_DISTANCE,
      batchIntervalSamples,
    })
    expect(result.rawSamples).toBe(1800)
    expect(result.messages).toBe(1800)
    expect(result.pointsSent).toBe(1800)
    expect(result.bytesSent).toBeGreaterThan(100_000)
  })

  it('compressed: measurably fewer messages and bytes than baseline', () => {
    const uncompressed = simulateStrokeTraffic(strokeId, samples, {
      compressionEnabled: false,
      minDistance: STROKE_MIN_DISTANCE,
      batchIntervalSamples,
    })
    const compressed = simulateStrokeTraffic(strokeId, samples, {
      compressionEnabled: true,
      minDistance: STROKE_MIN_DISTANCE,
      batchIntervalSamples,
    })
    // Circular scribble (~0.015 normalized step) passes min-distance; batching (~2 samples/40ms)
    // is the primary win: 1800 single-point frames → ~900 batched frames.
    expect(compressed.messages).toBeLessThan(uncompressed.messages / 1.5)
    expect(compressed.messages).toBeLessThan(1000)
    expect(compressed.bytesSent).toBeLessThan(uncompressed.bytesSent)
    expect(compressed.pointsSent).toBeLessThanOrEqual(uncompressed.pointsSent)
  })

  it('compression toggle constant is enabled by default', () => {
    expect(STROKE_COMPRESSION_ENABLED).toBe(true)
  })
})
