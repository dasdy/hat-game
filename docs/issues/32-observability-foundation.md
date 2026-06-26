# 32 — Observability foundation (ADR + structured logging)

## What to build

The server today has almost no runtime visibility: four stdlib `log.Printf` calls in
`main.go` and `hub.go`, and zero frontend logging. This slice establishes the logging
foundation every later observability slice builds on.

Record the observability decisions in a new ADR (`docs/adr/0009-observability.md`) and
replace the stdlib `log` package with Go 1.24's `log/slog` as the single logging surface
for the server.

Key ADR decisions to pin down:

- **Library:** stdlib `slog` only (no new deps; aligns with single-binary ADR 0001)
- **Output:** stdout, JSON in production (`LOG_FORMAT=json`), text in dev (default)
- **Level:** `LOG_LEVEL` env (`debug` / `info` / `warn` / `error`; default `info`)
- **Context fields:** standard attrs — `game_id`, `player_id`, `command`, `error_code`,
  `stage`, `reason` — never Entry text or submission content (ADR 0002 invariant)
- **Metrics:** explicitly deferred; revisit when deployment needs counters
- **Client errors:** server will accept and log them (feeds issue 34/35)

Implementation sketch:

- New `server/log.go` — `initLogger()`, package-level `logger *slog.Logger`, helper
  `withGame(gameID string) *slog.Logger`
- Wire in `server/main.go`: replace existing `log.*` calls; use package logger in
  `Hub`/`Reaper`/`TurnClock`
- Test helper: `slog.New(slog.NewTextHandler(&buf, …))` swap for assertions in later
  issues

## Acceptance criteria

- [ ] ADR 0009 documents format, levels, context fields, and the no-Entry-text invariant
- [ ] All existing `log.*` calls migrated to `slog`
- [ ] `LOG_LEVEL` and `LOG_FORMAT` env vars control behavior; defaults suit local `make dev`
- [ ] `go test ./...` and `make check` pass unchanged

## Blocked by

- None — can start immediately

## Notes

- Unblocks issues 33–35.
- Deployment story for v1: stdout JSON logs consumed by container runtime (see
  `docker-compose.yml`).
