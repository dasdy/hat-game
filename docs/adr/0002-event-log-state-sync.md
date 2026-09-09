# Event-log/delta state sync over full-state broadcast

The server is the source of truth and validates every client command against the current
stage. Rather than broadcasting a full game-state snapshot on each change, the server
emits a stream of per-recipient-scoped domain events such as `TurnStarted` and
`EntryGuessed`, which clients fold into local state. A connecting or reconnecting client
first receives one full state snapshot scoped to that recipient, then the live event
stream. A per-game monotonic sequence number lets a client detect a missed event and
request a fresh snapshot.

## Considered options

The simpler alternative was a server-authoritative full-state broadcast, one payload to
everyone on each change. We chose the event-log model instead for lower per-message
bandwidth and for natural ordering and auditing, accepting that it takes more code:
resync-on-gap logic, snapshot-on-join, and careful per-recipient targeting.

## Consequences

- **Secret Entry text never broadcasts.** The current Entry exists only in the Describer's
  snapshot and in events targeted at the Describer. Guessers and watchers receive events
  with the Entry omitted. The protocol enforces this scoping; it is not a filter applied
  at the edge.
- Clients must handle out-of-order and missed events by requesting a fresh scoped snapshot,
  detecting the gap from the sequence numbers.
- The rejoin-token reconnection flow reuses the same snapshot-then-stream path, so
  reconnect is not a special case.
