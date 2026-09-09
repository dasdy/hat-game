# Structured logging with stdlib slog

The server needs runtime visibility for debugging questions like "why did my game disappear?"
and "why didn't the turn advance?", without adding dependencies or breaking the single-binary
deploy model (ADR 0001). We adopt Go 1.24's stdlib `log/slog` as the only way the server logs.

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
  snapshot fields (the ADR 0002 invariant). Context attrs carry identifiers and wire codes only.
- **Metrics.** Deferred deliberately. Revisit counters and histograms when deployment needs them.
- **Client errors.** The server will accept and log client-reported errors in a later slice
  (issues 34 and 35). This ADR establishes the logger they write to.

## Deployment

Container runs (`docker-compose.yml`) set `LOG_FORMAT=json` so the runtime collects structured
stdout logs. There are no log files and no sidecar agents; stdout is the only sink.

## Consequences

- All server logging goes through one package-level `*slog.Logger` initialized at startup.
- Tests swap the logger via a test helper, `setLogger`, to capture output in later slices.
- Frontend logging is out of scope here (issue 35). The server foundation unblocks issues 33-35.
