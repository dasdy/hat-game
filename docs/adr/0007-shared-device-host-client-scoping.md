# Shared-device Host authority is client-scoped

On a **Shared device**, one WebSocket serving multiple seated Players (see `CONTEXT.md`),
most commands are scoped to the **Active Player**. Only the Player currently holding the
phone may submit author-private Entries, start a Turn as Describer, or tap **Got it**.

**Host** authority is the exception. When the Host seat is seated on a shared device, the
server accepts Host commands (`lockRoster`, `startPlay`, team reassignment, settings changes,
and the rest) from that client regardless of which seated Player is Active, and executes them
as the Host Player. Whoever holds the phone can therefore start Play or change lobby settings
without a Handoff back to the Host seat first.

The server still rejects non-Host commands from a shared device unless the correct Player is
Active. A non-Active seated Player cannot `startTurn`, for example.

We record this because it contradicts the naive rule "only the Host Player may send Host
commands" and matches physical play, where the person with the phone acts for the table.

## Consequences

- Authorization checks must distinguish client-level Host (a shared device with the Host seat)
  from sender-is-Host (one Player per connection). See `server/hub/conn_scoping.go` (the connection half) and
  `server/registry/scoping.go` (the recipient half).
- **Local games** (ADR 0006) use the same client-level Host rule, so the Host configures the
  roster from one screen without Handoff during Configuration.
- Per-recipient event scoping (ADR 0002) still keys off the **Active Player** for secrets.
  Host hybrid scoping affects which commands are accepted, not which Entry text is delivered.
