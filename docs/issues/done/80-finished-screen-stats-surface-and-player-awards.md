# 80 — Finished-screen stats surface and per-Player awards

## Context

The Finished screen shows Scores and per-Round subtotals but has no room for the playful,
end-of-game texture that makes a party game land: "best Describer," "kept losing the word,"
and similar callouts. Before we can compute per-Entry stats ([79](79-entry-guessing-telemetry-and-finish-stats.md)),
we need a **place to show them** — a stats/awards surface on the Finished screen with a widget
system callouts can slot into, plus a way to preview it during development without playing a
whole Game.

This slice is the **prerequisite** for [79](79-entry-guessing-telemetry-and-finish-stats.md):
it builds the surface and seeds it with the stats we *already* have (per-Player Play data),
and [79](79-entry-guessing-telemetry-and-finish-stats.md) adds Entry-timing widgets into it.

## Problem

- There is no container on the Finished screen for stat/award callouts, so any fun stat has
  nowhere to render.
- Per-Player texture the engines could already surface (who described most effectively, who
  most often ran the clock out on the word in hand) is not computed or shown.
- The end screen can only be reached by playing a full Game, so the stats layout is painful to
  iterate on.

## Design notes / constraints

- **A widget surface, not one-off markup.** Build a small "awards / stats" section on the
  Finished screen that renders a list of callout widgets (icon + label + Player/value). New
  stats — including [79](79-entry-guessing-telemetry-and-finish-stats.md)'s Entry stats — are
  added by contributing a widget/entry to a typed stats payload, not by editing layout each
  time. Keep it uncluttered; the Scoreboard/winner remains the focal point.
- **Per-Player awards to seed it.** Compute from data the engines already track during Play:
  - **Best Describer** — the Player who, as **Describer**, got the most Entries guessed
    (consider normalizing per Turn described so it's not just "described most often").
  - **Kept losing the word** — the Player who, as **Describer**, most often had the in-hand
    Entry **return to the Hat on the Turn timer expiring** (there is *no* skip/dismiss —
    CLAUDE.md; this is the honest reading of "dismissed the most words"). Optionally also count
    **Penalty** marks as a separate award.
  - Reframe any "dismiss" language into these real outcomes; do not imply a skip action exists.
- **Format-aware (ADR 0008).** In **Teams**, the Describer role rotates within the active Team;
  in **Free-for-all**, each Player is the Describer for their own Turn. Per-Player Describer
  stats work in both formats (they key off the Player who described, not the scoring unit).
  Awards read on Player identity, not Team.
- **Clock owner / confirmed outcomes.** Same rules as [79](79-entry-guessing-telemetry-and-finish-stats.md):
  Online timing/outcomes come from the **server** and reflect **confirmed Turn-recap** results
  (ADR 0002, 0010); Local is measured by the **client engine** (ADR 0006). Do not double-count
  provisional live outcomes that recap later corrects.
- **Both engines.** The stats payload and the Finished surface exist in both the Go (Online) and
  TypeScript (Local) engines and agree where the data applies. `web/src/game/protocol.ts` is the
  shared contract — the payload is a new addition to it.
- **Secrecy (ADR 0002, 0012).** Per-Player awards do not require Entry text, so nothing secret
  is exposed. Only assemble/show at the **Finished** Stage; never log Entry text.
- **Dev demo (relates to [78](78-developer-mode-for-game-modeling.md)).** Provide a way to open
  the Finished screen populated with representative stats **without playing a full Game** — the
  natural home is developer mode ([78](78-developer-mode-for-game-modeling.md) already floats a
  "jump to Finished" control). Demo data must be clearly fake and dev-gated, never reachable by
  real players (same gating boundary as 78).

## Acceptance criteria

- [x] The Finished screen has a stats/awards surface that renders a list of callout widgets from
      a typed payload; adding a stat means contributing to the payload, not re-authoring layout
- [x] Per-Player awards computed and shown: **Best Describer** and **Kept losing the word**
      (Entry returned to Hat on timer expiry while that Player described); optional Penalty-based
      award. Awards handle ties gracefully (co-winners, matching the Score tie behavior)
- [x] Awards work in both **Teams** and **Free-for-all** and read on Player identity (ADR 0008)
- [x] Online stats come from the server and reflect **confirmed Turn-recap** outcomes, not live
      provisional ones (ADR 0002, 0010); Local measured by the client engine (ADR 0006)
- [x] Stats payload is consistent between Online and Local games and is added to
      `web/src/game/protocol.ts`
- [x] A **dev-mode demo** opens the Finished screen with representative fake stats without
      playing a full Game; dev-gated and never reachable by real players (same boundary as
      [78](78-developer-mode-for-game-modeling.md))
- [x] No Secret Entry text is exposed or logged; per-Player awards need no Entry text (ADR 0002,
      0012)
- [x] Empty/degenerate cases handled: nobody described (impossible past Play), all-tie, a Player
      who never described, single-Turn games — no crash, sensible "—" fallbacks
- [x] i18n: award labels are translation **codes**/keys, not hardcoded strings (ADR 0004);
      Ukrainian follows the CONTEXT.md glossary (**Ведучий** for Describer, etc.)

## Relationships

- **Prerequisite for [79](79-entry-guessing-telemetry-and-finish-stats.md)** — that slice adds
  per-Entry timing widgets (fastest/slowest guess, most re-drawn, never-guessed) into *this*
  surface and payload.
- Builds on the same Play-state bookkeeping as [73](73-show-guessed-entries-during-round.md) /
  [74](74-surface-more-play-state-info.md).
- Dev demo leans on developer mode [78](78-developer-mode-for-game-modeling.md).
