# Online silent resume via Join code URL and strict reclaim

Hard refresh of an Online game must restore the same Player seats. It must not dump the Host
to splash, and it must not mint a second seat that orphans the Host role.

The Join code in the browser URL (`?code=`) is the Online resume locator. As soon as this
browser has a code from Create or resolve, the client writes it with `history.replaceState`.
Leave strips it. Reclaim still uses the per-seat **Rejoin token** and per-browser **Client
key** in `localStorage` (ADR 0002, ADR 0011). The URL only puts the client back on the right
Game.

Join must not ignore an unknown non-empty rejoin token and fall through to a fresh
Configuration seat. Reclaim order is matching token, then matching Client key. If a
non-empty token was sent and both miss, the server rejects with `REJOIN_REJECTED` instead of
creating a duplicate Player. An empty token remains a first join, with Client key dedupe.
A recoverable rejection is better than a second Host seat on the roster.

Browsers without `localStorage` stay a documented degraded mode. `sessionStorage` is not a
fallback because it is per-tab and would undo multi-tab seat dedupe (ADR 0011).
