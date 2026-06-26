# Free-for-all is a distinct Play format

**Free-for-all** is a first-class **Play format** alongside **Teams** — not a degenerate
case of one-Player Teams. The Host picks the format during Configuration (frozen at roster
lock); it applies to **Online games**, **Local games**, and **Shared device** play.

In **Teams**, each client is Describer, guesser (active Team only), or watcher during a
Turn. In **Free-for-all** there is no watcher: every non-Describer is a guesser. Per-recipient
event scoping (ADR 0002) must key off Play format — guesser-scoped payloads go to all
non-Describers, not only the active Team's non-Describer members.

**Score** is per **Player**, not per Team. On **Got it** the active **Describer** names
which **Guesser** was correct; the Describer receives +2 and the credited Guesser receives
+1 — motivating both sides, unlike **Teams** where no individual attribution is needed, and
avoiding perpetual ties in two-Player games (where symmetric +1/+1 would always split each
Entry evenly). Round-boundary rotation carries the next-**Player**
pointer forward across Rounds, matching the Teams carry-over rule (issue 06). Round 2 Drawing
follows the same expanded guesser rule — all non-Describers guess verbally at the canvas.

We rejected modeling FFA as N solo Teams because it would overload **Team** (defined as ≥
two Players), leak team-shaped invariants into the lobby and scoreboard, and still require
a parallel rule for guessing scope.

## Consequences

- Lobby team UI and team-count settings are hidden in Free-for-all; switching format before
  roster lock clears incompatible state with confirmation.
- Minimum roster to start: two Players (FFA) vs every Team having ≥ two Players (Teams).
- Implementation must branch on Play format for turn ownership, scoring, event recipients,
  and scoreboard — not only for lobby layout.
- **Got it** in Free-for-all requires Describer-side Guesser attribution (+2 to Describer,
  +1 to chosen Guesser); **Teams** keeps undifferentiated Team scoring with no picker.
