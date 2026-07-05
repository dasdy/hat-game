# 72 — Surface Game settings and roster during Play

## Context

Game settings (Entries per player, Turn length, Team count, Round 2 mode, and new modes from
[69](69-penalty-modes-easy-hard.md)) and the roster (Players, Teams) are chosen in the lobby
and then disappear from view once Play starts. There's no way to check "how long are Turns?",
"who's on which Team?", or "what mode are we in?" mid-Game.

## Problem

Once the Game leaves Configuration, all of that context is invisible. Players forget the Turn
length, can't recall Team makeup, and can't confirm which Round 2 mode / penalty mode is
active — with no non-intrusive way to look it up.

## Acceptance criteria

- [x] During Play (and other post-Configuration Stages) Players can view, on demand, the frozen
      Game settings and the full roster (Players grouped by Team, or the FFA Player list)
      — `GameInfoDrawer` mounted in `PlayView`, covering every Play sub-state (awaiting-start,
      in-progress, recap, intermission). Surfacing it in Submission/Finished is a trivial follow-up.
- [x] Non-distracting: tucked behind a tap (e.g. an info panel / sheet / drawer), not always
      on screen; does not obscure the active Turn — a corner icon opens a right-side drawer;
      nothing renders until tapped.
- [x] Read-only — settings are frozen after roster lock (issue 08); this surface never edits them
- [x] Respects privacy invariants: shows settings and nicknames/Teams only, never Secret Entry
      text or Describer-private data (ADR 0002)
- [x] Works in both Online and Local games; on a Shared device it shows the shared roster
- [x] i18n per ADR 0004 / CONTEXT.md — new `flow.play.info.*` block in `en` + `uk`, reusing the
      lobby's setting labels

## Relationships

- Natural home for the live Play info in [74](74-surface-more-play-state-info.md) (Hat count,
  etc.) and possibly the guessed-Entries list in [73](73-show-guessed-entries-during-round.md) —
  consider one shared info surface rather than three separate ones.
- Reflects the new penalty mode from [69](69-penalty-modes-easy-hard.md).
