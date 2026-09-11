# Structured logging with stdlib slog

The server needs runtime visibility for debugging questions like "why did my game disappear?"
and "why didn't the turn advance?", without adding dependencies or breaking the single-binary
deploy model (ADR 0001). We adopt the stdlib `log/slog` package as the only way the server logs.

## Decisions

- **Library.** Stdlib `log/slog` only, with no third-party logging or metrics libraries.
- **Output.** Stdout. `LOG_FORMAT=json` selects JSON for production and container deploys;
  the default is human-readable text for local `make dev`.
- **Level.** The `LOG_LEVEL` env var takes `debug`, `info`, `warn`, or `error`, defaulting to
  `info`. Unknown values fall back to `info`.
- **Context fields.** Structured attrs use consistent keys, `game_id`, `player_id`, `command`,
  `error_code`, `stage`, and `reason`, so later slices and log aggregators can filter without
  ad-hoc naming.
- **Privacy.** Logs must never include Entry text, submitted words, or other Describer-only
  snapshot fields (the ADR 0002 invariant for unrevealed text). Context attrs carry identifiers
  and wire codes only.
- **Metrics.** Deferred deliberately. Revisit counters and histograms when deployment needs them.
- **Client errors.** The server accepts and logs client-reported errors via `POST /api/client-error`
  (issues 34 and 35, done). The client (`web/src/observability.ts`) strips keys such as `text`
  and `entry` before send.

## Deployment

Container runs (`docker-compose.yml`) set `LOG_FORMAT=json` so the runtime collects structured
stdout logs. There are no log files and no sidecar agents; stdout is the only sink.

## Consequences

- All server logging goes through `server/internal/logging` (moved there by ADR 0013),
  initialized at startup.
- Tests swap the logger via `logging.SetLogger` to capture output.
- Frontend reporting uses the same privacy rule for Entry text; opaque `message` / `stack`
  strings from the client are logged as reported.
