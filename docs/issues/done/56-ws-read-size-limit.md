# 56 — WebSocket read-size limit

## Context

Inbound WS frames are read in `readPump` (`server/hub.go:407-413`) and the upgrader is built in
`server/security.go:53` with only a `CheckOrigin`. Neither sets a read limit, so
gorilla/websocket uses its unbounded default. A single client can stream an arbitrarily large
JSON message and force unbounded heap allocation on the read goroutine. This was found during a
full codebase review and verified in source (no `SetReadLimit` anywhere in `server/`).

## Problem

A malicious or buggy client can exhaust server memory with one oversized frame — a cheap DoS
against the in-memory, no-DB server (ADR 0001). The per-Game stroke token bucket
(`server/strokes.go`) caps point *rate*, not single-frame size, so it does not mitigate this.

## Acceptance criteria

- [x] `conn.ws.SetReadLimit(maxMessageSize)` is set immediately after a successful upgrade
- [x] `maxMessageSize` is a named constant, comfortably above the largest legitimate payload
      (`reviseTurnOutcome` with a full turn log) — start at 1 MiB and document the reasoning
- [x] A server test sends an over-limit frame and asserts the connection is closed without a panic
      or unbounded allocation
- [x] Oversized-frame close does not leak the seat (seat is released as on any disconnect)

## Blocked by

- None

## Notes

- Pairs naturally with [57](57-readpump-panic-recovery.md) (same file, same hardening pass).
- Consider also validating individual large command payloads (e.g. `reviseTurnOutcome`) but the
  read limit is the primary backstop.
