# 49 — Drawing surface test coverage

## Context

Round 2 Drawing shipped in issues [11](done/11-drawing-round.md),
[12](done/12-drawing-round-v2.md), and [36](done/36-drawing-round-v3-stroke-compression.md).
Client modules `useDrawingSurface`, `DrawingBoard`, and `DrawingSurface` implement canvas
input, stroke rendering, and sync with the server stroke protocol (ADR 0005).

## Problem

Drawing UI has no automated tests. Stroke compression, pointer handling, and describer vs
guesser visibility are regression-prone during refactors to `connection.ts` ([41](41-split-connection-ts.md))
and FFA guesser scoping ([17](17-free-for-all-online-play.md)). Bugs surface only in manual
device testing.

## Proposed approach

Add Testing Library + canvas mock tests:

- **`useDrawingSurface`** — pointer down/move/up produces stroke points; batching hooks fire.
- **`DrawingBoard`** — renders strokes from props; readonly vs interactive modes.
- **`DrawingSurface`** — wires hook to board; describer can draw, guesser view read-only.

Use fixture stroke data from server compression tests where possible. No Playwright required
in this slice (see [46](46-e2e-full-gameplay-path.md) for E2E).

## Acceptance criteria

- [x] Unit tests for `useDrawingSurface` cover stroke capture and clear/reset
- [x] `DrawingBoard` test asserts rendered stroke count / readonly guard
- [x] `DrawingSurface` test covers describer interactive vs non-describer passive mode
- [x] Tests run in CI via `npm test`
- [x] New coverage visible in `test:coverage` report for drawing modules

## Blocked by

- None — can start immediately

## Notes

- `/drawing-demo` removal is issue 30; tests should target production `DrawingSurface` paths.
