# 35 — Client connection observability & error reporting

## What to build

Production-friendly client-side observability that complements server logs without
exposing secrets. The frontend today has zero `console.*` usage.

New module `web/src/observability.ts`:

- **`reportError(err, context?)`** — fire-and-forget `POST /api/client-error` (from issue
  34); swallow network failures; never include Entry text or guess content in context
- **`logConnection(event, detail?)`** — structured debug logging gated by
  `import.meta.env.DEV` for WS open/close, gap detection, snapshot resync, reconnect
  backoff (feeds local debugging)
- Wire into `web/src/game/connection.ts`: connect, close, gap/resnapshot, reconnect
  give-up, terminal `gameEnded`
- React error boundary (e.g. `web/src/ErrorBoundary.tsx`) wrapping the app shell — user
  sees a friendly i18n message; calls `reportError` in `componentDidCatch`
- Global handlers: `window.onerror`, `unhandledrejection` → `reportError`

Production behavior:

- Dev: console + optional verbose connection logs
- Prod: silent console (no spam); errors reported to server endpoint only
- Offline / local play (ADR 0006): reporting is no-op when no server connection

## Acceptance criteria

- [ ] `reportError` POSTs to server ingest endpoint; includes `gameId` when known, never Entry text
- [ ] Connection lifecycle events logged in dev; suppressed in production builds
- [ ] Error boundary renders translated fallback UI and reports the error
- [ ] Vitest tests for `reportError` (mock fetch) and dev-gated connection logging
- [ ] E2E unaffected; no new user-visible noise during normal play

## Blocked by

- 34 — Server error-path & command rejection logging (needs the ingest endpoint)

## Notes

- Depends on issue 32 indirectly (server uses `slog` for ingested client errors) but can
  start once 34's endpoint exists.
