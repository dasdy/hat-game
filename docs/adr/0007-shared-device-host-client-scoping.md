# Shared-device Host authority is client-scoped

On a **Shared device** (one WebSocket, multiple seated Players — see `CONTEXT.md`), most
commands are scoped to the **Active Player**: only the Player currently holding the phone
may submit author-private Entries, start a Turn as Describer, or tap **Got it**.

**Host** authority is an exception. When the Host seat is seated on a shared device, Host
commands (`lockRoster`, `startPlay`, team reassignment, settings changes, etc.) are accepted
from that **client** regardless of which seated Player is Active. The server executes them
as the Host Player. This lets whoever holds the phone start Play or change lobby settings
without Handoff back to the Host seat first.

Non-Host commands from a shared device are still rejected unless the correct Player is
Active (e.g. a non-Active seated Player cannot `startTurn`).

We record this because it contradicts the naive rule "only the Host Player may send Host
commands" and matches physical play: the person with the phone acts for the table.

## Consequences

- Authorization checks must distinguish **client-level Host** (shared device with Host seat)
  from **sender-is-Host** (one Player per connection). See `server/scoping.go`.
- **Local games** (ADR 0006) use the same client-level Host rule — the Host configures the
  roster from one screen without Handoff during Configuration.
- Per-recipient event scoping (ADR 0002) still keys off the **Active Player** for secrets;
  Host hybrid scoping affects **command acceptance**, not which Entry text is delivered.
