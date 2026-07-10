# 84 — Host kick from lobby (Configuration)

## What to build

During **Configuration**, the **Host** can permanently remove any non-Host Player from the
roster — including remote and offline-held seats — via `removePlayer { playerId }`. Seat-scoped
removal (issue 20) is unchanged: a client may still drop its own co-seated guests. A kicked
Player's live connection receives a terminal `KICKED` error and is closed when it holds no
remaining seats.

## Acceptance criteria

### Wire protocol

- [x] `removePlayer { playerId }` during Configuration only; rejected after roster lock (`ROSTER_LOCKED`)
- [x] Host may remove any non-Host Player (`mayExecuteHostCommand`); non-Host remote targets still require `NOT_YOUR_SEAT`
- [x] Seat owner may still remove own-device guests (issue 20, unchanged)
- [x] Host cannot be removed (`CANNOT_REMOVE_HOST`)
- [x] Missing Player rejected (`PLAYER_NOT_FOUND`)
- [x] `playerRemoved { playerId }` broadcast to remaining clients
- [x] Kicked connection with no seats left receives terminal `KICKED` before close

### Server effects

- [x] Player removed from `game.Players` (not held/disconnected)
- [x] `seatOwner` cleared; victim connection evicted when host-kicked
- [x] Partial shared-device kick: one seat removed, connection stays open when other seats remain

### Client UX

- [x] Host sees kick (×) on non-Host player chips in lobby bench and team columns
- [x] Host cannot kick self; Host chip has no kick control
- [x] Kicked client shows dedicated screen (no reclaim); seat tokens cleared
- [x] i18n for kick aria-label and kicked screen (en + uk)

### Local engine

- [x] Host may `removePlayer` any non-Host guest; authority UI-gated like other host commands (ADR 0007)

### Tests

- [x] Server: host kicks remote, offline, shared-device partial; guards; victim `KICKED`
- [x] Client: `KICKED` handler; LobbyView kick affordance
- [x] Local: host removes guest

## Blocked by

- 20 — Remove shared-device Players (Configuration)

## Notes

- Reuses `removePlayer` / `playerRemoved` — no new wire command.
- Voluntary leave and kick during Submission/Play remain out of scope.
