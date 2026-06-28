# 54 — Comprehensive E2E suite

## Context

Playwright coverage today is a thin smoke layer ([`web/e2e/smoke.spec.ts`](../web/e2e/smoke.spec.ts),
[`web/e2e/local-offline.spec.ts`](../web/e2e/local-offline.spec.ts)): lobby create/join, create API,
PWA offline splash, and prod route guards. Go WS integration tests and Vitest cover command authz,
reconnect tokens, shared-device scoping, and component rendering — but not the full player journey
in a real browser across device topologies, Play format, Round 2 mode, permissions, and reconnect.

Issue [46](46-e2e-full-gameplay-path.md) scoped a minimal Teams happy path; this slice supersedes it
with a tiered matrix and explicit test-case IDs.

## Problem

Regressions in stage transitions, Handoff, FFA scoring, drawing canvas sync, team reassignment,
user removal, reconnect UX, and permission guards can ship without browser-level detection.
Refactors to `LobbyView`, `PlayView`, `connection.ts`, and `LocalGameRouter` lack a safety net at
the UI boundary.

## CI strategy

**Tiered** (per plan decision):

| Tier | Tag | When | Budget |
|------|-----|------|--------|
| PR smoke | `@smoke` | Every PR | ~3 min |
| Full matrix | `@full` | Nightly + push to `main` | longer; host-transfer and full-game paths |

Failure artifacts: `trace: retain-on-failure`, `screenshot: only-on-failure` in CI.

## Test infrastructure

Shared helpers under `web/e2e/helpers/`:

- `gameFactory.ts` — `POST /api/games` with short timers (`turnDurationSec: 5`, `intermissionDurationSec: 2`)
- `lobby.ts` — enter/join, team assignment, lock roster, play format, Round 2 mode
- `play.ts` — submission, start play, Handoff, turn actions, score assertions
- `contexts.ts` — multi-device and shared-device browser contexts
- `reconnect.ts` — reload and disconnect helpers
- `assertions.ts` — stage labels, error alerts, connection state

Playwright layout:

```
web/e2e/
  helpers/
  smoke/          # @smoke — PR tier
  full/           # @full — nightly / main
```

Scripts: `npm run test:e2e:smoke`, `npm run test:e2e:full`.

**Slow paths:** Host transfer after grace (~30s) and full-game-to-Finished are `@full` only. Grace
timing stays in Go WS tests; E2E covers fast reconnect retains Host (G03).

## Relationship to other slices

| Layer | Keeps | E2E adds |
|-------|-------|----------|
| Go WS tests | Command authz, reconnect wire, FFA scoring | Browser UI, Handoff, i18n errors |
| Vitest | Component/unit | Multi-context sync, service worker |
| [49](49-drawing-surface-tests.md) | Stroke compression, canvas unit tests | Round 2 drawing smoke in browser |
| [52](52-connection-reconnect-ux.md) | — | Offline/disconnected action UX (H14) when shipped |

**Out of scope:** Turn recap editing ([38](38-turn-recap-scoreboard-ux.md) — not shipped), exhaustive
error-code enumeration, stroke compression math.

## Explicit test case catalog

Stable IDs for traceability. Tag shown where not all tiers run the case.

### A. Entry & transport mode

| ID | Tag | Mode | Case |
|----|-----|------|------|
| E2E-A01 | smoke | Online | Splash → Create game → nickname → Configuration lobby |
| E2E-A02 | smoke | Online | Join by code from second device |
| E2E-A03 | smoke | Local | Splash → Play on this device → local Configuration (no join code) |
| E2E-A04 | full | Local | Resume persisted local game after reload |
| E2E-A05 | full | Local | Start new confirms abandon of resumable game |
| E2E-A06 | smoke | PWA | Offline reload shows splash |
| E2E-A07 | smoke | Online | Create API accepts custom timers |

### B. Device topology

