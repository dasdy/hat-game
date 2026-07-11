# 88 — Split Hub game-event fan-out from socket transport (Go)

## Context

`server/hub.go` (599 lines, 70 methods on `Hub`) owns two distinct jobs:

1. **Raw WebSocket transport** — `wsConn`, read/write pumps (`hub.go:466`, `hub.go:566`),
   connection registry under `Hub.mu`, per-connection seat/send locks, supersession (ADR
   [0011](../adr/0011-multi-tab-newest-wins-supersession.md)), enqueue/close plumbing.
2. **Game-event broadcasting** — domain-aware fan-out such as `GameEnded`, `TurnRecap`,
   `RecapConfirmed`, `RoundStarted`, `GotItScored`, `PenaltyScored`, and `fanOutScoredEntry`
   (`hub.go:108-237`), which know about play format, recipients, and per-seat scoping
   (`scoping.go`).

## Problem

The two concerns share one type and one file, so socket plumbing and domain fan-out evolve
together: every new game event grows the transport god-object (`Hub` is the second-largest
receiver in the server after `Game`), fan-out logic can't be tested without conjuring
connections, and the eventual `hub` package extraction (ADR
[0013](../adr/0013-backend-package-boundaries.md) phase 3;
[89](89-resume-adr-0013-package-extraction.md)) has no clean cut line. ADR 0013 already names the
target shape: transport keeps pumps/lifecycle, and the event side stays "interface-shaped so the
hub does not reach into private Game fields."

## Acceptance criteria

- [ ] Fan-out/broadcast methods (`GameEnded`, `TurnRecap`, `RecapConfirmed`, `RoundStarted`,
      `GotItScored`, `PenaltyScored`, `fanOutScoredEntry`, and kin) move out of `hub.go` into a
      broadcaster component (own file/type) that composes the transport rather than being it;
      the transport side exposes a small send surface (per-game connections + enqueue).
- [ ] `Hub`'s remaining responsibility is connection lifecycle: register/unregister, pumps, seat
      claim/eviction, supersession, rate limiting hooks — no method on it needs knowledge of
      Stage/Round/Turn semantics.
- [ ] Recipient scoping stays in `scoping.go` and is called by the broadcaster, preserving the
      Secret Entry invariant (Describer-only text; ADR
      [0002](../adr/0002-event-log-state-sync.md), 0012) — verified by existing scoping tests.
- [ ] Drawing stroke relay stays outside the sequenced event log (ADR
      [0005](../adr/0005-drawing-round-canvas-sync.md)); its handlers keep working unchanged.
- [ ] Broadcaster logic gets direct tests that don't require a live websocket (a fake send
      surface is enough); `hub.RoundStarted` / `hub.PenaltyScored` — 0% covered today — are
      covered in the process (see [95](95-unit-test-architecture.md)).
- [ ] No wire or behavior change; `go test ./server/ -race` and the e2e `@smoke` suite pass.

## Blocked by

- None. (Pairs with [87](87-extract-telemetry-from-game.md) as preparation for
  [89](89-resume-adr-0013-package-extraction.md).)

## Notes

- `ws_handlers*.go` dispatch (`ws_handlers.go:11-43`, 31 commands) is already thin and can stay
  put; this slice is about the *outbound* side.
- Watch the lock story: fan-out currently runs under hub-lock conventions
  (`...Locked` helpers at `hub.go:368-403`); the split must not introduce a lock-order inversion
  with the registry lock — document the ordering (see [90](90-explicit-lock-contracts.md)).
