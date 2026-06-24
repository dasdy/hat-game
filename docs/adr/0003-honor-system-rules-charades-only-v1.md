# Honor-system rule enforcement; round modes

Voice and video happen outside the app (the app only provides the timer and shared state),
so the server cannot hear speech or see gestures and therefore enforces none of the
per-round rules. It displays the active rule prominently to the Describer and a reminder
to guessers — Round 1 Alias ("describe with words, not the entry"), Round 2 Charades
("act it out, no talking") or Drawing ("draw — no letters or numbers"), Round 3 one-word
Alias ("one word only") — and trusts players to follow them. The server does not inspect
canvas strokes for letters or numbers.

We record this so the lack of mechanical enforcement reads as a deliberate scope decision,
not an omission to be "fixed".

## Consequences

- No audio/gesture/stroke validation will be added while voice stays out-of-app; the rule
  text is the entire enforcement surface.
- Round 2 mode (Charades vs Drawing) is Host-configurable in the lobby (default Charades)
  for **Online games**; canvas sync is recorded in ADR 0005.
- **Local games** (ADR 0006) ship Round 2 as Charades-only in v1 — no Drawing mode and no
  canvas sync. A single shared screen makes Drawing redundant; revisit if local play later
  supports a separate viewer display.
