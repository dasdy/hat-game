# Free-for-all is a distinct Play format

> **Round-boundary rotation amended by [ADR 0016](0016-carry-remaining-time-into-next-round.md).**
> Emptying the Hat mid-Turn (`hatEmpty`) on a non-final Round keeps the same unit and
> Describer with leftover time and no intermission. The "next-Player pointer carries
> forward" sentence below applies to the timeout / intermission path only.

**Free-for-all** is a first-class **Play format** alongside **Teams**, not a degenerate
case of one-Player Teams. The Host picks the format during Configuration, and it freezes at
roster lock. It applies to Online games, Local games, and Shared device play.

In Teams, each client is the Describer, a guesser on the active Team, or a watcher during a
Turn. In Free-for-all there are no watchers: every non-Describer is a guesser. Per-recipient
event scoping (ADR 0002) must therefore key off the Play format, sending guesser-scoped
payloads to all non-Describers rather than only to the active Team's non-Describer members.

**Score** is per Player, not per Team. On **Got it** the active Describer names which Guesser
was correct; the Describer receives +2 and the credited Guesser receives +1. This motivates
both sides, unlike Teams where no individual attribution is needed, and it avoids perpetual
ties in two-Player games, where a symmetric +1/+1 would always split each Entry evenly.
Round-boundary rotation carries the next-Player pointer forward across Rounds, matching the
Teams carry-over rule (issue 06). Round 2 Drawing follows the same expanded guesser rule: all
non-Describers guess verbally at the canvas.

We rejected modeling Free-for-all as N solo Teams. It would overload **Team**, defined as two
or more Players, leak team-shaped invariants into the lobby and scoreboard, and still require
a parallel rule for guessing scope.

## Consequences

- Lobby team UI and team-count settings are hidden in Free-for-all. Switching format before
  roster lock clears incompatible state, with confirmation.
- The minimum roster to start is two Players in Free-for-all, versus every Team having two or
  more Players in Teams.
- The implementation must branch on Play format for turn ownership, scoring, event recipients,
  and the scoreboard, not only for lobby layout.
- **Got it** in Free-for-all requires the Describer to attribute a Guesser, awarding +2 to the
  Describer and +1 to the chosen Guesser. Teams keeps undifferentiated Team scoring with no
  picker.
