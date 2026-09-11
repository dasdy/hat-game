# 77 — Downtime activity for watching teams

## Context

In Teams play (ADR 0008), only the active guessing Team calls out answers during a Turn.
Everyone else watches. We just corrected the copy so watchers are no longer told to "call out
the answers" (they now get a watch headline instead). Watching an opposing Team's Turn is still
dead time: several minutes per Turn where non-guessing Players have nothing to do.

Give watching Players an optional light activity to fill that downtime. It must not distract
from or interfere with the real game.

> Only relevant to Teams format. In Free-for-all every non-Describer already guesses
> (ADR 0008), so there is no watching audience to entertain.

## Problem

Watchers are idle for the whole of every other Team's Turn. There is no engagement, and the
current watch UI is purely passive ("{{describer}} is describing" plus a watch subline).

## Design questions (resolve before building)

- **What activity?** Weigh a solo, low-stakes filler (for example a tap or reaction game, or a
  tiny puzzle) against something themed to Hat (for example privately guess along and
  self-score, or predict the Team's Turn score). Prefer something that adds to the party feel,
  not a generic arcade game.
- **Solo or shared?** Per-watcher solo (no sync, simplest) versus a shared side-game across all
  watchers (needs sync and new events). Strongly prefer solo and unsynced for the first slice.
- **Local and Online parity.** A purely client-side solo activity can ship in both engines with
  no protocol changes. Anything shared or scored across Players pulls in the wire contract and
  the server clock, which is much larger. Scope the first slice to client-only.

## Acceptance criteria

- [ ] Watching Players (Teams mode, not the active Team, not the Describer) can opt into a light
      downtime activity during another Team's Turn
- [ ] Purely optional and non-intrusive. Never blocks or obscures the live Turn view. A
      watcher can ignore it and just watch
- [ ] Interruptible: the activity yields immediately when the Turn ends and the watcher
      moves to the scoreboard intermission or their own Team's Turn. No lost-progress
      prompts, no blocking modals
- [ ] Never interacts with secret game state. No access to Entry text, Hat contents, or the
      described word (ADR 0002). The activity is independent of the real game
- [ ] Not shown to the Describer or the active guessing Team (they are occupied with the real Turn)
- [ ] Shared-device aware (ADR 0007): behaves sensibly when one client seats multiple Players,
      including a mix of active and watching seats. Do not surface it on a client whose Active
      Player is describing or guessing
- [ ] First slice is client-only (no new protocol events, no server clock involvement) so it
      lands in both Online and Local with no engine divergence
- [ ] i18n via `web/src/i18n/` for all new copy (ADR 0004)

## Out of scope (possible follow-ups)

- Shared or multiplayer side-games, cross-watcher leaderboards, or anything persisted. Those need
  new protocol events and server ownership and should be their own slice.

## Relationships

- Follows the watcher copy fix in `GuesserHeadlines.tsx` (watchers no longer told to call out).
- Related to [72](72-surface-settings-and-roster-in-play.md) and
  [74](74-surface-more-play-state-info.md). The watcher's Play surface is where this would live.
