# Structured logging with stdlib slog

The server needs runtime visibility for debugging ("why did my game disappear?", "why didn't
the turn advance?") without adding dependencies or breaking the single-binary deploy model
(ADR 0001). We adopt Go 1.24's stdlib `log/slog` as the sole logging surface for the server.

## Decisions

- **Library:** stdlib `log/slog` only — no third-party logging or metrics libraries.
- **Output:** stdout. `LOG_FORMAT=json` selects JSON (production / container deploy);
  default is human-readable text for local `make dev`.
- **Level:** `LOG_LEVEL` env var — `debug`, `info`, `warn`, or `error`; default `info`.
  Unknown values fall back to `info`.
- **Context fields:** structured attrs use consistent keys — `game_id`, `player_id`,
  `command`, `error_code`, `stage`, `reason` — so later slices and log aggregators can
  filter without ad-hoc naming.
- **Privacy:** logs must **never** include Entry text, submitted words, or other
  Describer-only snapshot fields (ADR 0002 invariant). Context attrs carry identifiers and
  wire codes only.
- **Metrics:** explicitly deferred. Revisit counters/histograms when deployment needs them.
- **Client errors:** the server will accept and log client-reported errors in a later slice
  (issues 34/35); this ADR establishes the logger they write to.

## Deployment

Container runs (`docker-compose.yml`) set `LOG_FORMAT=json` so the runtime collects
structured stdout logs. No log files, no sidecar agents — stdout is the only sink.

## Consequences

- All server logging goes through one package-level `*slog.Logger` initialized at startup.
- Tests swap the logger via a test helper (`setLogger`) to capture output in later slices.
- Frontend logging is out of scope here (issue 35); the server foundation unblocks issues
  33–35.
