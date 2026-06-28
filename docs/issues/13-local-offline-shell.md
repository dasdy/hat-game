# 13 — Local play offline shell

## What to build

The infrastructure for **Local games** (see `CONTEXT.md`): an explicit **"Play on this
device"** entry on the splash screen (separate from create/join online), a service worker
that caches the static app shell and hashed assets so repeat visits work offline, and
client-side persistence for one in-progress **Local game** at a time.

No web app manifest or install prompt in v1 — cache only (see grilling decision). No
special UX for first visit while offline; the browser's default offline behavior applies.
The service worker caches static assets only; **Local game** state is never stored in the
cache.

On splash load, detect a persisted in-progress **Local game** and offer **Resume** vs
**Start new** (starting new abandons the stored game, with confirmation). Apply client-side
idle timeouts matching the server reapers: 15 minutes to reach **Play**, 5 minutes of
no-progress during **Play** — then auto-discard the stored game. **Finished** games are not
persisted (issue 15 clears storage on scoreboard dismiss).

This slice does not implement domain rules beyond a stub engine sufficient to prove resume,
abandon, and idle discard. Full **Configuration** → **Submission** lands in issue 14.

## Proposed approach

### Module layout

| Path | Role |
|------|------|
| `web/src/local/localGameStorage.ts` | `hat.localGame` persistence (separate from `hat.rejoin.*`) |
| `web/src/local/localReaper.ts` | Pure idle-discard predicates; TTL mirrors `server/reaper.go` |
| `web/src/local/useLocalReaper.ts` | Interval tick while a local game is active |
| `web/src/local/stubEngine.ts` | Minimal in-process state until issue 14 replaces it |
| `web/src/local/LocalGameShell.tsx` | Placeholder UI; persists on every transition |
| `web/vite.config.ts` | `vite-plugin-pwa` — precache static assets only, no manifest |
| `web/src/game/SplashView.tsx` | Play on device + Resume / Start new |
| `web/src/game/GameApp.tsx` | Parallel `local` phase (not `GameRouter` / `useGame`) |

### Storage schema

```ts
interface PersistedLocalGame {
  version: 1
  id: string
  stage: 'configuration' | 'submission' | 'play'
  createdAt: number      // unix ms
  lastProgressAt: number // unix ms
  players: { id: string; nickname: string; isHost: boolean }[]
}
```

Key: `hat.localGame`. At most one in-progress game. **Finished** games are never written.

### Client reaper parity

| Server (`server/reaper.go`) | Client (`localReaper.ts`) |
|-------------------------------|---------------------------|
| `preplayTTL` = 15 min | `PREPLAY_TTL_MS` — discard when `stage !== 'play'` and elapsed |
| `noProgressTTL` = 5 min | `NO_PROGRESS_TTL_MS` — discard when `stage === 'play'` and stale |
| Progress bumps: `StartPlay`, `StartTurn`, `GotIt`, `ExpireTurns`, `AdvanceIntermissions` | Same events once issue 15 lands; stub exposes `bumpProgress` for tests |

Splash mount: silently clear storage when `shouldDiscard` is true before offering Resume.

### Service worker

`vite-plugin-pwa` with `manifest: false`, precache hashed build assets + `index.html`,
`navigateFallback` to `index.html`, denylist `/api` and `/ws`. Built `sw.js` embeds via
`server/static/`. Registration runs in production builds only.

### Non-goals (this slice)

- `LocalEngineTransport`, `GameTransport` refactor (issue 40)
- `protocol.ts` domain events or reducer fold
- Handoff, Play loop, Penalty, Finished persistence
- PWA manifest / install prompt
- First-visit-offline UX

## Acceptance criteria

### Entry & offline cache

- [x] Splash shows a distinct **"Play on this device"** entry, separate from online create/join
- [x] A service worker caches the app shell and static assets; a repeat visit loads without network
- [x] No web app manifest or install prompt in v1
- [x] Service worker does not cache **Local game** state

### Persistence & lifecycle

- [x] At most one in-progress **Local game** in client storage (`localStorage` or `IndexedDB`)
- [x] Splash detects an in-progress game and offers **Resume** vs **Start new**
- [x] **Start new** while a game exists prompts confirm, then abandons stored state
- [x] Client idle timeout: 15 minutes from creation to reach **Play**, else auto-discard
- [x] Client idle timeout: 5 minutes of no progress during **Play**, else auto-discard (same progress events as server reaper)
- [x] Stub local engine round-trips persisted state so Resume restores stage and roster

### Tests

- [x] Service worker serves cached shell offline after first visit
- [x] Resume / abandon / idle-discard behavior covered for persisted stub state

## Blocked by

- None — can start once the embedded SPA exists (ADR 0001)

## Unblocks

- [14 — Local lobby & Submission](14-local-lobby-and-submission.md)

## Notes

- Full PWA installability (manifest, add-to-home-screen prompt) is explicitly out of scope
  for v1; can follow as polish if needed.
- **Online game** rejoin tokens and `localStorage` keys from issue 02 are separate from
  **Local game** persistence — do not mix.
- The stub local engine here must not grow a parallel event vocabulary; defer domain events
  until `web/src/game/protocol.ts` is extended through online issue 06 (ADR 0006).
