# Event-log/delta state sync over full-state broadcast

For **Online games**, the server is the source of truth and validates every client command
against the current stage. It also owns the Turn, recap, and intermission clocks. Rather
than broadcasting a full game-state snapshot on each change, the server emits a stream of
per-recipient-scoped domain events such as `turnStarted` and `entryGuessed`, which clients
fold into local state. A connecting or reconnecting client first receives one full state
snapshot scoped to that recipient, then the live event stream. A per-game monotonic
sequence number lets a client detect a missed event and request a fresh snapshot.

That sequence number is `Game.EventSeq`. It advances under the registry write lock at
mutation time, in the same critical section as the state change. The hub stamps that
value onto the wire envelope; it does not advance `Game.EventSeq` itself. `Hub.seq` is
only a high-water cache used when delivering snapshots and stroke relay (ADR 0005), both
of which carry the current value without advancing it. `EventSeq` lives on the domain
`Game` because it must advance with the write — a sequenced-log counter on the aggregate,
not a hub transport detail. The one exception is `gameEnded` after a reap: the Game is
already deleted, so the hub stamps `EventSeq+1` on that terminal envelope only.

A mutation that emits several events (for example settings plus cleared team assignments,
or recap confirm plus `roundEnded`) allocates consecutive numbers in that one lock hold
so the batch is contiguous on the wire. Fan-out can still invert after the lock is
released; a gap then fires and the client resyncs rather than folding inverted state.

Local games (ADR 0006) keep the same event shape as a UI API but do not use this
server-owned log or clock.

## Considered options

The simpler alternative was a server-authoritative full-state broadcast, one payload to
everyone on each change. We chose the event-log model instead for lower per-message
bandwidth and for natural ordering and auditing, accepting that it takes more code:
resync-on-gap logic, snapshot-on-join, and careful per-recipient targeting.

## Consequences

- **Unrevealed Entry text never broadcasts.** The in-hand Entry and Describer-only recap
  log rows exist only in the Describer's snapshot and in events targeted at the Describer.
  Guessers and watchers receive those payloads with the Entry omitted. The protocol
  enforces this scoping; it is not a filter applied at the edge. Two deliberate public
  reveals are exceptions: already-guessed text on `entryGuessed` / `turnGuessed`
  (`guessedText`, issue 73), and Entry text in Finished fun-stats awards.
- Clients must handle out-of-order and missed events by requesting a fresh scoped snapshot,
  detecting the gap from the sequence numbers. Broadcast order after the registry lock is
  released is not a total order; a gap is the recovery path, not a bug.
- Multi-event mutations allocate consecutive `EventSeq` values under one lock hold so the
  batch stays contiguous even if other Games' fan-out interleaves on the wire.
- Rejoin reuses snapshot-then-stream. Reconnect still needs a second scoped snapshot after
  `join` seats the Player, because the WebSocket-open snapshot was built with an empty
  recipient and therefore omitted secrets.
