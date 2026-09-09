# Honor-system rule enforcement; round modes

Voice and video happen outside the app, which only provides the timer and shared state.
The server cannot hear speech or see gestures, so it enforces none of the per-round rules.
It displays the active rule prominently to the Describer and a reminder to guessers, then
trusts players to follow it. Round 1 is Alias ("describe with words, not the entry"),
Round 2 is Charades ("act it out, no talking") or Drawing ("draw, no letters or numbers"),
and Round 3 is one-word Alias ("one word only"). The server does not inspect canvas strokes
for letters or numbers.

We record this so the lack of mechanical enforcement reads as a deliberate scope decision
rather than an omission to be "fixed".

## Consequences

- No audio, gesture, or stroke validation will be added while voice stays out of the app.
  The rule text is the whole of the enforcement.
- Round 2 mode (Charades or Drawing) is Host-configurable in the lobby, defaulting to
  Charades, for **Online games**. ADR 0005 records canvas sync.
- **Local games** (ADR 0006) ship Round 2 as Charades-only in v1, with no Drawing mode and
  no canvas sync. A single shared screen makes Drawing redundant. Revisit if local play
  later supports a separate viewer display.
