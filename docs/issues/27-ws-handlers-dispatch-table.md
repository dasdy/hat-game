# 27 — `ws_handlers` dispatch table & handler preamble helper

## What to build

`ws_handlers.go` (~579 LOC) is the largest backend file. Its command router is a 22-case
`switch` that carries a `//nolint:cyclop,funlen` suppression, and nearly every handler
repeats the same preamble: permission check (`requireHost` / `requireJoined`) →
`Unmarshal`-or-`BAD_COMMAND` → registry call → `handleDomainError` → broadcast.

Replace the `switch` with a dispatch table (`map[string]handlerFunc`) and factor the
repeated preamble into a small helper so each handler shrinks to its distinctive logic.
This removes the lint suppression and substantially reduces the file.

## Acceptance criteria

- [ ] Command routing uses a dispatch table keyed by command name; the giant `switch` is gone
- [ ] The `//nolint:cyclop,funlen` suppression on the dispatcher is removed and the linter passes
- [ ] The repeated unmarshal/permission/error preamble is extracted into a shared helper used by the handlers
- [ ] Optionally, lobby/team handlers and play handlers are split into separate files
- [ ] All existing WS tests pass unchanged; no protocol behavior change
- [ ] An unknown command still produces the same `BAD_COMMAND`-style rejection as before

## Blocked by

- None — can start immediately

## Notes

- Behavior-preserving; `go test ./... -race` green before/after is the bar.
- Pairs naturally with issue 28 (the `GotIt` handler is one of the cases simplified here).
