# 19 — Multi-tab same browser (duplicate connections)

## Problem

A single browser can hold **multiple live WebSockets** to the same Online game — typically
by opening the join link in a second tab while the first is already in the lobby. Both tabs
share `localStorage`, so the second tab sends the same per-game **rejoin token** on `join`
and **reclaims the same Player seat** instead of creating a new one. The server records the
newer connection as `seatOwner` for that Player.

This mostly works until the user closes the **newer** tab and keeps the older one:

1. Closing the owner tab runs `releaseSeat` → `Disconnect` → the Player is marked
   `connected: false` and the ~30s Host grace window starts (issue 02).
2. The older tab's WebSocket is still open, but it is **not** `seatOwner` and the server
   treats the seat as disconnected.
3. The older tab does **not** auto-reconnect (its socket never dropped), so the user sits in
   limbo: roster shows themselves offline, and if they are Host the grace clock is ticking.
4. A manual **refresh** (or leave and re-enter) runs the normal reclaim path and restores
   the seat — but if that happens **after** grace expires, Host has already transferred to
   someone else even though the user never intentionally left.

The reconnect design in issue 02 assumes **one WebSocket per Player** (drop → grace →
reclaim). Multi-tab breaks that assumption: the seat can look disconnected while a stale
socket is still alive, and Host transfer can fire incorrectly.

Related but distinct edge cases:

- **First-join race:** two tabs reach `join` before either stores a rejoin token → two
  roster seats for one human (no token to dedupe).
- **Dual control:** while both tabs are open, both sockets can send commands; `seatOwner`
  is consulted only on disconnect, not on gameplay commands.

## Current behavior (reference)

| Step | What happens |
|------|----------------|
| Tab A joins | New Player, rejoin token written to `localStorage` (`hat.rejoin.{gameId}`) |
| Tab B joins same game | Reads token, reclaims same Player; `seatOwner` → Tab B's socket |
| Both open | Both show "you"; both can send commands; roster shows connected |
| Close Tab A | `releaseSeat` sees non-owner → no `Disconnect`; Tab B unaffected |
| Close Tab B | `Disconnect`, `playerDisconnected` broadcast; Tab A still open but seat disconnected |
| Refresh Tab A | Reclaim path: `connected: true`, `seatOwner` restored; Host kept if within grace |

Key code paths: `server/hub.go` (`seatOwner`, `releaseSeat`), `server/join.go` (token
reclaim), `web/src/storage.ts` (shared rejoin token), `web/src/game/connection.ts` (join
on every connect/reconnect).

## Impact

- **Host accidentally loses role** while still looking at a live lobby tab — worst case,
  no obvious prompt to refresh.
- **Roster lies:** Player appears offline to everyone (including themselves) while one tab
  may still accept some commands (`Connected` is not checked on gameplay handlers).
- **Violates the mental model** of issue 02 (connection drop ≡ seat held) and the future
  invariant in issue 10 ("a Player may be bound to at most one **client**") — two tabs are
  two clients today.
- **First-join race** can inflate player count in small lobbies.

## Options

### A — Server: single owning connection (strict `seatOwner`)

**Idea:** A Player may have at most one connection that counts as "live." On reclaim,
supersede the previous owner: close its socket or send a terminal `superseded` error so it
stops reconnecting. All gameplay commands require `seatOwner[playerId] == conn`.

| Pros | Cons |
|------|------|
| Matches issue 10's one-client-per-Player direction | Closing the owner tab still disconnects the seat unless paired with B or C |
| Stale tab cannot silently keep playing or block reclaim | Superseded tab needs clear UX ("opened in another tab") |
| Small, localized server change | Auto-reconnect loop must not fight supersession |

**Host grace:** fixed for the "close newer tab" case only if reclaim **promotes** a remaining
socket when the owner drops (see B). Alone, A makes the stale tab useless but does not
prevent grace from starting when the owner tab closes.

### B — Server: connection set per Player

**Idea:** Track all WebSockets seated as a given Player. `Connected` is true while **any**
socket is open. `Disconnect` runs only when the **last** socket for that Player closes.
`seatOwner` becomes "preferred" or "newest" for ordering, not sole liveness.

| Pros | Cons |
|------|------|
| "Close newer tab, keep older" works without refresh | Both tabs can still dual-control unless commands also check a primary owner |
| Host grace only when the user truly has no open tabs | More hub state; reconnect/supersession logic grows |
| Aligns `Connected` with user expectation in multi-tab | Harder to reason about than single-owner |

