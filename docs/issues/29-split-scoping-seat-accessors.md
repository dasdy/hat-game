# 29 — Split `scoping.go` (seat accessors vs scoping logic)

## What to build

`scoping.go` straddles two unrelated concerns that share only the `*wsConn` type:

- **Connection/seat state mutation** — the `wsConn` seat accessors
  (`recipientPlayerID`, `seatedPlayers`, `hasSeatedPlayer`, `joined`, `setActivePlayer`,
  `seatPlayer`, `removeSeatedPlayer`).
- **Domain recipient-scoping** — the per-recipient view logic (`gameScope`,
  `perspectiveFor`, `scopeSnapshot`, `scopeEventPayload`, the `mayExecute*` checks) that
  enforces ADR 0002 / ADR 0007.

Move the seat accessors into their own file (e.g. `seat.go`) next to `hub.go`, leaving
`scoping.go` as the pure scoping/authorization logic. No behavior change — this is a file
re-organization to make the seam explicit.

## Acceptance criteria

- [ ] `wsConn` seat-mutation accessors live in their own file alongside the hub
- [ ] `scoping.go` contains only the recipient-scoping and authorization logic
- [ ] No exported behavior change; all existing tests pass unchanged
- [ ] `go build` and `go test ./... -race` green

## Blocked by

- None — can start immediately

## Notes

- Pure move/rename; the ADR 0002 secret-Entry scoping invariant must remain intact.
