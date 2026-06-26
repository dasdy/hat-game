# 28 — Dedup the `GotIt` boundary state machine

## What to build

The three-way turn-boundary state machine — continue-turn / round-ended-intermission /
game-finished — is implemented twice: once in the domain (`GotIt`) and again in the WS
handler (`handleGotIt`), which re-derives the same boundary via a parallel `switch`. This
is change-one-change-both coupling around the most logic-dense part of the game
(scoring + boundary, with the Teams-vs-FFA fork in `creditEntry`).

Have the domain return a typed boundary result that the handler dispatches on directly,
so the handler never re-computes which boundary occurred. One source of truth for the
state machine.

## Acceptance criteria

- [ ] `GotIt` returns a typed boundary the handler switches on; `handleGotIt` no longer re-derives the boundary
- [ ] Fan-out (finished / round-ended / continue) is driven by the domain's result, not a duplicated handler-side `switch`
- [ ] Teams and Free-for-all scoring outcomes are unchanged
- [ ] Existing `play_test.go`, `play_ffa_test.go`, `ws_play_test.go` pass; add a test asserting the handler dispatches on the domain result
- [ ] No protocol/event change visible to clients

## Blocked by

- 27 — `ws_handlers` dispatch table & handler preamble helper

## Notes

- Honor invariants: server owns clock and stage transitions; round-boundary semantics (empty Hat ends turn; next round refills and resumes with next team) must not change.
