// Shared canvas constants for the Drawing Round (issue 11) and the standalone demo. The palette is
// the fixed pen color set; brush sizes and tools were extended in issue 12.

export const DRAWING_PALETTE = [
  '#1a1a2e', // ink (default)
  '#4a4a68', // slate
  '#795548', // brown
  '#ff5a5f', // toy red
  '#ff8c42', // orange
  '#ffd23f', // toy yellow
  '#2ec27e', // toy green
  '#26c6b8', // teal
  '#3d8bff', // toy blue
  '#1565c0', // navy
  '#9b6dff', // toy purple
  '#e040fb', // magenta
  '#ff6b9d', // pink
  '#b71c1c', // maroon
  '#7cb342', // lime
  '#5d4037', // dark brown
] as const

export const BRUSH_SIZES = {
  small: 3,
  medium: 5,
  large: 10,
} as const

export type BrushSizeKey = keyof typeof BRUSH_SIZES

export const MEDIUM_BRUSH_WIDTH = BRUSH_SIZES.medium

// Stroke compression (issue 36): batching + min-distance on Describer outbound path.
export const STROKE_COMPRESSION_ENABLED = true
/** Max interval between batched strokePoints sends (~25 msg/s). */
export const STROKE_BATCH_INTERVAL_MS = 40
/** Normalized Euclidean ε; ~1px at 500px canvas width. */
export const STROKE_MIN_DISTANCE = 0.002
