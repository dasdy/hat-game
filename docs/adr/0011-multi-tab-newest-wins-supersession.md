# Multi-tab seats: newest tab wins, by server supersession

One browser can hold several live WebSockets to the same Online game — most often by opening
the join link in a second tab. Both tabs share `localStorage`, so the second presents the same
per-game **rejoin token** and reclaims the same Player **seat** (issue 19). The reconnect model
(ADR 0002) assumes **one socket per seat** (drop → grace → reclaim); two live sockets break that.

We resolve it **server-side, newest-tab-wins**: when a connection reclaims a seat that another
**live** connection still owns, the server **supersedes** the old one — it sends that connection a
terminal `SUPERSEDED` error and closes it. The client that receives `SUPERSEDED` stops (it does
**not** auto-reconnect) and shows a takeover screen ("open in another tab — Play here"); tapping it
reconnects and reclaims the seat, which symmetrically supersedes the other tab. Supersession fires
only when evicting the seat leaves the old connection holding **no** seats, so a Shared device
(ADR 0007, many seats on one socket) is never closed for losing one of them.

We chose server supersession over client tab-leadership (`BroadcastChannel`): no cross-tab
coordination code, and it works in every browser and embedded WebView. The trade-off is that the
**newest** tab wins — opening a duplicate kicks the older tab to a takeover screen rather than
blocking the new one — which we accept as the simpler, transport-only rule.

A related **first-join race** (two tabs reach `join` before either stores a token → two seats for
one human) is deduped with a per-browser **client key**: the client mints and persists one in
`localStorage` before its first join and sends it on every `join`. A fresh join whose client key
matches an existing seat reclaims it instead of creating a duplicate. Reclaim by rejoin token still
takes precedence; the client key is consulted only when no token matches.

## Consequences

- Exactly **one live socket per seat**: closing it is an unambiguous disconnect, so the Host grace
  clock (issue 02) only ever starts when the user truly has no live tab — the "limbo" and
  spurious-Host-transfer failure modes are gone by construction.
- No per-command `seatOwner` check is needed: superseding closes the old socket, and the existing
  seat eviction (`server/hub.go` `claimSeatLocked`) already un-seats it, so it cannot send
  commands as the Player.
- `SUPERSEDED` and the client key live on the `join`/error wire contract; the client key carries
  the same seat-control power as a rejoin token, so it is minted with `crypto.getRandomValues` and
  shares the token's `localStorage` exposure.
- A normal single-tab reconnect (old socket already closed) never surfaces a takeover screen: the
  `SUPERSEDED` message lands on a socket the client has already abandoned.
