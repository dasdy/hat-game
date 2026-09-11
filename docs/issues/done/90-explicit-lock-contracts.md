# 90 — Make lock contracts explicit (Go)

## Context

The server has four lock domains: the registry `sync.RWMutex` (`registry.go:30`) guarding both
the games map *and* every `Game`'s contents; `Hub.mu` (`hub.go:83`) for the connection registry;
and per-connection `wsConn.seatMu` / `wsConn.sendMu` (`hub.go:24,32`).
[31](done/31-registry-guarded-mutation-helper.md) added the `mutateLocked[T]` /
`drawingMutate[T]` helpers (`registry_mutate.go`) and
[44](done/44-registry-lock-safety-and-race-ci.md) added race CI, so the *entry points* are
guarded.

## Problem

Below the entry points, correctness rests on prose. Seventeen "caller must hold" comment
contracts span nine files (`hat_draw.go:9,21,55`; `play.go:258,281,434,528`;
`strokes.go:108,131,138,147,160`; `scoping.go:57`; `telemetry.go:95`; `snapshot.go:30`;
`join.go:87`), and all 99 `Game` methods are safe only if called from inside a
`mutateLocked`/`RLock` region — an invariant no tool checks. Naming is inconsistent: hub-side
helpers use the `...Locked` suffix (`closeLocked`, `seatLocked`, `claimSeatLocked`,
`evictKickedSeatLocked` at `hub.go:72,368-403`), registry-side domain helpers mostly don't
(`drawEntry`, `resolveEntryOutcome`, …), so a reader can't tell from a call site whether a
function expects the lock. There is also no written lock-ordering rule between the registry lock
and the hub locks, which [88](done/88-split-hub-fanout-from-transport.md) started exercising.

## Acceptance criteria

- [x] One convention, applied everywhere: every function/method that requires a lock already held
      carries the `...Locked` suffix (matching existing hub style), and the 17 prose contracts
      are converted; a `grep -rn 'caller must hold' server/` afterwards should only hit the
      convention's own doc comment, if anything. Landed with
      [89](done/89-resume-adr-0013-package-extraction.md) phase-2 preparation, with one deviation: the
      suffix went on the five `Registry` helpers that expect the lock
      (`resolveEntryOutcomeLocked`, `startNextRoundLocked`, `closeTurnIntoRecapLocked`,
      `confirmTurnCloseLocked`, `confirmRoundCarryLocked`), *not* on the ~99 `Game` methods. All
      of those require the lock, so the suffix would repeat one fact ninety times -- and once ADR
      [0013](../adr/0013-backend-package-boundaries.md) phase 2 moves `Game` into `domain`, it
      would name a lock the package does not own. The contract is stated once on the `Game` type
      instead. The remaining `caller must hold` hits are free functions, file headers, and the
      hub's own explanations of *which* lock.
- [x] The lock domains and their **ordering rule** are documented in one place (a header in
      `registry_mutate.go`), instead of being folklore. Landed with
      [89](done/89-resume-adr-0013-package-extraction.md). Note the rule is the reverse of this
      issue's guess: the legal nesting is `Hub.mu` **then** `Registry.mu` (`releaseSeat`,
      `sendSnapshot`), and it is `Registry.mu` then `Hub.mu` that is forbidden -- which is what
      `broadcaster.go` was saying from the other side. `sendMu` innermost is correct.
- [x] Structural enforcement where cheap: domain mutators reachable only via
      `mutateLocked`-style helpers (unexported methods on an unexported locked-view type, or
      equivalent) so calling a `...Locked` function without the lock is hard to write by
      accident — pick the lightest mechanism that the ADR
      [0013](../adr/0013-backend-package-boundaries.md) split ([89](done/89-resume-adr-0013-package-extraction.md))
      won't immediately invalidate. Landed as unexported `lockedGame` in
      `server/registry/registry_mutate.go`: the seven expect-lock Registry helpers take
      `lockedGame`, and `mutateLocked` / `drawingMutate` / direct lock sites construct it via
      `hold`. Accidental `resolveEntryOutcomeLocked(reg.Get(id), now)` does not compile. Domain
      stays lock-unaware; `Get` / `Create` / `EditUnderLock` still return or take `*domain.Game`
      for tests and the HTTP create path.
- [x] Race CI from [44](done/44-registry-lock-safety-and-race-ci.md) still passes; add a stress
      test (concurrent commands against one game) if one doesn't already cover the renamed
      paths. `TestConcurrentCommandsOneGame` in `server/registry/lock_contract_test.go` races
      GotIt / Penalty / StartTurn / ConfirmTurnRecap and guarded reads against one Game; the
      same file pins the Locked helper signatures to `lockedGame`.
- [x] No behavior change; rename-only commits kept separate from any mechanism commit. The
      rename half rode with [89](done/89-resume-adr-0013-package-extraction.md); the mechanism
      and stress test are separate commits on this slice.

## Blocked by

- None. Coordinate with [89](done/89-resume-adr-0013-package-extraction.md) phase 1 (both touch
  `registry_mutate.go`) — land whichever goes first, rebase the other.

## Notes

- Don't reach for per-`Game` mutexes here: the single registry RWMutex is a deliberate,
  documented trade-off ([09](done/09-registry-read-write-lock.md)) and game counts are capped
  ([82](done/82-concurrent-game-cap.md)). This slice is about making the existing discipline
  visible and checkable, not changing the concurrency model.
