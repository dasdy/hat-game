# 98 — Online silent resume (Host refresh)

## What to build

Make Online hard refresh silently resume into the same Player seats. Persist `?code=` in the
URL on Create and resolve so refresh does not dump the Host to splash. Tighten Join so an
unknown rejoin token cannot mint a second seat and orphan the Host role (ADR 0019).

## Acceptance criteria

- [x] Create and resolve write `?code=` via `replaceState`. Leave strips it and clears seat
      tokens and the client key for that Game
- [x] Hard refresh with `?code=` and a saved nickname reconnects and reclaims the same seat in
      any Stage from Configuration through Finished. The Host is retained within the Grace window
- [x] Shared device refresh reclaims all stored seats and restores the last Active Player
- [x] Join reclaim order is token match, then Client key match. If a non-empty token was sent
      and both miss, Join returns `REJOIN_REJECTED` and does not mint a fresh seat. An empty
      token still first-joins in Configuration
- [x] Join, resume, and connection failures show a fatal screen with Retry (keep credentials)
      and Leave. Once seated, command errors stay inline
- [x] Tests cover Host create then refresh keeps the seat; stale token plus Client key reclaims;
      stale token alone rejects without roster growth; no-`localStorage` is documented as degraded

## Notes

- Builds on issue 02 (reclaim path) and ADR 0002 / 0011. Does not change Grace window length.
- `sessionStorage` fallback is out of scope. It is per-tab and conflicts with multi-tab dedupe.
- Browsers without `localStorage` remain a documented degraded mode (ADR 0019).

## Blocked by

- None
