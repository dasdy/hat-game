# 31 — Registry guarded-mutation preamble helper

## What to build

Roughly 20 `Registry` methods across `config.go`, `submission.go`, `join.go`,
`shared_device.go`, and `play.go` repeat the same preamble: take the lock → fetch the
game by ID → stage/format guard → mutate → build the wire result. `config.go` (~399 LOC,
8 methods) is the densest example, every method re-opening with an identical
`Lock → games[id] → requireConfiguration → requireTeamsFormat` block.

Extract a small guarded-mutation helper (e.g. a function that takes the game ID, a set of
guards, and a mutation closure, handling lock acquisition and not-found uniformly) so each
method drops to its distinctive logic. This is line-count and consistency cleanup, not a
complexity fix — the per-method logic is already simple.

## Acceptance criteria

- [x] A shared helper encapsulates lock + game-lookup + guard + not-found handling
- [x] The repetitive registry methods are refactored onto the helper; the duplicated preamble is gone
- [x] Locking discipline is unchanged (same lock held over the same critical section); `go test ./... -race` is clean
- [x] All existing registry/config/play tests pass unchanged; no behavior change
- [x] Error codes for not-found / wrong-stage / wrong-format are identical to today

## Blocked by

- None — can start immediately

## Notes

- Lowest-priority slice; do opportunistically when touching these files.
- Must preserve the registry locking convention (ADR-aligned read/write lock usage from issue 09).
