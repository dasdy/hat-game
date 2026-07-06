# 75 — Carry remaining Turn time into the next Round on Hat exhaustion

## Context

A Round ends when the Hat is empty (CONTEXT.md "Round"). Today, if a Team empties the Hat
mid-Turn, the current Turn ends, the next Round refills the Hat, and play resumes with the
**next** rotation unit (CLAUDE.md "Round boundary") — so the Team that finished the Hat gets a
fresh full Turn nothing, and the _next_ Team starts Round 2 from a full clock. That's unfair:
the Team that cleared the Hat quickly effectively hands its leftover time to opponents.

## Problem

Emptying the Hat with time to spare shouldn't penalize you. The Round transition discards the
active Team's remaining Turn time and gives the next Round's opening Turn a full clock to a
different Team.

## Desired behavior

When the active rotation unit empties the Hat mid-Turn:

1. The current Round ends and the Hat refills for the next Round.
2. **The same rotation unit continues its Turn with the time it had left**, now under the next
   Round's rules. Example: Team A empties the Hat 15s into a 60s Turn → Round 2 starts and Team A
   describes for the remaining 45s of that same Turn.
3. Normal rotation resumes afterward (Team A's carried-over Turn ends by clock or by emptying
   the refilled Hat again, then play advances to the next unit).

Interaction with penalties:

- **Hard mode** ([69](69-penalty-modes-easy-hard.md)): Entries in **Penalty hold** aren't in the
  Hat, so a Team that penalized can't actually empty the Hat and won't trigger the early Round
  switch until the Turn closes and held Entries re-enter.
- **Easy mode** ([69](69-penalty-modes-easy-hard.md)): no Penalty hold — a discarded Entry
  immediately re-enters the Hat, so it can be redrawn and, once guessed, the Hat can still be
  emptied to trigger the carry-over.

## Acceptance criteria

- [x] Emptying the Hat mid-Turn advances to the next Round **and keeps the same rotation unit
      describing with the remaining Turn time**, under the new Round's rules
- [x] The clock is continuous across the boundary (no reset to full, no bonus time) — server
      owns the timer online (ADR 0002); local engine owns it (ADR 0006)
- [x] Handoff/ready-splash still happens where author/Describer privacy requires it, without
      resetting the remaining time
- [x] Correct behavior when the Hat empties on the **final** Round (Game finishes; no carry)
- [x] Interacts correctly with Penalty hold (Hard) — can't "empty" the Hat while Entries are held
- [x] Implemented in **both** engines with parity; Hat-count surfacing ([74]) makes the
      transition legible to players
- [x] Works the same way in FFA mode: describer keeps the remaining time in their turn
- [x] Switch between turns in this case shows a special message that tells users that the new round is
      planned, the same user is going to describe, and will explicitly tell how much time they have left for
      that round
- [x] Tests: mid-Turn exhaustion carries remaining time to next Round for the same unit;
      full-clock reset does **not** happen; final-Round exhaustion finishes the Game; Hard-mode
      held Entries block early switch
- [x] Docs: add a **new ADR** for the Hat-exhaustion carry-over (same unit keeps describing with
      its remaining time across the Round boundary; continuous server-owned clock, ADR 0002).
      Update CONTEXT.md ("Round", "Round boundary") and CLAUDE.md "Round boundary" — both currently
      document the opposite (Turn ends, next unit starts the next Round from a full clock)

## Relationships

- Depends conceptually on [69](69-penalty-modes-easy-hard.md) (penalty mode changes what
  "empty Hat" means) and [74](74-surface-more-play-state-info.md) (visible Hat count).
- Revisits the Round-boundary rule in CLAUDE.md and CONTEXT.md ("Round", "Round boundary") —
  update those docs and add/extend an ADR for the carry-over rule.
