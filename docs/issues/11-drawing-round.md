# 11 — Drawing round (Round 2 variant)

## What to build

Add **Drawing** as a Host-configurable alternative to Charades for Round 2. The three-Round
structure is unchanged: Alias → Round 2 variant → one-word Alias. Default Round 2 mode is
**Charades**; the Host may switch to **Drawing** in the lobby. The setting freezes at
roster lock with the other Game settings (issue 08).

Drawing reuses the Turn loop from issue 05: the Describer taps **Start** to begin the clock
and reveal the Entry (Describer-only); teammates guess verbally; the Describer taps **Got
it** to score (+1) and draw the next Entry; timeout returns the in-hand Entry to the Hat.
Watchers see the Turn but do not guess. Honor-system rule text only (ADR 0003, ADR 0005).

**Canvas (Drawing mode only, Round 2):**

- Activates on **Start** — blank canvas for everyone; only the Describer can draw.
- **Pen** with a fixed color palette and a single medium brush size.
- No eraser, fill bucket, or undo in v1 (deferred to issue 12).
- Everyone in the Game sees the live canvas (read-only for non-Describers).
- Canvas auto-clears when the Describer scores (**Got it**) or when the Turn ends (timeout
  or Hat-empty).
- Describer sees honor reminder: "Draw — no letters or numbers."

**Stroke sync (ADR 0005):**

- Strokes relay Describer → server → all clients in real time over the existing WebSocket.
- Strokes are **not** in the sequenced domain event log.
- Server buffers strokes for the current in-hand Entry; reconnect snapshot includes the
  buffer so the client can rebuild the canvas. Buffer wiped when the Entry leaves play.

The demoable behavior: Host selects Drawing in the lobby, plays through Round 2 — Describer
draws Entries on a shared live canvas, team guesses out loud, score ticks on **Got it**,
watchers see the drawing, canvas clears between Entries, and a reconnecting client mid-Entry
sees the canvas restored from the buffer.

## Acceptance criteria

- [ ] Host can set Round 2 mode to Charades (default) or Drawing in the lobby; frozen at roster lock
- [ ] Out-of-range values rejected server-side; setting propagates live to all clients
- [ ] Round 2 with Charades selected behaves as before (no canvas)
- [ ] Round 2 with Drawing selected: canvas activates on **Start**; only the Describer can send strokes
- [ ] Pen, fixed palette, single medium brush size; no eraser, fill, or undo controls
- [ ] All clients receive live stroke relay; Entry text remains Describer-only
- [ ] Honor reminder "Draw — no letters or numbers" shown to the Describer during Drawing Turns
- [ ] Verbal guessing + **Got it** scoring unchanged from other Rounds
- [ ] Canvas auto-clears on **Got it** and on Turn end (timeout / Hat-empty)
- [ ] Server buffers strokes for the in-hand Entry; buffer excluded from sequenced event log
- [ ] Reconnecting client mid-Entry receives stroke buffer in scoped snapshot and rebuilds canvas
- [ ] Buffer wiped when Entry leaves play (**Got it**, timeout, Turn end)
- [ ] Tests cover setting freeze, stroke relay fan-out, buffer lifecycle, reconnect replay, canvas clear, and Entry-secrecy invariant

## Blocked by

- 06 — Rounds, scoring & finish
- 08 — Host-configurable settings
- 02 — Reconnection & host transfer (snapshot path for stroke replay)
