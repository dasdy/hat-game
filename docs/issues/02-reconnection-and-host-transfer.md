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

- [ ] A dropped WebSocket marks the seat disconnected and holds it (identity, team, score preserved); other clients see the disconnected state
- [ ] Reconnecting with the rejoin token within the grace window restores the same seat
- [ ] When the Host disconnects, the Host role transfers to another connected Player only after the grace window expires
- [ ] If the disconnected Host reconnects within grace, they retain the Host role
- [ ] Tests cover: reconnect-restores-seat, host-transfer-after-grace, and host-retained-on-fast-reconnect

## Blocked by

- 01 — Create & join a game (walking skeleton)
