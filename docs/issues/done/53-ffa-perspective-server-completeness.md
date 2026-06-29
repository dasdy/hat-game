# 53 — FFA server-side perspective completeness

## Context

Issue [17](17-free-for-all-online-play.md) implements **Free-for-all** online **Play**:
Player round-robin, guesser-scoped events for all non-Describers, and Describer-only
**Entry** text (ADR 0002, ADR 0008). Client `PlayView` branches on role; server scopes
events per recipient.

## Problem

Review found **FFA perspective incomplete server-side**: non-describer Players should receive
guesser-appropriate snapshots and events via a consistent `PerspectiveWatcher` (or equivalent)
path for all non-describers. Gaps can cause wrong UI data, missing canvas strokes, or
over-broad Entry leakage if scoping is special-cased per handler instead of centralized.

## Proposed approach

Audit FFA event scoping in `server/` (snapshot builders, `scopeEventPayload`, play events,
drawing strokes). Ensure one code path classifies each connected Player as Describer vs
guesser vs Host-watcher (if any) for FFA — no watcher role in FFA per ADR 0008. Align with
Teams scoping patterns from issue [29](29-split-scoping-seat-accessors.md).

Add regression tests: three-player FFA, each Player as Describer once; assert per-recipient
payloads omit Entry text for non-Describers and include guesser fields for all other Players.

## Acceptance criteria

- [x] FFA snapshots and live events use a single perspective classification per Player
- [x] All non-Describers receive guesser-scoped play and drawing events; no watcher-only gap
- [x] Secret **Entry** text never appears in non-Describer payloads (ADR 0002)
- [x] Tests cover three-player FFA rotation with per-recipient payload assertions
- [x] **Teams** format scoping unchanged (regression tests pass)
- [x] Open criterion on issue 17 (Round 2 Drawing for FFA) satisfied or explicitly closed with test reference

## Blocked by

- 17 — Free-for-all: Online Play (complete; this closes remaining server scoping gaps)

## Notes

- Ties to [44](44-registry-lock-safety-and-race-ci.md) if scoping reads game state off-lock.
- Drawing round inherits guesser set once scoping is correct ([17](17-free-for-all-online-play.md) notes).
- **Drawing (issue 17):** FFA stroke relay covered by `TestFFADrawingStrokeRelayFanOut`; snapshot Entry secrecy is format-agnostic via Describer-ID checks (`TestStrokesInScopedSnapshot`).
