# 34 — Server error-path & command rejection logging

## What to build

Many failure paths are invisible today — e.g. WS upgrade errors in `server/hub.go`
`handleWS` return silently; `sendError` in `server/ws_handlers.go` pushes wire codes to
clients but never logs them. Builds on the `slog` foundation from issue 32.

Centralize rejection logging:

- Extend `sendError` (or a thin wrapper) to `Warn`-log: `game_id`, `player_id`, `command`,
  `error_code`
- Log WS upgrade failures at `Warn` with `game_id` and error
- Log HTTP 4xx/5xx on game bootstrap routes (`POST /api/games`, `GET /api/games` resolve)
  at `Warn`/`Error`
- Log unexpected domain panics / `commandError` escapes at `Error`
- Add `POST /api/client-error` — accepts `{ message, stack?, url?, gameId? }`, logs at
  `Error`, returns 204; rate-limit or cap body size to avoid abuse

## Acceptance criteria

- [ ] Every `sendError` call produces a server log with the wire error code
- [ ] WS upgrade failure and unknown-game connect attempts are logged
- [ ] Client error ingest endpoint exists, validates input size, logs structured attrs, never stores PII beyond what the client sends
- [ ] Table-driven test: representative deny-paths (`NOT_HOST`, `WRONG_STAGE`, `BAD_COMMAND`) assert log lines appear
- [ ] No Entry text in any error log path

## Blocked by

- 32 — Observability foundation (ADR + structured logging)

## Notes

- Unblocks issue 35 (client error reporting depends on the ingest endpoint).
- Can proceed in parallel with issue 33 once 32 is merged.
