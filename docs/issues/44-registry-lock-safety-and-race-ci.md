# 44 — Registry lock safety & `-race` in CI

## Context

Issue [09](done/09-registry-read-write-lock.md) introduced `RWMutex`; issue
[31](done/31-registry-guarded-mutation-helper.md) deduplicated guarded-mutation preambles.
ADR-aligned convention: registry write lock held for mutations; `Get` returns live `*Game`
pointers that must not be read off-lock if writers exist.

## Problem

Code review found **off-lock `registry.Get()` reads in WS handlers** and play paths that
violate the documented contract — data races under concurrency. Drawing `StrokePoints` and
related methods duplicate raw `Lock`/`Unlock` boilerplate instead of the shared
`mutateLocked` helper. CI does not run `go test -race`, so regressions slip through. Issue
31 explicitly required `-race` clean locally but that is not enforced in CI.

## Proposed approach

1. Audit all `registry.Get` / `GetByJoinCode` call sites; ensure mutations run under write
   lock via registry methods, not handler-local pointer tweaks.
2. Migrate remaining stroke/play registry methods onto `mutateLocked` (or equivalent).
3. Add `go test ./... -race` to CI (may require build-web prerequisite from
   [45](done/45-ci-and-test-infrastructure.md)).
4. Fix any races `-race` reports; add a concurrent handler test if gaps remain.

## Acceptance criteria

- [ ] No handler reads or mutates `*Game` off the registry lock contract documented in issue 09
- [ ] Stroke-related registry methods use the shared guarded-mutation helper
- [ ] CI runs `go test ./... -race` on every PR and is green
- [ ] At least one test exercises concurrent WS handler + registry access without races
- [ ] Existing behavior unchanged aside from race fixes

## Blocked by

- None — coordinate with [45](done/45-ci-and-test-infrastructure.md) for CI job wiring

## Notes

- `StrokePoints` using `time.Now()` instead of injectable `r.now` is tracked in
  [51](51-backend-layering-and-robustness.md) for test determinism.
