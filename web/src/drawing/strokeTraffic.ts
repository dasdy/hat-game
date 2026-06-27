import { STROKE_COMPRESSION_ENABLED } from './constants'

export interface StrokeTrafficCounts {
  messages: number
  points: number
  bytes: number
}

export interface StrokeTrafficSnapshot {
  actual: StrokeTrafficCounts
  baseline: StrokeTrafficCounts
  compressionEnabled: boolean
}

export function emptyStrokeTrafficSnapshot(): StrokeTrafficSnapshot {
  const zero = { messages: 0, points: 0, bytes: 0 }
  return {
    actual: { ...zero },
    baseline: { ...zero },
    compressionEnabled: STROKE_COMPRESSION_ENABLED,
  }
}

export function formatTrafficBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`
  }
  return `${(bytes / 1024).toFixed(1)} KB`
}
