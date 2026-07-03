# 61 — Drawing subsystem memory & perf hardening

## Context

Review of the drawing/canvas subsystem (ADR 0005 conformance otherwise verified: strokes relay
outside the event log, per-Entry buffer clears on Entry boundary, reconnect snapshot includes the
buffer, no echo to sender) surfaced a cluster of small memory/perf issues.

## Problem

Individually minor, collectively worth a slice:

- **Off-screen canvas leak:** `web/src/drawing/DrawingSurface.tsx` creates a `committedCanvasRef`
  canvas via `document.createElement('canvas')` with no unmount cleanup. Bounded by Turn lifecycle
  but a real leak pattern.
- **Unbounded server stroke buffer:** `server/strokes.go` caps point *rate* (token bucket) but not
  the accumulated stroke count / total points per Entry, so the per-Entry buffer can grow large.
- **Redundant flood-fill copy:** `web/src/drawing/floodFill.ts:119-120` re-wraps an existing
  `Uint8ClampedArray` in a new one before constructing `ImageData`; pass it directly.
- **No server validation of stroke `color`/`width`:** `server/ws_handlers_play.go` ~238-260 relays
  unvalidated values to all clients (may be acceptable under honor-system ADR 0003 — decide).

## Acceptance criteria

- [x] `DrawingSurface` releases/nulls the off-screen canvas ref on unmount
- [x] A per-Entry cap (max strokes and/or total points) bounds the server stroke buffer; over-cap
      input is dropped or the turn handles it gracefully (with a test)
- [x] `floodFill` constructs `ImageData` from the existing buffer without the redundant copy
- [x] Decision recorded on stroke `color`/`width` validation (validate or document as intentional)

## Decisions

- **Buffer cap:** `server/strokes.go` now bounds the per-Entry buffer by both a stroke-count cap
  (`maxEntryStrokes = 2000`) and a total-point cap (`maxEntryStrokePoints = 20000`). Over-cap input
  is dropped silently — a new stroke is rejected once either cap is hit, and an in-progress stroke
  coalesces its last sample in place instead of growing. Covered by `TestStrokeBufferStrokeCountCap`
  and `TestStrokeBufferPointCap`.
- **Stroke `color`/`width`: validate & clamp.** These are wire params, not drawing *content*, so
  bounding them does not breach honor-system ADR 0003. The server normalizes a malformed `color` to
  black and clamps `width` to `[1, 64]` before relaying (`normalizeStrokeColor`/`clampStrokeWidth`,
  `TestStrokeParamsSanitized`). Recorded in ADR 0005.
- **`floodFill` copy:** the copy was load-bearing only for the TS type (`ArrayBufferLike` →
  `ArrayBuffer`). Narrowing `floodFillImageData` to `Uint8ClampedArray<ArrayBuffer>` lets the result
  go straight into `new ImageData(...)` with no runtime copy.

## Blocked by

- None

## Notes

- Builds on [36](36-drawing-round-v3-stroke-compression.md) and
  [49](49-drawing-surface-tests.md).
