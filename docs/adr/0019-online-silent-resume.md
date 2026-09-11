# Online silent resume via Join code URL and strict reclaim

Hard refresh of an Online game must restore the same Player seat(s), not dump the Host to
splash or mint a second seat that orphans the Host role. The Join code in the browser URL
(`?code=`) is the Online resume locator: as soon as this browser has a code (Create or
resolve), the client writes it with `history.replaceState`, and Leave strips it. Reclaim still
uses the per-seat **Rejoin token** and per-browser **Client key** in `localStorage` (ADR 0002,
ADR 0011); the URL only gets the client back onto the right Game.

We also stop Join from ignoring an unknown non-empty rejoin token and falling through to a
fresh Configuration seat. Reclaim order is matching token, then matching Client key; if a
non-empty token was sent and both miss, the server rejects with `REJOIN_REJECTED` instead of
creating a duplicate Player. Empty token remains first join (with Client key dedupe). That
trade-off prefers a recoverable rejection over a ghost Host on the roster.

No-`localStorage` browsers stay a documented degraded mode; `sessionStorage` is not used as a
fallback because it is per-tab and would undo multi-tab seat dedupe (ADR 0011).
