# 46 — E2E full gameplay path

> **Superseded by [54 — Comprehensive E2E suite](54-comprehensive-e2e-suite.md).** Close when
> Phase 1 smoke (E2E-I01) lands in issue 54.

## Context

Playwright smoke coverage today exercises lobby create/join only. The critical path —
Configuration → Submission → **Play** (at least one **Turn**) → **Finished** — has no
automated end-to-end test. Unit and WS integration tests cover slices but not the full
player journey in a real browser.

## Problem

Regressions in stage transitions, host start, submission seal, turn start, scoring, or
finish screen can ship without detection. Refactors to `LobbyView`, `PlayView`, and
`connection.ts` (issues [48](48-lobbyview-playview-decomposition.md),
[41](41-split-connection-ts.md)) lack a safety net at the UI boundary.

## Proposed approach

Add a Playwright spec that drives a minimal happy path with two browser contexts (host +
joiner), or a scripted WS helper plus one UI context if faster. Use test-friendly timers or
host commands where the server clock would otherwise make the test slow. Assert stage
progression, visible scoreboard or stage labels, and reach **Finished** or at least one
completed **Turn** with **Got it**.

Keep the test deterministic and under CI time budget; stub or shorten intermission if needed
via test-only settings only if already supported — prefer real server flow otherwise.

## Acceptance criteria

- [ ] Playwright test creates a game, joins a second player, locks roster, submits entries, starts **Play**
- [ ] Test completes at least one **Turn** (start → **Got it** or timeout) with expected score UI update
- [ ] Test reaches **Finished** or documents a justified stopping point with follow-up issue
- [ ] Test runs in CI on every PR without flakiness (retry policy documented if unavoidable)
- [ ] Failure artifacts (trace/screenshot) enabled in CI on failure

## Blocked by

- None for a minimal two-player Teams path — FFA variant optional follow-up

## Notes

- Builds on existing Playwright setup from lobby smoke test.
- Drawing round E2E can be a follow-up once issue 17 Drawing criterion is closed.
