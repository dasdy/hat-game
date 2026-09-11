# 51 — Backend layering and robustness cleanup

## Context

The Go server places `Game`, `Registry`, `Hub`, WS handlers, and play logic largely in
package `main` under `server/`. Issue [31](done/31-registry-guarded-mutation-helper.md)
reduced registry boilerplate. Deeper structural split was deferred. Review also flagged
smaller correctness and maintainability issues in hot paths.

## Problem

- **God package.** Testing and reuse are harder. Boundaries between domain, transport, and
  registry are implicit.
- **FFA / Teams naming.** `TeamOrder` and related fields act as rotation units for both
  Teams and Players, overloading "team" terminology (ADR 0008).
- **`GetByJoinCode`.** O(n) linear scan over all games. Worsened by
  [43](done/43-finished-game-reaping.md) if finished games linger.
- **`Registry.Create()`.** Panics on failure instead of returning an error to the handler.
- **`scopeEventPayload`.** Mutates the event map in place. Fragile if the same payload is
  scoped twice or retained for logging.
- **`StrokePoints`.** Uses `time.Now()` instead of injectable `r.now`, hurting deterministic
  tests ([44](44-registry-lock-safety-and-race-ci.md)).

## Proposed approach

Lower-priority incremental slice. Tackle when touching adjacent code:

1. **Package split (optional phase 1).** Extract `domain`, `registry`, `hub` packages without
   changing wire API. `main` wires them.
2. **Rename or alias** rotation-unit types/docs so FFA Player units are not called "teams" in
   new code (avoid big-bang rename).
3. **Join-code index.** Map join code to game ID maintained on create/delete.
4. **`Create` error.** Return `(*Game, error)`. Map to HTTP/WS error codes.
5. **`scopeEventPayload`.** Copy-on-scope or document immutability. Add test for double-scope.
6. **Clock injection.** Stroke timestamps use registry/game clock helper in tests.

## Acceptance criteria

- [x] Documented plan for package boundaries (even if phase 1 is only `registry` extracted)
- [x] Join-code lookup is O(1) average case via index updated on create/delete/reap
- [x] `Registry.Create` returns error. No panic on expected failures (e.g. code collision)
- [x] `scopeEventPayload` does not mutate shared maps unexpectedly. Test covers double-scope
- [x] `StrokePoints` uses injectable clock in tests
- [x] Rotation-unit naming clarified in `CONTEXT.md` or code comments (Teams vs FFA Player unit)

## Blocked by

- None. Opportunistic / lower priority

## Notes

- Not a blocker for features. Prefer small PRs per bullet.
- Full domain extraction can follow after penalty/recap play refactor ([39](done/39-play-state-refactor.md)).
