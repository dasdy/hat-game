# 52 — Connection reconnect & closed-state UX

## Context

`GameConnection` handles WebSocket lifecycle, rejoin tokens, and status propagation to
`useGame`. Issue [02](done/02-reconnection-and-host-transfer.md) implemented server-side
reconnect and host transfer; issue [41](41-split-connection-ts.md) splits the transport
module.

## Problem

- **Reconnect UX** — users see minimal feedback during disconnect/reconnect; edge cases
  (failed rejoin, expired game, host transfer in flight) are easy to miss.
- **Closed socket** — `send()` silently no-ops when the socket is null; buttons appear live
  while commands are dropped ([41](41-split-connection-ts.md) addresses API; this slice is UX).
- **Ended vs closed** — distinction between server-reaped `gameEnded` and tab-close/network
  drop is not always clear in the UI.

## Proposed approach

1. Surface connection status in lobby and play chrome: reconnecting banner, disabled actions
   while disconnected, retry affordance where appropriate.
2. When `send()` fails or socket is down, show transient error (i18n) instead of silent no-op.
3. Map `gameEnded` reaper messages vs voluntary leave vs network close to distinct copy
   ([07](done/07-lifecycle-reapers.md), issue 02).
4. Add `useGame` / `LobbyView` tests for reconnecting and ended states.

Coordinate with [41](41-split-connection-ts.md) so transport API changes and UX land together.

## Acceptance criteria

- [ ] Visible reconnecting indicator while socket is down and client is retrying
- [ ] Primary actions disabled or debounced when disconnected; user sees why
- [ ] Failed command while offline shows translated feedback (not silent drop)
- [ ] `gameEnded` (reaped or natural finish) vs connection lost use distinct user-facing messages
- [ ] Tests cover reconnecting banner and ended-state rendering
- [ ] No change to server reconnect semantics

## Blocked by

- None — best done alongside [41](41-split-connection-ts.md)

## Notes

- Host transfer messaging may reuse existing i18n keys; add only where gaps exist.
- Local mode (issues 13–15) has no WebSocket; gate online-only UX on transport type when
  [40](40-game-transport-and-fold-extractor.md) lands.
