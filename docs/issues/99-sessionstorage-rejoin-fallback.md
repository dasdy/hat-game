# 99 — sessionStorage fallback when localStorage is unavailable

## What to build

When `localStorage` is blocked or missing, Online resume credentials (Rejoin token, Client
key) cannot persist across a hard refresh, so the browser looks like a first join and can
still orphan a Host seat in Configuration (ADR 0019 degraded mode). Add a **`sessionStorage`
fallback only when `localStorage` is unavailable**: same-tab refresh best-effort reclaim.

Do **not** replace `localStorage` as the primary store. `sessionStorage` is per-tab, so it
cannot satisfy multi-tab Client key dedupe (ADR 0011 / issue 19). Multi-tab and “new tab opens
the share link” remain degraded when only `sessionStorage` is available.

## Acceptance criteria

- [ ] Rejoin tokens and Client keys write to `sessionStorage` when `localStorage` is unavailable
      (`hasLocalStorage()` false), and read from there on the same tab’s hard refresh
- [ ] When `localStorage` works, behavior is unchanged (primary store stays `localStorage`; no
      dual-write that could diverge across tabs)
- [ ] Same-tab refresh in the no-`localStorage` path reclaims the seat (Host retained within the
      Grace window) instead of minting a second Player
- [ ] Documented limits: new tab / multi-tab still cannot share credentials under this fallback;
      Leave still clears whatever store was used for that Game
- [ ] Tests cover the fallback path (fake unavailable `localStorage`, credentials round-trip via
      `sessionStorage`)

## Notes

- Follow-up to [98](done/98-online-silent-resume.md) / ADR 0019. The grill chose not to ship this
  in 98 because the mechanical change is small but the product surface is easy to get wrong
  (treating `sessionStorage` as a full substitute undoes multi-tab dedupe).
- Optional later: surface a one-line hint when running in the degraded store (“refresh this tab
  to resume; open in a new tab may create a new seat”).

## Blocked by

- [98](done/98-online-silent-resume.md) — Online silent resume (shipped)