| ID | Tag | Topology | Case |
|----|-----|----------|------|
| E2E-B01 | smoke | Multi-device | Host + 1 guest: roster counts and nicknames sync |
| E2E-B02 | full | Multi-device | 4 players on 4 contexts: team assignment visible everywhere |
| E2E-B03 | full | Shared device | Host adds second seat; “On this device” panel shows both |
| E2E-B04 | full | Shared device | Remote guest joins while host holds 2 local seats |
| E2E-B05 | full | Local | 3+ seats from one screen; flat roster in FFA |
| E2E-B06 | full | Mixed | Shared device host + remote guests through Submission Handoff |

### C. Team lobby (Teams format)

| ID | Tag | Actor | Case |
|----|-----|-------|------|
| E2E-C01 | full | Host | Add team → new column on all clients |
| E2E-C02 | full | Host | Remove empty team |
| E2E-C03 | full | Host | Rename team propagates |
| E2E-C04 | full | Host | assignTeam: move player; all perspectives see update |
| E2E-C05 | full | Player | pickTeam: guest picks team; host sees chip move |
| E2E-C06 | full | Host | Start blocked while player unassigned; reason visible |
| E2E-C07 | full | Host | Start blocked while team has <2 players |
| E2E-C08 | full | Host | Start enabled when all teams ≥2 and everyone assigned |

### D. Play format (Teams ↔ FFA)

| ID | Tag | Case |
|----|-----|------|
| E2E-D01 | full | Teams→FFA with assignments → confirmation → team UI hidden |
| E2E-D02 | full | Assignments cleared; players remain seated |
| E2E-D03 | full | FFA→Teams → no confirmation; team columns return |
| E2E-D04 | full | FFA: start blocked at 1 player; unblocks at 2 |
| E2E-D05 | full | Non-host cannot change play format (read-only UI) |
| E2E-D06 | full | Play format frozen after lock |
| E2E-D07 | full | FFA online: 3 players, one Turn, +2/+1 scores |
| E2E-D08 | blocked | FFA local Handoff path — blocked until [18](18-free-for-all-local-play.md) |

### E. Round 2 mode (Charades vs Drawing)

| ID | Tag | Case |
|----|-----|------|
| E2E-E01 | full | Host toggles Charades ↔ Drawing pre-lock; all clients see setting |
| E2E-E02 | full | Round 2 mode frozen after lock |
| E2E-E03 | full | Round 2 charades → no canvas |
| E2E-E04 | full | Round 2 drawing → Describer sees canvas + palette |
| E2E-E05 | full | Drawing: guesser sees strokes after Describer draws |
| E2E-E06 | full | Drawing: reconnecting guesser rebuilds canvas |

### F. User removal (shared device)

| ID | Tag | Case |
|----|-----|------|
| E2E-F01 | full | Remove non-host local seat → roster updates everywhere |
| E2E-F02 | full | Cannot remove Host (no remove control) |
| E2E-F03 | full | Remote player has no remove control on shared-device panel |
| E2E-F04 | full | Remove active local seat → next seat becomes active |
| E2E-F05 | full | Add player rejected after lock (`ROSTER_LOCKED`) |

### G. Reconnect & multi-tab

| ID | Tag | Case |
|----|-----|------|
| E2E-G01 | smoke | Guest reload mid-lobby → seat restored |
| E2E-G02 | smoke | Guest reload mid-Play → turn HUD restored |
| E2E-G03 | full | Host fast reload → retains Host |
| E2E-G04 | full | Host disconnect past grace → another player becomes Host |
| E2E-G05 | full | Multi-tab: older tab superseded; newer tab holds seat |
| E2E-G06 | full | Mid-turn reconnect: running turn score visible |
| E2E-G07 | full | Drawing mid-turn reconnect (extends E2E-E06) |

### H. Permissions & inappropriate actions

Test UI guard (hidden/disabled) and server rejection where the UI exposes the action.

