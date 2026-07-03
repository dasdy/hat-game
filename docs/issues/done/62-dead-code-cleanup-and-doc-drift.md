# 62 — Dead code cleanup, stroke-compression decision, ADR 0005 drift

## Context

Review found a handful of dead/leftover items and one documentation drift. Grouped into a single
cleanup slice.

## Problem

- **Dead drawing exports:** `web/src/drawing/canvasStore.ts:138-140` `emptyCanvasView` and the
  `EMPTY_CANVAS` constant are exported but unused; `getView()`/`loadSnapshot` also return internal
  array references (encapsulation leak, currently safe).
- **Deprecated wrapper:** `server/hub.go:124-127` `TurnEnded` exists only for test compatibility,
  delegating to `TurnRecap`.
- **Discarded return:** `server/reaper.go:95` `sweep()` returns a reaped count that callers ignore.
- **Skipped test / disabled feature:** `server/strokes_test.go:435` `t.Skip("compression
  disabled")` guards stroke-compression behind a flag — decide whether to re-enable or remove the
  dead path.
- **ADR drift:** `docs/adr/0005-drawing-round-canvas-sync.md` still says stroke flood protection is
  "deferred", but the per-Game point-rate token bucket is implemented (`server/strokes.go`).

## Acceptance criteria

- [x] Remove unused `emptyCanvasView`/`EMPTY_CANVAS`; return copies/readonly from `canvasStore`
      accessors (or document why refs are safe)
- [x] Remove `Hub.TurnEnded` and update the tests that use it to call `TurnRecap` directly
- [x] `reaper.go` `sweep()` count is used (log/metric) or the return is dropped
- [x] Stroke-compression decision made: re-enable + remove the `t.Skip`, or delete the disabled
      path and its test
- [x] ADR 0005 updated to reflect that point-rate flood protection is implemented (note any
      stroke-count cap still deferred — see [61](61-drawing-memory-and-perf-hardening.md))

## Decisions

- **`emptyCanvasView`/`EMPTY_CANVAS`:** the "unused" claim was itself drift — `emptyCanvasView` is
  used by `local/useLocalGame.ts`. It was a shared-singleton leak, though (every call returned the
  same `EMPTY_CANVAS` object). Fixed by dropping the constant and returning a fresh object per call;
  `CanvasStore.getView()` now documents why returning the internal (never-mutated-in-place) array is
  safe and intentional — copying on this hot path would regress issue 61's perf goal.
- **`Hub.TurnEnded`:** had no callers at all (tests already used `hub.TurnRecap`), so it was deleted
  outright along with the now-redundant `compression_enabled` log field.
- **`sweep()` count:** now logged (`logReapSweep`) when a sweep reaps anything.
- **Stroke compression:** the flag was already `true`, so the `t.Skip` never fired and the only dead
  code was the `if !flag` branch. Removed the `strokeCompressionEnabled` flag entirely (compression
  is unconditional) and the skip guard.

## Blocked by

- None

## Notes

- Pure cleanup; no behavior change beyond the stroke-compression decision.
