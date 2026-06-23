# Honor-system rule enforcement; Charades-only cycle 2, skribbl deferred

Voice and video happen outside the app (the app only provides the timer and shared state),
so the server cannot hear speech or see gestures and therefore enforces none of the
per-cycle rules. It displays the active rule prominently to the Describer and a reminder
to guessers — Cycle 1 "describe with words", Cycle 2 "act it out, no talking", Cycle 3
"one word only" — and trusts players to follow them. Cycle 2 is Charades only for v1; the
skribbl.io shared-canvas drawing mode is explicitly deferred.

We record this so the lack of enforcement and the single cycle-2 mode read as deliberate
scope decisions, not omissions to be "fixed".

## Consequences

- No audio/gesture validation will ever be added while voice stays out-of-app; the rule
  text is the entire enforcement surface.
- The design leaves room for skribbl-style drawing as a future alternative cycle-2 variant
  (a real-time shared canvas), without committing to it now.
