# 73 — Show correctly guessed Entries during the Round

## Context

When an Entry is guessed (**Got it**), it leaves the Hat and its text is currently only
revisited in the Turn recap (online). Players enjoy seeing the running list of what's already
been guessed this Turn — it's satisfying and helps everyone follow along.

## Problem

There's no live view of the Entries guessed so far. Guessers and watchers lose track of what's
been covered, and the reveal that already happens in play isn't retained anywhere visible.

## Acceptance criteria

- [ ] Players can see the list of Entries correctly guessed during the current Turn
- [ ] Privacy: only Entries that have already been **revealed by being guessed** appear —
      never Entries still in the Hat, in-hand, or in Penalty hold (ADR 0002). A guessed Entry
      is no longer secret, so showing its text is safe
- [ ] Non-distracting placement (fits the info surface from
      [72](72-surface-settings-and-roster-in-play.md) or a small "guessed" list near the Turn UI)
- [ ] Shown to the relevant audience — at minimum Guessers/watchers; Describer sees it
      too without leaking upcoming Entries; need to design so it's obvious and not distracting from main word
- [ ] Works in both Online and Local games
- [ ] Resets appropriately at Turn boundaries (Hat refills next Round — CLAUDE.md)

## Relationships

- Pairs with [74](74-surface-more-play-state-info.md) (Hat count and other live Play state) and
  [72](72-surface-settings-and-roster-in-play.md) (shared info surface).
