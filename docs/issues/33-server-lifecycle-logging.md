# 33 — Server lifecycle & domain event logging

## What to build

Structured `Info`-level logs at the domain boundaries operators care about when debugging
"why did my game disappear?" or "why didn't the turn advance?". Builds on the `slog`
foundation from issue 32.

| Event | Location | Fields (examples) |
|-------|----------|-------------------|
| Game created | `server/server.go` `handleCreateGame` | `game_id`, `join_code` |
| WS connected / disconnected | `server/hub.go` `handleWS`, `releaseSeat` | `game_id`, `player_id` (after join) |
| Player joined / rejoined | `server/ws_handlers.go` `handleJoin` | `game_id`, `player_id`, `rejoin` bool |
| Stage changed | registry methods in `server/config.go`, `server/submission.go`, `server/play.go` | `game_id`, `from`, `to` |
| Host transfer finalized | `server/reaper.go` grace sweep | `game_id`, `old_host_id`, `new_host_id` |
| Game reaped | `server/reaper.go` `sweep` | `game_id`, `reason` (`preplay_expired` / `no_progress`), `stage`, `age` |
| Turn expired (clock) | `server/turnclock.go` | `game_id`, `round`, `team_id` |
| Round auto-started (intermission) | `server/turnclock.go` | `game_id`, `round` |
| Process lifecycle | issue 32 | startup/shutdown |

**Not in scope:** per-command debug tracing, HTTP access logs for static assets, stroke
relay volume.

## Acceptance criteria

- [x] Each event above emits one structured log line at `Info` with the listed attrs
- [x] No log path includes Entry text, submitted words, or Describer-only snapshot fields
- [x] Reaper `reason` distinguishes pre-play vs in-play expiry
- [x] Tests in `reaper_test.go` / `turnclock_test.go` capture log output for at least reaper and turn-clock events

## Blocked by

- 32 — Observability foundation (ADR + structured logging)

## Notes

- Can proceed in parallel with issue 34 once 32 is merged.
