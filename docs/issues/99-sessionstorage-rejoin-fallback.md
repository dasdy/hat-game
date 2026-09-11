# 99 — sessionStorage fallback when localStorage is unavailable

## What to build

When `localStorage` is blocked or missing, Online resume credentials (Rejoin token, Client
key) cannot persist across a hard refresh. The browser then looks like a first join and can
still orphan a Host seat in Configuration (ADR 0019 degraded mode). Add a `sessionStorage`
fallback only when `localStorage` is unavailable, for same-tab refresh reclaim.

Do not replace `localStorage` as the primary store. `sessionStorage` is per-tab, so it cannot
satisfy multi-tab Client key dedupe (ADR 0011 / issue 19). Multi-tab use and opening the share
link in a new tab remain degraded when only `sessionStorage` is available.

## Acceptance criteria

- [ ] Rejoin tokens and Client keys write to `sessionStorage` when `localStorage` is unavailable
      (`hasLocalStorage()` is false), and read from there on the same tab's hard refresh
- [ ] When `localStorage` works, behavior is unchanged. The primary store stays `localStorage`.
      There is no dual-write that could diverge across tabs
- [ ] Same-tab refresh in the no-`localStorage` path reclaims the seat instead of minting a
      second Player. The Host is retained within the Grace window
- [ ] Documented limits: a new tab and multi-tab still cannot share credentials under this
      fallback. Leave still clears whichever store was used for that Game
- [ ] Tests cover the fallback path: fake unavailable `localStorage`, credentials round-trip
      via `sessionStorage`

## Notes

- Follow-up to [98](done/98-online-silent-resume.md) / ADR 0019. The design review kept this out of
  98 because treating `sessionStorage` as a full substitute undoes multi-tab dedupe, even though
  the code change is small.
- Optional later: surface a one-line hint when running in the degraded store ("refresh this tab
  to resume. A new tab may create a new seat").

## Blocked by

- [98](done/98-online-silent-resume.md). Online silent resume (shipped)
