# 20 — Remove shared-device Players (Configuration)

## What to build

During **Configuration**, a **Shared device** client can undo mistaken `addPlayer` seats:
`removePlayer { playerId }` permanently drops a non-Host Player seated on that client from
the roster. The Host seat cannot be removed this way. After roster lock, removal is rejected.

Other clients see a normal `playerRemoved` roster delta — no shared-device indicator (issue 10).

## Acceptance criteria

### Wire protocol

- [x] `removePlayer { playerId }` during Configuration only; rejected after roster lock (`ROSTER_LOCKED`)
- [x] `playerRemoved { playerId }` broadcast to all clients
- [x] Target must be seated on the requesting connection (`NOT_YOUR_SEAT` otherwise)
- [x] Host cannot be removed (`CANNOT_REMOVE_HOST`)
- [x] Missing Player rejected (`PLAYER_NOT_FOUND`)

### Server effects

- [x] Player removed from `game.Players` (not held/disconnected)
- [x] Seat unbound from connection and `seatOwner`
- [x] Active Player on connection falls back when the removed seat was Active

### Client UX

- [x] Configuration lobby shows "On this device" panel when `seatedPlayerIds.length > 1`
- [x] Non-Host device seats have a remove control; Host row has no remove control
- [x] Single-seat device keeps existing add-only UI
- [x] `removeSeatToken` clears local rejoin token; `youId` reassigned when needed
- [x] i18n for panel labels and `CANNOT_REMOVE_HOST` error

### Tests

- [x] Server: success, host protected, remote player rejected, post-lock rejected, active fallback
- [x] Client: LobbyView remove affordance; connection `playerRemoved` delta + storage

## Blocked by

- 10 — Shared device (one phone, multiple Players)

## Notes

- Local game roster editing is out of scope (issue 14 uses a different Configuration model).
