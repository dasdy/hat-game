// Shared canvas constants for the Drawing Round (issue 11) and the standalone demo. The palette is
// the fixed pen color set; brush sizes and tools were extended in issue 12.

export const DRAWING_PALETTE = [
  '#1a1a2e',
  '#ff5a5f',
  '#3d8bff',
  '#2ec27e',
] as const

export const BRUSH_SIZES = {
  small: 3,
  medium: 5,
  large: 10,
} as const

export type BrushSizeKey = keyof typeof BRUSH_SIZES

export const MEDIUM_BRUSH_WIDTH = BRUSH_SIZES.medium
