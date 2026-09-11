# Multi-tab seats: newest tab wins, by server supersession

One browser can hold several live WebSockets to the same Online game, most often by opening the
join link in a second tab. Both tabs share `localStorage`, so the second presents the same
per-game rejoin token and reclaims the same Player seat (issue 19). The reconnect model
(ADR 0002) assumes one socket per seat, with a drop, then a grace window, then a reclaim; two
live sockets break that.

We resolve it on the server, and the newest tab wins. When a connection reclaims a seat that
another live connection still owns, the server supersedes the old one: it sends that connection
a terminal `SUPERSEDED` error and closes it. The client that receives `SUPERSEDED` stops, and
does not auto-reconnect, and shows a takeover screen reading "open in another tab, play here".
Tapping it reconnects and reclaims the seat, which symmetrically supersedes the other tab.
Supersession fires only when evicting the seat leaves the old connection holding no seats, so a
Shared device (ADR 0007, many seats on one socket) is never closed for losing one of them.

We chose server supersession over client tab-leadership with `BroadcastChannel`, which needs no
cross-tab coordination code and works in every browser and embedded WebView. The trade-off is
that the newest tab wins: opening a duplicate kicks the older tab to a takeover screen rather
than blocking the new one. We accept that as the simpler, transport-only rule.

A related first-join race, where two tabs reach `join` before either stores a token and one
human ends up with two seats, is deduped with a per-browser client key. The client mints and
persists one in `localStorage` before its first join and sends it on every `join`. A fresh join
whose client key matches an existing seat reclaims it instead of creating a duplicate. Reclaim
by rejoin token still takes precedence; the client key is consulted only when no token matches.

## Consequences

- There is exactly one live socket per seat, so closing it is an unambiguous disconnect. The
  Host grace clock (issue 02) then only ever starts when the user truly has no live tab, and the
  limbo and spurious-Host-transfer failure modes are gone by construction.
- Supersession un-seats the old connection via `claimSeatLocked`, but a command can still be
  in flight between the hub join gate and the registry mutation. The hub re-checks that the
  acting seat is still bound to this connection immediately before the command
  (`requireActingPlayer`). Host commands also re-check `HostID` under the registry write lock
  (`guardHost`) so a grace transfer cannot complete an in-flight write from the previous Host.
  Play and recap mutations also pass `guardSeatEpoch` so a superseded seat's epoch cannot commit
  after the reclaim.
- `SUPERSEDED` and `KICKED` are must-deliver terminal frames (`enqueueTerminal`): if the send
  buffer is full, one queued frame is dropped to make room rather than closing without the
  code. The client key lives on the `join` wire contract alongside them; it carries the same
  seat-control power as a rejoin token, so it is minted with `crypto.getRandomValues` and
  shares the token's `localStorage` exposure.
- A normal single-tab reconnect, where the old socket is already closed, never surfaces a
  takeover screen: the `SUPERSEDED` message lands on a socket the client has already abandoned.
