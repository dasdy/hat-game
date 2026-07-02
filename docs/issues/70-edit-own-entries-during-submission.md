# 70 — Edit your own Entries during Submission

## Context

During the Submission Stage each Player writes N Entries. Once written, an Entry can't be
changed — but people make typos, change their minds, or duplicate something. The Hat isn't
sealed until the Host starts Play (partial seal, CLAUDE.md), so there's a clear window in which
edits are safe.

## Problem

No way to fix an Entry after entering it. A typo'd Entry stays in the Hat for the whole Game
(and shows to whoever draws it), with no recourse short of the author being present as
Describer.

## Acceptance criteria

- [ ] A Player can edit and/or delete their own not-yet-sealed Entries at any time until the
      Submission Stage ends (Host starts Play / roster→play transition)
- [ ] Editing respects the author-private invariant — a Player edits only their own Entries;
      Secret Entry text is never broadcast or logged (ADR 0002, 0012)
- [ ] Per-Player Submission progress / "all submitted" signal stays correct after edits
      (an edit doesn't falsely mark a Player done or not-done)
- [ ] After Play starts, Entries are immutable (Hat sealed) — no edit path
- [ ] Works in both Online (server-owned Entry store) and Local games
- [ ] Tests: edit updates the Entry; delete removes it; edits blocked once sealed; progress
      recomputed correctly

## Notes

- On a **Shared device** / Local game, edits are scoped to the **Active Player** (ADR 0007) —
  only the seated author may edit their Entries, via the normal Handoff flow.
- Consider whether editing a submitted Entry should re-open that Player's "done" state or keep
  them counted as submitted; keep it low-friction.
