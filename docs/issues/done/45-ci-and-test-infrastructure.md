# 45 — CI & test infrastructure improvements

## Context

The repo runs Go and frontend tests in CI, but gaps surfaced in architecture review.
Issue [21](done/21-frontend-coverage-tooling.md) made frontend coverage measurable without
gates. Issue [23](done/23-frontend-core-module-tests.md) added core module tests. Backend
`go test ./...` fails on a clean checkout without a prior `build-web` embed step. README
documents a Node version that may not match the CI image.

## Problem

- No `-race` in CI ([44](44-registry-lock-safety-and-race-ci.md) adds the detector; this
  slice wires broader CI hygiene).
- No coverage thresholds — frontend and backend coverage can regress silently.
- `go test` without embedded `web/dist` breaks contributor and CI workflows.
- README Node version vs CI Node version mismatch causes local/CI drift.
- Test duplication: `GameView` fixtures and `mockActions` copied across `LobbyView.test.tsx`,
  `PlayView.test.tsx`, and others.
- Untested UI: `TimerDial`, `ErrorBoundary`, `LanguageSwitcher`.
- `main()` graceful shutdown path is untested.
- Vitest excludes `toybox/` from coverage (issue 30); policy should be explicit once
  prototypes are removed or relocated.
- `useCountdown` uses a 250 ms interval pattern worth documenting or tightening if it causes
  test flakiness.

## Proposed approach

1. CI: ensure `build-web` (or embed stub) runs before `go test`; add optional coverage
   upload or threshold gates with sensible baselines.
2. Align README and CI Node version; pin in `.nvmrc` or `package.json` `engines` if missing.
3. Extract shared test fixtures (`renderGameView`, `mockActions`, default snapshot builders).
4. Add focused tests for `TimerDial`, `ErrorBoundary`, `LanguageSwitcher`.
5. Add `main` shutdown test (httptest + signal or extracted `run()`).
6. Document vitest `exclude` policy for `toybox/` / `demos/` relative to issue 30.

## Acceptance criteria

- [x] CI runs full Go test suite including embed step; clean checkout instructions match CI
- [x] README Node version matches CI; single source of truth for Node pin
- [x] Shared game-view test fixtures eliminate duplicated `mockActions` / snapshot boilerplate
- [x] Tests added for `TimerDial`, `ErrorBoundary`, `LanguageSwitcher`
- [x] Server shutdown / graceful stop covered by at least one automated test
- [x] Coverage reporting documented; optional non-blocking or baseline-threshold gate recorded in PR/CI config
- [x] Vitest exclude list for non-production dirs is intentional and documented

## Blocked by

- None — can start immediately

## Notes

- `-race` enforcement detail lives in [44](44-registry-lock-safety-and-race-ci.md); avoid duplicating job config.
- Drawing tests are a separate slice: [49](49-drawing-surface-tests.md).
- **Coverage baseline (2026-06-28):** Frontend — Statements 73.57%, Branches 67.45%, Functions 71.66%, Lines 73.45% (284 tests; `demos/`, `toybox/`, `screenshots/` excluded). Backend — 84.0% statements. Vitest thresholds: 70/65/69/70.
- CI runs `make test-coverage` once after `make check` (no duplicate `make test` pass).
