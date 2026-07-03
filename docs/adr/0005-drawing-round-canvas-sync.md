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
- Stroke flood protection is implemented (issue 12): a per-Game point-rate token bucket
  throttles sustained sampling, and min-distance compression drops sub-ε samples on ingest
  (issue 36, always on). The per-Entry buffer is additionally bounded by a stroke-count and a
  total-point cap (issue 61); over-cap input is dropped silently, keeping the canvas a
  best-effort channel with no error code.
- Stroke `color` and `width` are wire params, not drawing content, so bounding them does not
  breach the honor-system rule (ADR 0003): the server normalizes a malformed `color` to black
  and clamps `width` to a sane range before relaying, so one client cannot corrupt or flood
  another client's canvas renderer (issue 61). It still never inspects *what* is drawn.
