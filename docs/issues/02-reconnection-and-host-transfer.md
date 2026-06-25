# 02 — Reconnection & host transfer

## What to build

Make connections survivable. When a Player's WebSocket drops, their seat (Player identity,
team, score) is held rather than removed, and the seat is marked disconnected. Reconnecting
with the rejoin token from `localStorage` restores the seat via the same snapshot-then-stream
path used on first connect (no special case — see ADR 0002). A short grace window
(~30 seconds) runs before a disconnected seat affects the game.

The Host role auto-transfers to another connected Player, but only after the Host's grace
window expires — a Host who refreshes quickly keeps the role.

The demoable behavior: refresh a Player's tab mid-lobby and their seat is restored intact;
close the Host's tab and, after the grace window, another Player becomes Host.

## Acceptance criteria

- [x] A dropped WebSocket marks the seat disconnected and holds it (identity, team, score preserved); other clients see the disconnected state
- [x] Reconnecting with the rejoin token within the grace window restores the same seat
- [x] When the Host disconnects, the Host role transfers to another connected Player only after the grace window expires
- [x] If the disconnected Host reconnects within grace, they retain the Host role
- [x] Tests cover: reconnect-restores-seat, host-transfer-after-grace, and host-retained-on-fast-reconnect

## Notes

- Grace finalization (Host hand-off) is folded into the existing reaper sweep, so a transfer
  lands within one sweep interval (~30s) of the grace window lapsing (`SweepGrace`).
- The client auto-reconnects in-session with full-jitter backoff (0.5–5s); a stale
  connection's drop can't clobber a fresher reconnect (hub `seatOwner` guard).
- A disconnected seat is held indefinitely (never removed) until reclaimed or the whole game
  is reaped; explicit leave/kick is out of scope for this slice.

## Blocked by

- 01 — Create & join a game (walking skeleton)
