# 69 — Penalty modes: Easy (default, no penalty) vs Hard

## Context

Today a **Penalty** always deducts −1 and sends the Entry to **Penalty hold** with re-entry
draw restrictions (ADR 0009). Casual groups don't want the point deduction, and they want
"discard" to be frictionless — if you can't or don't want to describe an Entry, it should go
straight back into the Hat and be immediately redrawable, even by the same Describer this Turn.

## Problem

There is no way to play without penalties. The penalty rules add scorekeeping and hold/draw
complexity that many groups don't want, and the current "discard = penalty" coupling means a
mistaken/unwanted Entry can't simply be put back and possibly drawn again.

## Proposed setting

A Game setting chosen in Configuration (Host, frozen at roster lock like other settings, issue
08), added to the settings wire shape in `web/src/game/protocol.ts` and server config
(`server/config.go`) with bounds validation:

| Mode           | Penalty points | Discard behavior                                                        |
| -------------- | -------------- | ----------------------------------------------------------------------- |
| **Easy** (default) | none       | Entry returns to the Hat **immediately**, no draw restriction — it may be drawn again this Turn (you can get the same Entry twice) |
| **Hard**       | −1 per Penalty | Current behavior: Entry to **Penalty hold** until Turn closes, then re-enters with ADR 0009 draw restrictions |

## Acceptance criteria

- [x] New Game setting (e.g. `penaltyMode: 'easy' | 'hard'`) with **Easy** as the default;
      Host-settable in the lobby, frozen at roster lock, validated server-side
- [x] **Easy**: the Penalty/discard action deducts 0 and returns the Entry to the Hat
      immediately with no draw restriction (redrawable this Turn, including the same Entry twice)
- [x] **Hard**: unchanged −1 + Penalty hold + ADR 0009 draw restrictions
- [x] Implemented in **both** engines (Go online + TS local) with parity
- [x] Setting is visible/adjustable in the lobby UI (`LobbyHostSettings.tsx`) via a new
      `PenaltyModeControl`; in-game the mode surfaces through the Describer's Discard/Penalty
      button, the discard/penalty badge, and the recap outcome controls. (The read-only
      settings-in-Play panel remains issue [72](72-surface-settings-and-roster-in-play.md).)
- [x] UI copy makes the mode obvious (button reads "Discard" in Easy vs "Penalty −1" in Hard);
      Ukrainian per CONTEXT.md (Discard → «Пропустити»)
- [x] Tests: Easy immediate re-entry + no deduction + same-Entry-redraw possible; Hard unchanged
      (Go `play_penalty_easy_test.go`; TS `localEngine.test.ts` "easy penalty mode" block)
- [x] Docs: added **ADR 0014** (Easy default / Hard) amending **ADR 0009** — Easy removes the −1,
      the Penalty hold, and the draw restrictions; recorded that "penalty always deducts + holds"
      is no longer the default. Updated CONTEXT.md ("Penalty", "Penalty hold", "Turn", "Hat", plus
      new "Penalty mode" / Ukrainian "Пропустити") and CLAUDE.md so the behavior reads as
      penalty-mode-dependent with **Easy** as default

## Relationships

- Changes Hat-exhaustion dynamics for [75](75-carry-remaining-time-into-next-round.md): with
  Easy mode there is no Penalty hold, so held Entries can't block emptying the Hat — a mistakenly
  discarded Entry just comes back and, if guessed, lets the Turn continue toward exhaustion.
- Related to [67](67-neutral-outcome-correction.md) (neutralizing a misclicked outcome).