### C — Client: tab leadership (`BroadcastChannel` or `storage` events)

**Idea:** Only one tab per `(origin, gameId)` opens a WebSocket. Other tabs show a
read-only mirror (state via `BroadcastChannel`) or a blocking screen: "This game is open in
another tab — switch there or take over."

| Pros | Cons |
|------|------|
| Prevents the problem at the source; no server protocol change | Does not help users who already have two tabs before the feature ships |
| Can explain takeover clearly in UI | Mirror/sync adds client complexity |
| Pairs well with A (takeover closes the leader) | `BroadcastChannel` unavailable in some embedded WebViews (need fallback) |

### D — Client: per-tab token storage (`sessionStorage`)

**Idea:** Store the rejoin token in `sessionStorage` (per tab) instead of `localStorage`.
A second tab has no token → must explicitly join as a new Player or run a "resume my seat"
flow that reads from `localStorage` only on user action.

| Pros | Cons |
|------|------|
| Second tab no longer auto-reclaims silently | First-join race unchanged |
| Makes duplicate-seat mistakes less automatic | Worse refresh UX unless refresh path copies token session ← local |
| Low server churn | Does not fix dual-connection or Host grace by itself |

### E — Hybrid (recommended direction to evaluate)

Combine **A + C**:

1. **Client:** tab leader election; non-leader tabs do not connect (or show takeover UI).
2. **Server:** on reclaim, supersede the previous owner connection; reject commands from
   non-owners; optional promotion if owner drops but another seated socket for the same
   Player remains (narrow form of B).

Demoable outcome: opening the game twice shows a clear choice; only one live connection;
closing any tab does not spuriously disconnect the seat while another tab for the same
Player is still open; Host grace runs only when all tabs for that Player are gone.

## Open questions

- Should a second tab ever be **read-only** (spectator-style roster) or always blocked?
- On takeover, should the old tab **auto-close** the game view or show a recoverable
  message?
- Is multi-tab support a **bug to eliminate** (one tab per Player) or a **feature** (mirror
  tab for host on a second monitor)? Default assumption here: bug to eliminate.
- Relationship to issue 10: shared-device multi-**seat** (many Players, one phone) must not
  be conflated with multi-**tab** (one Player, many sockets). Terminology in UI/docs should
  keep these separate.

## Chosen approach

**Option A, server-side, newest-tab-wins** (ADR 0011). When a connection reclaims a seat another
**live** connection still owns, the server supersedes the old one: it sends a terminal `SUPERSEDED`
error and closes it. The superseded client stops reconnecting and shows a takeover screen
("open in another tab — Play here"); tapping it reconnects and reclaims (superseding the other tab).
This keeps exactly **one live socket per seat**, so Host grace only runs when no tab is live — no
limbo, no spurious Host transfer. No `BroadcastChannel`/leader election (works in every WebView).

The **first-join race** is deduped with a per-browser **client key** the client mints and persists
before its first `join`; a fresh join whose key matches an existing seat reclaims it.

## Acceptance criteria

- [x] Only one connection per Player may be `seatOwner` at a time; supersession is explicit
      (`claimSeatLocked` sends `SUPERSEDED` and closes the superseded socket)
- [x] Closing a superseded tab does not mark the Player disconnected while the live tab for the
      same Player remains open (the superseded tab is no longer `seatOwner`)
- [x] Host grace does not run while a tab for the Host Player is still connected (one live socket
      per seat, so grace starts only when that socket closes)
- [x] Second-tab UX is explicit: takeover screen with a "Play here" button — no silent limbo
- [x] First-join race: prevented via the per-browser client key
- [x] Tests: two tabs same token → supersession (`TestJoinSupersedesDuplicateTab`,
      `TestReclaimSeatDropsOldBinding`); closing the superseded tab leaves the seat connected and
      Host retained without refresh; client `SUPERSEDED` → takeover, no reconnect; first-join race
      dedupe (`TestJoinDedupesFirstJoinRaceByClientKey`)

## Blocked by

- 02 — Reconnection & host transfer (defines grace and `seatOwner` disconnect guard)

## Related

- 10 — Shared device (one client, many Players — opposite shape from this issue)
- ADR 0002 — per-recipient scoping and snapshot-on-reconnect
