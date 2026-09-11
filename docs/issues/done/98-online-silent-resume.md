# 98 — Online silent resume (Host refresh)

## What to build

Make Online hard-refresh silently resume into the same Player seat(s). Persist `?code=` in the
URL on Create and resolve so refresh does not dump the Host to splash; tighten Join so an
unknown rejoin token cannot mint a second seat and orphan the Host role (ADR 0019).

## Acceptance criteria

- [x] Create and resolve write `?code=` via `replaceState`; Leave strips it and clears seat
      tokens + client key for that Game
- [x] Hard refresh with `?code=` and a saved nickname reconnects and reclaims the same seat in
      any Stage (Configuration through Finished), Host retained within the Grace window
- [x] Shared device refresh reclaims all stored seats and restores the last Active Player
- [x] Join: token match → client key match → if non-empty token sent and both miss →
      `REJOIN_REJECTED` (no fresh seat); empty token still first-joins in Configuration
- [x] Join/resume/connection failures show a fatal screen with Retry (keep credentials) + Leave;
      once seated, command errors stay inline
- [x] Tests cover: Host create→refresh keeps seat; stale token + client key reclaims; stale
      token alone rejects without roster growth; no-localStorage documented as degraded

## Notes

- Builds on issue 02 (reclaim path) and ADR 0002 / 0011; does not change Grace window length.
- `sessionStorage` fallback is out of scope (per-tab; conflicts with multi-tab dedupe).
- No-`localStorage` browsers remain a documented degraded mode (ADR 0019).

## Blocked by

- None
