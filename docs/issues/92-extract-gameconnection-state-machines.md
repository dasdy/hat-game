# 92 — Extract GameConnection's implicit state machines

## Context

`web/src/game/connection.ts` (678 lines) hosts the `GameConnection` class, the online transport
orchestrator between `useGame` and `GameWebSocket`.
[41](done/41-split-connection-ts.md) already peeled off command builders
(`connectionCommands.ts`), the raw socket and reconnect backoff (`gameWebSocket.ts`), and canvas
sync (`canvasSync.ts`). Since then, feature work has grown several stateful protocols back into
the class.

## Problem

`GameConnection` now interleaves at least four hand-rolled state machines with its orchestration:

- **Pending activation** with a 5s timeout backstop (`setPendingActivation` /
  `revertPendingActivation`, ~L540-569) for shared-device handoff (ADR
  [0007](../adr/0007-shared-device-host-client-scoping.md)).
- **Optimistic-submit FIFO queue** with per-item timeouts and reconciliation (`pendingSubmits`,
  `reconcileOwnSubmit`, `clearPendingSubmits`, ~L571-603;
  [81](done/81-submission-entries-lost-on-reconnect.md)).
- **Delta gap detection and resnapshot dedup** (`applyDelta` L616-671, `requestResnapshot` guarded
  by `snapshotRequested`).
- **Clock-offset derivation** recomputed on every frame (~L403-406).

All four share the class's mutable fields and are reachable only through `handleMessage`
(L398-482, an ~85-line event-type switch), so each can only be tested by scripting a fake socket
through full message sequences. `connection.test.ts` is 1,576 lines largely for this reason.
Timeout and cleanup handling (dispose paths, reconnect resets) is spread across the class rather than
owned by the machine it belongs to.

## Acceptance criteria

- [ ] Each machine becomes a small, directly-instantiable unit (plain class or closure module)
      with its own file and unit tests: activation, optimistic submits, resnapshot and gap tracking,
      clock offset. Each owns its timers and exposes an explicit `dispose` or `reset`.
- [ ] `GameConnection` keeps orchestration only: routes events to the machines, forwards their
      outputs to the fold and view layer, and wires persistence. Its remaining event switch is
      dispatch, not logic.
- [ ] Reconnect interactions are explicit: what each machine does on socket drop, on welcome, and
      on snapshot is a method on that machine (today's scattered resets), covered by unit tests
      without a fake socket.
- [ ] `connection.test.ts` shrinks correspondingly: protocol-sequence tests stay integration-style
      via `FakeWebSocket`, but timeout and edge cases move to the per-machine unit tests.
- [ ] No behavior or wire change. E2e reconnect specs (`web/e2e/reconnect*`) pass unchanged.

## Blocked by

- None. Independent of [91](91-split-foldgameevent.md). Both touch the online client but on
  opposite sides of the fold boundary.

## Notes

- `GameTransport.ts` is the intended narrow seam (ADR
  [0006](../adr/0006-local-game-client-engine.md)). The extraction must not widen it.
  `LocalEngineTransport` needs none of these machines and should be unaffected.
- Keep `gameWebSocket.ts` ownership of backoff and give-up as is. This slice is about the layer
  above it.
