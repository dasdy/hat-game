# 57 — Panic recovery in readPump

## Context

`readPump` (`server/hub.go:394-414`) reads commands in a bare loop and dispatches each via
`handleCommand` with no `recover()`. The function's `defer` releases the seat and unregisters the
connection, but it does **not** stop a panic from propagating. Verified in source: there is no
`recover()` anywhere in non-test `server/` code.

## Problem

In Go, an unrecovered panic in any goroutine crashes the **entire process**, not just the one
connection. A single unexpected panic in any command handler (or a helper it calls) takes down
the whole server and every live game with it (ADR 0001: server restart drops all online games).
This is a serious availability risk for a public deployment.

## Acceptance criteria

- [x] The `readPump` message loop (or `handleCommand`) is wrapped so a panic is recovered, logged
      with `game_id` and the recovered value, and the connection is cleanly torn down (seat
      released, connection unregistered) instead of crashing the process
- [x] Recovery degrades exactly one socket; other connections and games keep running
- [x] A test induces a handler panic and asserts the process survives and the seat is released

## Blocked by

- None

## Notes

- Pairs with [56](56-ws-read-size-limit.md) (same hardening pass on `hub.go`).
- Keep the existing `defer` cleanup. The recover should run the same teardown path.
