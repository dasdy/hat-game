# 22 — WS host-command coverage (settings + authorization deny-paths)

## What to build

Close the highest-risk backend test gaps at the WebSocket command boundary. Two related
holes, both on the integrity-critical host-authority surface (ADR 0007):

1. **`updateSettings` has zero WS-level coverage.** The domain `UpdateSettings` is well
   covered, but the handler path — command decode, host-permission gate, domain-error
   mapping, and broadcast — is never exercised by a protocol test.
2. **Host-command rejection paths are under-tested (55–67%).** Success paths for the
   team-mutation commands (`removeTeam`, `renameTeam`, `addTeam`, `pickTeam`,
   `assignTeam`, `setPlayFormat`, `lockRoster`) and the authorization checks
   (`mayExecuteHostCommand`, `mayExecuteAsPlayer`, `requireHost`) are tested, but the
   **deny** branches largely are not. A regression here lets a non-host execute a host
   action or a player act out of turn.

## Acceptance criteria

### updateSettings

- [ ] WS test sends `updateSettings` as Host and asserts the resulting settings delta/broadcast
- [ ] WS test asserts `updateSettings` from a non-host is rejected with the correct error code
- [ ] WS test asserts `updateSettings` outside Configuration is rejected with the correct error code

### Authorization deny-paths

- [ ] Table-driven negative tests: for each host-only command, a non-host actor receives the correct error code and no state mutation occurs
- [ ] Player-scoped commands reject actors who are not the active describer / not seated, with the correct error code
- [ ] `mayExecuteHostCommand` / `mayExecuteAsPlayer` rejection branches are exercised
- [ ] Coverage of `ws_handlers.go` host handlers and `scoping.go` authorization helpers rises measurably above today's 55–67%

## Blocked by

- None — can start immediately

## Notes

- Pure test additions; no production behavior change expected.
- Mirror the existing patterns in `ws_play_format_test.go` and `ws_shared_device_test.go`.
- Verify with `cd server && go test ./... -cover` (baseline 82.6%).
