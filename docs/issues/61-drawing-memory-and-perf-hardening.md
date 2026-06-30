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

- [ ] `DrawingSurface` releases/nulls the off-screen canvas ref on unmount
- [ ] A per-Entry cap (max strokes and/or total points) bounds the server stroke buffer; over-cap
      input is dropped or the turn handles it gracefully (with a test)
- [ ] `floodFill` constructs `ImageData` from the existing buffer without the redundant copy
- [ ] Decision recorded on stroke `color`/`width` validation (validate or document as intentional)

## Blocked by

- None

## Notes

- Builds on [36](done/36-drawing-round-v3-stroke-compression.md) and
  [49](done/49-drawing-surface-tests.md).
