# Drawing-round canvas: live stroke relay, per-Entry buffer, outside the event log

Round 2 is Host-configurable as **Charades** or **Drawing** (the default since 2026-11; it was
Charades when this ADR was written), a skribbl-style
shared canvas. Drawing reuses the existing Turn loop, with verbal guessing, the Describer
tapping **Got it**, and the same scoring; only the way the Entry is conveyed changes.
Everyone in the Game sees the live canvas, and only the Describer draws.

Draw strokes are high-frequency and ephemeral. The server relays them from the Describer to
all clients in real time, but they are not part of the sequenced domain event log (ADR 0002):
they do not advance `Game.EventSeq` and are not replayed through the gap-detection path.
Stroke envelopes may still stamp the current high-water `seq` for ordering against domain
events. Instead the server holds a per-Entry stroke buffer for the current in-hand Entry
only. A reconnecting client receives that buffer in its scoped full snapshot and can rebuild
the canvas. The server wipes the buffer whenever the in-hand Entry changes or leaves play
(`ClearStrokes` on draw, recap entry, awaiting Start, and Finish), including Easy discard
redraws. Live relay resumes after reconnect as normal.

Drawing rules are honor-system (ADR 0003). The app shows "Draw, no letters or numbers" to
the Describer, and the server does not inspect strokes.

## Considered options

**Ephemeral relay only, with no server buffer.** A simpler memory profile, but a client
reconnecting mid-Entry gets a blank canvas. That is acceptable for Charades-like
ephemerality, and we rejected it because a partial drawing is more valuable to restore than
a missed gesture.

**Strokes in the sequenced event log.** This gives natural ordering and gap recovery. We
rejected it because stroke volume would bloat the log and force resync machinery onto
drawing traffic that is not domain state.

## Consequences

- Canvas sync is a parallel channel on the existing WebSocket, not a new transport.
- Gap detection (ADR 0002) applies to domain events only. Stroke continuity on reconnect
  depends on the per-Entry buffer in the snapshot.
- Stroke flood protection is implemented (issue 12). A per-Game point-rate token bucket
  throttles sustained sampling, and min-distance compression drops sub-ε samples on ingest
  (issue 36, always on). A stroke-count cap and a total-point cap also bound the per-Entry
  buffer (issue 61). The server drops over-cap input silently, which keeps the canvas a
  best-effort channel with no error code.
- Stroke `color` and `width` are wire params, not drawing content, so bounding them does not
  breach the honor-system rule (ADR 0003). The server normalizes a malformed `color` to black
  and clamps `width` to a sane range before relaying, so one client cannot corrupt or flood
  another client's canvas renderer (issue 61). It still never inspects *what* is drawn.
