# 17 — Free-for-all: Online Play

## What to build

Extend the Online play loop (issues 05, 06, 11) for the **Free-for-all** Play format
(ADR 0008). **Turn** ownership is per **Player** (round-robin), not per **Team**. During a
Turn every non-Describer is a guesser — there is no watcher role. Guesser-scoped events
(including Drawing canvas strokes per ADR 0005) reach all non-Describers; Describer-scoped
events (secret **Entry** text) reach only the active Describer.

**Got it** credits +2 to the active **Describer** and +1 to the **Guesser** they credit
as having guessed correctly — the Describer picks the Guesser before confirming (unlike
**Teams**, where the active Team scores with no individual attribution). The Describer
bonus avoids perpetual ties in two-Player games. With only one other Player seated, the
picker may default to that sole Guesser. The intermission and
Finished scoreboards rank **Players** with per-Round subtotals; ties are co-winners. Round-boundary behavior matches issue 06: Hat refills, auto-advance after
intermission, next Round resumes at the **next Player** in rotation with the Player pointer
carried forward.

**Shared device** (issue 10): Play Handoff is unchanged — only the active Describer
activates on the ready splash before secrets flow. Seated non-Active Players on that client
during someone else's Turn see guesser-appropriate UI (or a passive shout-your-guesses
screen).

The demoable behavior: three remote Players play Free-for-all through Round 1 — each takes
a Turn as Describer, the other two guess, the Describer taps **Got it** and picks who got
it, the Describer gains two points and the credited Guesser gains one, and no client
receives Entry text
unless they are the active Describer.

## Acceptance criteria

- [x] **Free-for-all** Games use Player round-robin **Turn** order
- [x] All non-Describers receive guesser-scoped events; no watcher-scoped path in FFA
- [x] Secret **Entry** text reaches only the active Describer (ADR 0002 invariant holds)
- [x] **Got it** requires the Describer to credit one Guesser; +2 to Describer and +1 to credited Guesser
- [x] With a single eligible Guesser, attribution defaults without extra friction
- [x] Intermission and Finished scoreboards show Player rankings with per-Round subtotals; ties as co-winners
- [x] Round-boundary: Hat refills, auto-advance, resume at next Player in rotation with pointer carry-over
- [x] Round 2 Drawing: all non-Describers guess verbally; canvas sync unchanged (ADR 0005)
- [x] Timeout returns in-hand Entry to Hat and passes Turn to next Player (no steal)
- [x] **Shared device**: Describer Handoff on ready splash; non-Active seated Players are guessers during others' Turns
- [x] **Teams** Play format behavior is unchanged (regression)
- [x] Tests cover guesser scoping, Describer-only Entry delivery, asymmetric Player scoring on attributed **Got it** (+2/+1), rotation, round-boundary carry-over, and Teams regression

## Blocked by

- 05 — Single-turn play loop (Round 1, Alias)
- 06 — Rounds, scoring & finish
- 16 — Free-for-all: Configuration & lobby

## Notes

- Drawing Round UI (issue 11) and v2 canvas tools (issue 12) inherit the expanded guesser
  set automatically once this slice lands; no separate Drawing exception for FFA.
- Implemented alongside issue 16 (PR for the FFA Configuration slice): without the online play
  loop, the lobby could lock and start an FFA roster into a dead Game (no Describer ever armed),
  so the play loop landed in the same change.
- Round 2 Drawing for FFA is covered by `TestFFADrawingStrokeRelayFanOut` in
  `server/ws_drawing_test.go` — stroke relay is format-agnostic and fans out to all
  non-Describer connections.
- The rotation is generalized rather than special-cased: `Game.TeamOrder`/`Scores` hold one unit
  per Team (Teams) or one per Player (FFA, where each unit ID is a Player ID), so the existing
  Turn/Round/scoreboard machinery drives both formats.
