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

- [x] **Entries remaining in the Hat** is visible at all times during Play, to Describer and
      Guessers alike (a count is non-secret; do not reveal the Entries themselves — ADR 0002).
      The location of this information pill or widget stays the same across all rounds up until
      game is over. — `HatCountPill` (fixed top-center) is mounted once in `PlayView`, so it
      overlays every Play sub-route (awaiting-start, handoff splash, active Turn, recap,
      intermission) and unmounts only at Finished.
- [x] Audit each Play state (ready splash, active Turn as Describer, active Turn as Guesser,
      Turn recap, scoreboard intermission) and list what additional info each could show —
      candidates: Round number & mode, Turn time remaining, current Describer/Team, Entries
      guessed this Turn/Round, whose Turn is next — see the audit table below.
- [x] Add the high-value items from that audit; keep the active-Turn view uncluttered — added
      the persistent Hat pill everywhere, a Round + mode pill on the Describer view (Guessers
      already had it in their banner), a Round + mode line on the Turn recap, and the upcoming
      Round's mode on the intermission ("Next up: …"). One pill per addition; no dense controls.
- [x] Nothing added leaks Secret Entry text or Describer-private data to the wrong audience
      (ADR 0002) — everything added is public data already on `view` (Hat *count*, Round, mode,
      current Describer/Team); no Entry text is surfaced.
- [x] Consistent between Online and Local games where the data applies — the UI is shared React
      reading `view.hatSize` / `view.round` / `view.round2Mode`, which are authoritative in both
      the Go snapshot (`len(g.Hat)`) and the TS `GameView`. No engine changes were needed.
- [x] Counts stay correct across Penalty hold, Round refill, and (per [69]) Easy-mode immediate
      re-entry — the pill renders `view.hatSize`, which both engines already keep correct through
      Penalty hold, Round refill, and Easy discard; this slice adds no counting logic.

## Audit (per Play state)

| Play state | Already showed | Added this slice |
|---|---|---|
| Ready / awaiting-start | round+mode pill, rule hint, score strip | Hat pill (global) |
| Handoff splash | neutral pass-device prompt | Hat pill (global) |
| Active Turn — Describer | role, penalty badge, turn score, timer, entry, rule hint | Hat pill; round+mode pill |
| Active Turn — Guesser | banner (round+mode), timer, who describes, turn score, scores | Hat pill (global) |
| Turn recap | per-word rows, running score, words-back, next | Hat pill; round+mode label |
| Intermission | scoreboard, countdown, all-back line | Hat pill; next-round mode |

**Deferred (would need data work, out of scope for this slice):**

- **Whose Turn is next** — rotation state (`TeamOrder`/`MemberOrder`, pointers) lives only
  server-side and is never serialized; surfacing it means new wire fields + TS-engine work
  touching the frozen rotation invariants (ADR 0015).
- **Entries guessed this Round** — not tracked in either engine (only guessed-this-Turn exists).

## Relationships

- The Hat count is a hard dependency for making [75](75-carry-remaining-time-into-next-round.md)
  understandable to players.
- Consider surfacing via the shared info panel from
  [72](72-surface-settings-and-roster-in-play.md); guessed-Entry list is [73](73-show-guessed-entries-during-round.md).
