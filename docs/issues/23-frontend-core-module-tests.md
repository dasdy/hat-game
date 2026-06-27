# 23 — Frontend tests for untested core modules

## What to build

Several non-trivial frontend modules that sit on the critical game path have no tests,
even though the `GameConnection` core beneath them is heavily covered. Add focused tests
so reconnect/handoff/setup UX is protected against regressions:

- **`useGame`** — the React hook bridging `GameConnection` to component state. Owns the
  user-visible status transitions (connecting / joined / error / ended / closed) and the
  memoized actions object. Bugs here surface as stuck or wrong UI during reconnect or
  game-end.
- **`SubmissionView`** — the entry-writing screen with per-device handoff target logic
  and the progress panel; core to game setup.
- **`GameApp`** — top-level phase routing (Splash → Nickname → Lobby).
- **`HandoffSplash`** — shared-device handoff UI (pairs with the thinly-covered backend
  reclaim path).
- **`api`** and **`i18n/translateApiError`** — REST client error handling and
  error-code → message translation; the failure paths are currently untested.

## Acceptance criteria

- [x] `useGame` test drives connection callbacks and asserts each status transition and that actions dispatch correctly (mocked `GameConnection`)
- [x] `SubmissionView` test covers entry submission, the progress panel, and per-device handoff target selection
- [x] `GameApp` test asserts phase routing across Splash/Nickname/Lobby
- [x] `HandoffSplash` test covers the handoff prompt/confirm path
- [x] `api` test covers success and `ApiError` failure paths for create/resolve
- [x] `translateApiError` test maps known error codes to keys and falls back gracefully on unknown codes
- [x] New coverage is reflected in the `test:coverage` report

## Blocked by

- 21 — Frontend coverage tooling

## Notes

- Use the existing Testing Library patterns in `LobbyView.test.tsx` / `PlayView.test.tsx`.
- The new modules land at 100% coverage. vitest's `text` reporter hides fully-covered
  files by default, so the coverage config sets `skipFull: false` to keep them visible in
  the `test:coverage` summary.
