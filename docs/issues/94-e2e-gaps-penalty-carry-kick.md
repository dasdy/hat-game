# 94 — e2e coverage: penalty modes, carry-over round boundary, remote host kick

## Context

The Playwright suite (`web/e2e/`) is broad: smoke (6 specs) plus `@full` coverage of drawing,
reconnect, shared device, local game, play formats, teams, and user removal
([46](done/46-e2e-full-gameplay-path.md), [54](done/54-comprehensive-e2e-suite.md)). It has a
mature helper layer (`web/e2e/helpers/play.ts`, 672 lines).

## Problem

Three shipped, logic-heavy flows have zero e2e coverage:

- **Penalty modes** (ADR [0014](../adr/0014-penalty-modes-easy-hard.md), ADR
  [0018](../adr/0018-penalty-restriction-turn-scoped.md)): `grep -ri penalt web/e2e` finds no hits.
  Easy discard (0-cost, immediate hat return) and Hard (−1, turn-scoped hold, recap row,
  unrestricted re-entry) are exercised only in unit tests
  (`server/play_penalty_test.go`, `localEngine.test.ts`), never through the real UI.
- **Carry-over round boundary** (ADR
  [0016](../adr/0016-carry-remaining-time-into-next-round.md)): emptying the Hat mid-Turn should
  keep the same Describer with leftover time and the resume splash
  (`TurnWire.carryRemainingMs`). No e2e drives it, only the implicit
  full-game-reaches-Finished path.
- **Host kicks a remote player** ([84](done/84-host-kick-from-lobby.md), PR #103): the
  `user-removal` spec covers shared-device seat removal and even asserts remote players have no
  removal panel, but no test has the Host evict a remote guest and verifies the guest's client
  lands on the kicked state (`KICKED`, no auto-reconnect) and the roster updates for others.

These are exactly the flows where the two engines, the wire layer, and the UI all interlock, so
unit coverage alone leaves integration regressions (wrong recap row, stale roster, resurrected
socket) undetectable.

## Acceptance criteria

- [ ] `@full` spec for penalty: Hard mode. Describer takes a penalty, score shows −1, entry
      absent from the Hat count until turn close, recap shows the penalty row, entry redrawable
      next Turn. Easy mode: discard returns the entry immediately (hat count restored same
      Turn), no recap row, discard tally visible.
- [ ] `@full` spec for carry-over: a small hat emptied mid-Turn on Round 1 or 2 keeps the same
      Describer, shows the resume splash with leftover time, and starts the next Round without
      intermission. Contrast case where a Round ends by timeout: intermission and next unit with
      a full clock.
- [ ] `@full` spec for remote kick: Host kicks a remote guest from the Configuration lobby.
      Guest sees the kicked or removed state and does not auto-reconnect. Other clients' rosters
      update. The seat is reusable per current rules.
- [ ] New flows reuse or extend `helpers/play.ts` (settings setup already supports custom timers.
      Add penalty-mode and small-hat setup helpers as needed) rather than inlining setup.
- [ ] At least one penalty assertion runs in the local game path too (penalty is
      both-engines. The local e2e harness from `local-game.spec` already exists).
- [ ] Suite stays deterministic. Use dev-mode seeding (ADR
      [0017](../adr/0017-developer-mode.md)) or short custom timers. No sleeps against the real
      60s clock.

## Blocked by

- None.

## Notes

- Keep these out of `@smoke`. They are depth tests. Smoke should stay fast.
- The carry-over spec doubles as the regression net for
  [85](85-per-round-turn-timers.md) (per-Round timers change the clock-read path that carry-over
  consumes). Landing this first makes 85 safer.
- Orthogonal to [97](done/97-test-suite-dedup.md) chunk K (e2e-internal clone removal and ID
  renumbers). This issue adds depth. 97 does not cut e2e just because units already cover
  the rule.
