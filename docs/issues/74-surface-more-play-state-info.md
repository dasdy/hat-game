# 74 — Surface more Play-state info to Players (Hat count, etc.)

## Context

During Play, both Describers and Guessers work with limited on-screen context. A recurring ask
is the **number of Entries left in the Hat** — it should be visible at all times so players can
pace themselves (and it's essential context for the fairer turn flow in
[75](75-carry-remaining-time-into-next-round.md)). More broadly, we haven't audited each Play
state for what info could usefully be shown.

## Problem

Players can't tell how close the Hat is to empty, how far along the Round is, or other
at-a-glance state. Information the engine already tracks isn't surfaced.

## Acceptance criteria

- [ ] **Entries remaining in the Hat** is visible at all times during Play, to Describer and
      Guessers alike (a count is non-secret; do not reveal the Entries themselves — ADR 0002).
      The location of this information pill or widget stays the same across all rounds up until
      game is over.
- [ ] Audit each Play state (ready splash, active Turn as Describer, active Turn as Guesser,
      Turn recap, scoreboard intermission) and list what additional info each could show —
      candidates: Round number & mode, Turn time remaining, current Describer/Team, Entries
      guessed this Turn/Round, whose Turn is next
- [ ] Add the high-value items from that audit; keep the active-Turn view uncluttered
- [ ] Nothing added leaks Secret Entry text or Describer-private data to the wrong audience
      (ADR 0002)
- [ ] Consistent between Online and Local games where the data applies
- [ ] Counts stay correct across Penalty hold, Round refill, and (per [69]) Easy-mode immediate
      re-entry

## Relationships

- The Hat count is a hard dependency for making [75](75-carry-remaining-time-into-next-round.md)
  understandable to players.
- Consider surfacing via the shared info panel from
  [72](72-surface-settings-and-roster-in-play.md); guessed-Entry list is [73](73-show-guessed-entries-during-round.md).
