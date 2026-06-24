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

## Acceptance criteria

### Entry & offline cache

- [ ] Splash shows a distinct **"Play on this device"** entry, separate from online create/join
- [ ] A service worker caches the app shell and static assets; a repeat visit loads without network
- [ ] No web app manifest or install prompt in v1
- [ ] Service worker does not cache **Local game** state

### Persistence & lifecycle

- [ ] At most one in-progress **Local game** in client storage (`localStorage` or `IndexedDB`)
- [ ] Splash detects an in-progress game and offers **Resume** vs **Start new**
- [ ] **Start new** while a game exists prompts confirm, then abandons stored state
- [ ] Client idle timeout: 15 minutes from creation to reach **Play**, else auto-discard
- [ ] Client idle timeout: 5 minutes of no progress during **Play**, else auto-discard (same progress events as server reaper)
- [ ] Stub local engine round-trips persisted state so Resume restores stage and roster

### Tests

- [ ] Service worker serves cached shell offline after first visit
- [ ] Resume / abandon / idle-discard behavior covered for persisted stub state

## Blocked by

- None — can start once the embedded SPA exists (ADR 0001)

## Notes

- Full PWA installability (manifest, add-to-home-screen prompt) is explicitly out of scope
  for v1; can follow as polish if needed.
- **Online game** rejoin tokens and `localStorage` keys from issue 02 are separate from
  **Local game** persistence — do not mix.
- The stub local engine here must not grow a parallel event vocabulary; defer domain events
  until `web/src/game/protocol.ts` is extended through online issue 06 (ADR 0006).
