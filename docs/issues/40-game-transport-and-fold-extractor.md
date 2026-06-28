# 40 — `GameTransport` interface & pure `foldGameEvent`

## Context

Issue [14](14-local-lobby-and-submission.md) specifies a `LocalEngineTransport` alongside
today's WebSocket path (ADR 0006). `useGame` currently hard-wires `GameConnection`; event
folding lives inside `connection.ts` (~1,200 LOC) mixed with transport, persistence, and
canvas sync. Online and local modes need the same reducer input but different transports.

## Problem

Without a narrow transport interface, local-mode work will fork `useGame` or duplicate fold
logic. `foldGameEvent` is not extractable or unit-testable in isolation — every new event
type requires editing the god module. `bindGameActions` uses `Reflect.apply` over action
names, so renames between `GameConnection` methods and hook consumers fail silently at
runtime.

## Proposed approach

1. Introduce `GameTransport` with `subscribe`, `send`, and snapshot access (match the
   surface issue 14 already names).
2. Extract a pure `foldGameEvent(state, event) → state` (and companion command helpers if
   useful) into its own module with exhaustive tests per event type.
3. Refactor `useGame` to depend on `GameTransport`, not `GameConnection` directly; wire
   `WsTransport` as the default online implementation.
4. Replace `Reflect.apply` action binding with an explicit, typed actions object derived from
   the transport.

Leave `LocalEngineTransport` implementation to issue 14; this slice delivers the interface
and fold extractor so 14 can plug in without further `useGame` surgery.

## Acceptance criteria

- [ ] `GameTransport` interface defined; `GameConnection` (or thin `WsTransport` wrapper) implements it
- [ ] `foldGameEvent` is a pure function in a dedicated module with no DOM, WebSocket, or `localStorage` imports
- [ ] `useGame` accepts a `GameTransport` factory or instance; existing online tests pass via mocked transport
- [ ] `bindGameActions` / action mirror no longer uses `Reflect.apply`; action names are compile-time checked
- [ ] Fold tests cover every event type in `protocol.ts` (or a documented subset with CI guard for drift)
- [ ] No behavior change for online play in manual smoke test

## Blocked by

- None — unblocks issue 14

## Notes

- Coordinate with [41](41-split-connection-ts.md): fold extraction can land here first; connection file split can follow.
- Penalty/recap fold branches (issues 37–38) should extend the extractor after this slice lands.
