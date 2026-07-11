# 86 — Cross-engine behavioral parity harness

## Context

Two rule engines implement the same game (ADR [0006](../adr/0006-local-game-client-engine.md)):
Go for Online games (`server/play.go`, `play_recap.go`, `turn_close.go`, `telemetry.go`) and TS
for Local games (`web/src/local/engine/`). The mirrored logic is deliberate and documented with
"keep in sync" headers (`web/src/local/engine/scoring.ts`, `recap.ts:4`, `telemetry.ts:4`; see
[59](done/59-decompose-local-engine.md), [65](done/65-style-consistency-cleanup.md),
[76](done/76-local-turn-recap-parity.md)). The duplicated surface keeps growing: telemetry alone
is now 585 lines (TS) vs 723 lines (Go) of parallel heuristics, and penalty modes (ADR
[0014](../adr/0014-penalty-modes-easy-hard.md)), recap revision (ADR
[0010](../adr/0010-turn-recap-scoring-authority.md)), and carry-over round boundaries (ADR
[0016](../adr/0016-carry-remaining-time-into-next-round.md)) all live twice.

## Problem

Nothing asserts the two engines actually agree. The existing contract tests
(`server/protocol_contract_test.go`, `web/src/game/protocolContract.test.ts`, shared
`testdata/protocol_vocab.json` + `testdata/protocol_fixtures/`) validate wire *vocabulary, shape,
and fold* — event/command/error-code sets and that recorded Go snapshots fold on the client. They
never check *gameplay equivalence*: given the same players, entries, and command sequence, do both
engines compute the same scores, rotation, hat contents, penalty effects, round boundaries, and
stat callouts? Each engine's logic is tested independently (`server/play_*_test.go` vs
`web/src/local/localEngine.test.ts`) with no shared oracle, so a divergence — exactly in the
logic-heavy areas like penalty holds, recap recompute, and carry-over — would ship undetected.

## Acceptance criteria

- [x] Golden gameplay scripts live in `testdata/` (extending the existing shared-fixture
      convention): each script fixes players/teams/format/settings, submitted entries, a pinned
      rotation permutation (rotation shuffle is an injectable seam per ADR
      [0015](../adr/0015-seedable-rotation-order-shuffle.md); local engine equivalent), and an
      ordered command sequence (start turn, got-it, penalty, timeout, recap revise/confirm,
      next round).
- [x] A Go test replays each script through the online engine and records/asserts the expected
      outcome: per-unit scores, turn log, hat contents (including penalty hold), round/turn
      pointers, carry-over, and game stats/callouts.
- [x] A Vitest test replays the same scripts through the local engine and asserts the *same*
      expected outcome (one expectation file per script, consumed by both suites — divergence
      fails whichever side drifted).
- [x] Scripts cover at minimum: Teams + FFA scoring; Easy and Hard penalty (including Hard hold
      re-entry after turn close, ADR [0018](../adr/0018-penalty-restriction-turn-scoped.md));
      recap revision flipping missed↔got-it including the final in-hand entry
      ([68](done/68-final-entry-grace-on-turn-end.md)); `hatEmpty` carry-over vs timeout round
      end (ADR 0016); a full game to Finished with stat callouts compared.
- [x] Documented in the fixture README (or file headers) how to regenerate/extend scripts, and
      the online-only concerns intentionally out of scope (rejoin, host transfer, server reapers,
      recap deadline — per ADR 0006).
- [x] `make test` runs both sides; a deliberate scoring change now requires touching one shared
      expectation instead of two independent test suites.

## Resolution

Landed as `testdata/parity/` (10 golden scripts + one expectation each), replayed by
`server/parity_test.go` (online engine, also the expectation authority via
`HAT_PARITY_UPDATE=1`) and `web/src/local/parity.test.ts` (local engine). Both suites normalize
to logical identifiers (units by Team name / nickname, entries by text) and assert one shared
expectation: stage, round, phase, describer, carry-over, per-unit scores + round subtotals, Hat
and Penalty-hold contents, recap turn log, and Finished-screen callouts. Determinism uses the
existing seams only (identity Hat shuffle + injected rotation permutation + `now`); the TS Hat
shuffle is pinned test-only via a `vi.mock` of `engine/util.shuffle`, so no engine code changed.
Coverage: Teams + FFA scoring, Easy + Hard penalty (hold in recap and re-entry after close),
recap revision both directions incl. the final in-hand entry, `hatEmpty` carry-over vs timeout
Round end, a full game to Finished with callouts, and a reverse rotation permutation. All 10
scripts agree across both engines. See `testdata/parity/README.md`.

## Blocked by

- None. (Lands more cleanly before large engine refactors [87](87-extract-telemetry-from-game.md)
  and [89](89-resume-adr-0013-package-extraction.md) so parity is guarded while code moves.)

## Notes

- Timing-dependent stats (fastest/slowest guess) need scripts to carry explicit timestamps or an
  injectable clock on both sides — the Go `TurnClock` (`server/turnclock.go`) and
  `web/src/local/localTurnClock.ts` are the existing seams.
- Keep Secret Entry text out of any fixture output that mimics broadcast payloads (ADR
  [0002](../adr/0002-event-log-state-sync.md), 0012 invariant); fixtures live in `testdata/`, not
  in wire logs, so plain words are fine there.
