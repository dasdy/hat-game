# 06 — Cycles, scoring & finish

## What to build

Extend the single-Cycle loop into the full three-Cycle game with scoring and an end state.
When the Hat empties mid-Turn, the Turn ends immediately (leftover time discarded) and the
Cycle is complete. After a short scoreboard intermission the next Cycle **auto-advances**
(the Host does not gate pacing): the Hat is refilled with the same Entries and play resumes
with the **next** Team in rotation, carrying the Team and Describer pointers forward so Turn
counts even out across Cycles (CONTEXT / cycle-boundary rule).

The three Cycles apply escalating rules — Cycle 1 Alias (built in 05), Cycle 2 Charades
(act it out, no talking), Cycle 3 one word only. Rules are honor-system: the app shows the
active rule but enforces nothing about speech or gesture (ADR 0003). Cycle 2 is Charades
only; skribbl-style drawing is out of scope.

Scoring is cumulative across all three Cycles (1 point per guessed Entry). After Cycle 3 the
Game enters Finished: the team with the highest cumulative Score wins, and the final
scoreboard also shows each Team's per-Cycle subtotals. Ties are shown as co-winners.

The demoable behavior: play straight through all three Cycles, watch the intermission
scoreboard auto-advance, and land on a Finished screen declaring the winner with per-Cycle
breakdown.

## Acceptance criteria

- [ ] Emptying the Hat ends the current Turn immediately (leftover time discarded) and completes the Cycle
- [ ] The next Cycle auto-advances after a timed intermission scoreboard, with no Host action required
- [ ] On Cycle start the Hat is refilled with the same Entries and play resumes at the next Team in rotation, carrying Team + Describer pointers forward
- [ ] Cycle 2 (Charades) and Cycle 3 (one word) display their rule to the Describer; no rule is mechanically enforced
- [ ] Score is cumulative across Cycles; after Cycle 3 the Game is Finished
- [ ] The Finished scoreboard shows the cumulative winner (co-winners on a tie) and per-Cycle subtotals per Team
- [ ] Tests cover Hat-empty cycle transition, pointer carry-over, auto-advance through all three Cycles, and cumulative/per-Cycle scoring

## Blocked by

- 05 — Single-turn play loop (Cycle 1, Alias)