| ID | Tag | Stage | Violation | Expected |
|----|-----|-------|-----------|----------|
| E2E-H01 | smoke | Configuration | Guest has no Lock roster control | “Waiting for the host…” |
| E2E-H02 | full | Configuration | Guest cannot change turn duration | stepper absent/disabled |
| E2E-H03 | full | Configuration | Guest cannot add/remove team | controls absent |
| E2E-H04 | full | Configuration | Guest cannot assign other players | chips not pickable |
| E2E-H05 | full | Configuration | Guest sees read-only play format | no format buttons |
| E2E-H06 | full | Configuration | Non-host assigns other player | chips not pickable |
| E2E-H07 | full | Submission | Non-active seat blocked until Handoff | Handoff splash |
| E2E-H08 | smoke | Play | Non-describer has no Got it | button absent |
| E2E-H09 | full | Play | Watcher team has no Got it (Teams) | button absent |
| E2E-H10 | full | Play | Got it before turn start | button absent |
| E2E-H11 | full | Play | Join after lock | `WRONG_STAGE` on splash |
| E2E-H12 | full | Shared device | Non-active seat cannot start turn until Handoff | Handoff gate |
| E2E-H13 | full | Shared device | Non-host active seat can lock roster (ADR 0007) | stage advances |
| E2E-H14 | full | Play | Command while offline | disabled or error ([52](52-connection-reconnect-ux.md)) |

### I. Gameplay happy paths

| ID | Tag | Format | Case |
|----|-----|--------|------|
| E2E-I01 | smoke | Teams, multi-device | Lock → submit → Play → one Turn → Got it → score +1 |
| E2E-I02 | full | Teams | Turn timeout; next team's turn |
| E2E-I03 | full | Teams | Reach Finished; scoreboard visible |
| E2E-I04 | full | FFA, 3 players | Round 1 turn with Guesser credit |
| E2E-I05 | full | Local, Teams | Handoff through Submission + one Turn |
| E2E-I06 | full | Local | Reload mid-game resumes from localStorage |

### J. Regression guards

| ID | Tag | Case |
|----|-----|------|
| E2E-J01 | smoke | Dev routes not served in prod build |
| E2E-J02 | smoke | Health endpoint up before tests (`webServer`) |

## Acceptance criteria

### Phase 1 — Infrastructure + smoke (PR tier)

- [ ] Shared E2E helpers; short-timer game factory
- [ ] `@smoke`: E2E-I01 Teams happy path
- [ ] `@smoke`: E2E-A01–A03, A06–A07, B01, J01–J02
- [ ] `@smoke`: E2E-G01 reconnect in lobby
- [ ] `@smoke`: E2E-H01, H08
- [ ] CI runs `@smoke` on every PR; failure artifacts enabled

### Phase 2 — Lobby & format matrix (`@full`)

- [ ] Team CRUD + assignment perspectives (C*, B02)
- [ ] FFA toggle + guards (D01–D07)
- [ ] Round 2 mode toggle + freeze (E01–E02)
- [ ] User removal (F*)

### Phase 3 — Shared device & local depth (`@full`)

- [ ] Shared-device topology (B03–B06, H12–H13)
- [ ] Local Handoff gameplay (I05–I06, A04–A05)
- [ ] FFA local (D08) when issue 18 closes

### Phase 4 — Reconnect & drawing (`@full`)

- [ ] Reconnect matrix (G02–G07)
- [ ] Round 2 drawing path (E03–E06)
- [ ] Gameplay depth (I02–I04, I03)
- [ ] Nightly / main `@full` workflow job

## Blocked by

- E2E-D08 blocked on [18](18-free-for-all-local-play.md)
- E2E-H14 best alongside [52](52-connection-reconnect-ux.md)

## Notes

- Supersedes [46](46-e2e-full-gameplay-path.md).
- Builds on [45](45-ci-and-test-infrastructure.md) CI hygiene.
- Drawing unit depth stays in [49](49-drawing-surface-tests.md).
