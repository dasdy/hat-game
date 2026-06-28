# 43 — Finished-game reaping

## Context

Issue [07](07-lifecycle-reapers.md) implemented pre-play (15 min) and in-play (5 min
no-progress) reapers. Reaping removes games from the registry and pushes `gameEnded` to
connected clients. ADR 0001 assumes in-memory games are transient and freed when no longer
needed.

## Problem

Games that reach the **Finished** stage are never removed from the registry. Every completed
match leaks memory until process restart. On a long-running public instance this is unbounded
growth. Clients disconnect after **Finished**, so there is no connected audience to notify —
reaping finished games is a silent server-side cleanup.

## Proposed approach

Add a **post-finished reaper** (configurable TTL, e.g. 30–60 minutes after stage becomes
Finished) or reap on a shorter delay once all clients have disconnected and grace periods
expired. Reuse the existing reaper sweep in `server/reaper.go` and `Registry.Delete`
pattern from issue 07. Do not emit `gameEnded` for finished-game cleanup (clients already
saw the final board); log at debug/info for observability.

## Acceptance criteria

- [x] Games in **Finished** stage are removed from the registry after a documented TTL (or all-clients-gone + TTL)
- [x] Reap does not affect in-progress Configuration, Submission, or Play games
- [x] `Registry.Len` / memory does not grow without bound across many completed games in tests
- [x] Tests cover finished-game reap timing and regression for existing pre-play / in-play reapers
- [x] TTL constant documented alongside existing reaper caps in code or ADR reference

## Progress

**Complete.** Merged in PR #59. Post-finished reaper in `server/reaper.go` with
`finishedTTL` (30 minutes); `Game.FinishedAt` set in `finish(now)` when the Game enters
Finished. Silent cleanup — no `onReap` / `gameEnded` push. Tests: `server/reaper_test.go`
(`TestReaperReapsFinishedPastTTL`, `TestReaperLeavesFinishedWithinTTL`,
`TestReaperManyFinishedGamesDoNotGrowRegistry`; existing pre-play / in-play caps unchanged).

## Blocked by

- None — can start immediately

## Notes

- Distinct from client **Local game** storage clear on dismiss (issue 15).
- If join-by-code lookup scans the registry ([51](../51-backend-layering-and-robustness.md)), fewer stale games also speeds lookup.
