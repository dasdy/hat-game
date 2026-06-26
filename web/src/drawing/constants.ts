// Shared canvas constants for the Drawing Round (issue 11) and the standalone demo. The palette is
// the fixed pen color set and MEDIUM_BRUSH_WIDTH is the single brush size — no eraser, fill, or
// width control in v1 (deferred to issue 12).

export const DRAWING_PALETTE = [
  '#1a1a2e',
  '#ff5a5f',
  '#3d8bff',
  '#2ec27e',
] as const

export const MEDIUM_BRUSH_WIDTH = 5
