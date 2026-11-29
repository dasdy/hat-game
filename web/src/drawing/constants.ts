// Shared canvas constants for the Drawing Round (issue 11) and the standalone demo. The palette is
// the fixed pen color set; brush sizes and tools were extended in issue 12.

export const DRAWING_WHITE = '#ffffff'

export const DRAWING_PALETTE = [
  '#1a1a2e', // ink (default)
  DRAWING_WHITE, // white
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

/**
 * The swatches shown up front in the Describer's tool rail (Drawing layout A). The rest of
 * {@link DRAWING_PALETTE} sits behind the "more colors" popover.
 */
export const DRAWING_PALETTE_PRIMARY = [
  '#1a1a2e', // ink
  '#ff5a5f', // toy red
  '#ffd23f', // toy yellow
  '#2ec27e', // toy green
  '#3d8bff', // toy blue
  '#9b6dff', // toy purple
  '#ff8c42', // orange
  '#795548', // brown
] as const

export const BRUSH_SIZES = {
  small: 3,
  medium: 5,
  large: 10,
} as const

export type BrushSizeKey = keyof typeof BRUSH_SIZES

export const MEDIUM_BRUSH_WIDTH = BRUSH_SIZES.medium

// Continuous brush-width range for the Describer's slider (issue 12 follow-up). The old "large"
// (10px) lands at (10-1)/(16-1) = 60% of the track, so the new max is noticeably fatter.
export const MIN_BRUSH_WIDTH = 1
export const MAX_BRUSH_WIDTH = 16
export const DEFAULT_BRUSH_WIDTH = 5

// Stroke compression (issue 36): batching + min-distance on Describer outbound path.
export const STROKE_COMPRESSION_ENABLED = true
/** Max interval between batched strokePoints sends (~25 msg/s). */
export const STROKE_BATCH_INTERVAL_MS = 40
/** Normalized Euclidean ε; ~1px at 500px canvas width. */
export const STROKE_MIN_DISTANCE = 0.002
