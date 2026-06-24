# Drawing-round canvas: live stroke relay, per-Entry buffer, outside the event log

Round 2 is Host-configurable: **Charades** (default) or **Drawing** (skribbl-style shared
canvas). Drawing reuses the existing Turn loop — verbal guessing, Describer taps **Got it**,
same scoring — and only replaces the conveyance surface. Everyone in the Game sees the live
canvas; only the Describer draws.

Draw strokes are high-frequency and ephemeral. They are relayed Describer → server → all
clients in real time but are **not** part of the sequenced domain event log (ADR 0002): they
do not get sequence numbers and are not replayed through the gap-detection path. Instead,
the server holds a **per-Entry stroke buffer** for the current in-hand Entry only. A
reconnecting client receives that buffer in its scoped full snapshot and can rebuild the
canvas; the buffer is wiped when the Entry leaves play (**Got it**, Turn timeout, or Turn
end). Live relay resumes after reconnect as normal.

Drawing rules are honor-system (ADR 0003): the app shows "Draw — no letters or numbers" to
the Describer; the server does not inspect strokes.

## Considered options

**Ephemeral relay only (no server buffer):** simpler memory profile, but reconnecting
mid-Entry yields a blank canvas — acceptable for Charades-like ephemerality, rejected
because a partial drawing is more valuable to restore than a missed gesture.

**Strokes in the sequenced event log:** natural ordering and gap recovery, rejected
because stroke volume would bloat the log and force resync machinery on drawing traffic
that is not domain state.

## Consequences

- Canvas sync is a parallel channel on the existing WebSocket, not a new transport.
- Gap detection (ADR 0002) applies to domain events only; stroke continuity on reconnect
  depends on the per-Entry buffer in the snapshot.
- Stroke flood protection is explicitly deferred (see issue 12).
