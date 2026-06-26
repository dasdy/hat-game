# 06 — Rounds, scoring & finish

## What to build

Extend the single-Round loop into the full three-Round game with scoring and an end state.
When the Hat empties mid-Turn, the Turn ends immediately (leftover time discarded) and the
Round is complete. After a short scoreboard intermission the next Round **auto-advances**
(the Host does not gate pacing): the Hat is refilled with the same Entries and play resumes
with the **next** Team in rotation, carrying the Team and Describer pointers forward so Turn
counts even out across Rounds (CONTEXT / round-boundary rule).

The three Rounds apply escalating rules — Round 1 Alias (built in 05), Round 2 Charades
(act it out, no talking) or drawing (shared canvas, no words), Round 3 one-word Alias
(alias mode, single word per clue). Rules are honor-system: the app shows the active rule
but enforces nothing about speech or gesture (ADR 0003).

Scoring is cumulative across all three Rounds (1 point per guessed Entry). After Round 3 the
Game enters Finished: the team with the highest cumulative Score wins, and the final
scoreboard also shows each Team's per-Round subtotals. Ties are shown as co-winners.

The demoable behavior: play straight through all three Rounds, watch the intermission
scoreboard auto-advance, and land on a Finished screen declaring the winner with per-Round
breakdown.

## Acceptance criteria

- [x] Emptying the Hat ends the current Turn immediately (leftover time discarded) and completes the Round
- [x] The next Round auto-advances after a timed intermission scoreboard, with no Host action required
- [x] On Round start the Hat is refilled with the same Entries and play resumes at the next Team in rotation, carrying Team + Describer pointers forward
- [x] Round 2 displays the active rule to the Describer (Charades path only at this slice —
  Drawing UI and canvas land in issue 11); Round 3 (one-word Alias) displays its rule; no
  rule is mechanically enforced
- [x] Score is cumulative across Rounds; after Round 3 the Game is Finished
- [x] The Finished scoreboard shows the cumulative winner (co-winners on a tie) and per-Round subtotals per Team
- [x] Tests cover Hat-empty round transition, pointer carry-over, auto-advance through all three Rounds, and cumulative/per-Round scoring

## Progress

**Complete.** Merged in PR #3. Round boundaries and intermission auto-advance in
`server/game.go` (`startNextRound`, `AdvanceIntermissions`) and `server/turnclock.go`.
Round rules shown via `roundRuleKeys` in `web/src/game/PlayView.tsx`; finished scoreboard in
`web/src/game/FinishedView.tsx`. Tests: `TestRoundEndAutoAdvancesToNextTeam`,
`TestRoundIntermissionDoesNotExpireTurn`, `TestPlayThroughAllRoundsFinishes`,
`TestFinishedScoreboardShowsCoWinnersOnTie`, `TestWSPlaysThroughRoundsToFinished`,
`connection.test.ts`.

## Blocked by

- 05 — Single-turn play loop (Round 1, Alias)
