# 84 — More Finished-screen award types

## Context

The Finished screen awards ([79](79-entry-guessing-telemetry-and-finish-stats.md),
[80](80-finished-screen-stats-surface-and-player-awards.md)) reserve **four slots** for
*player-subject* awards and `selectCallouts` spreads them across as many **distinct** Players as
possible, so the limelight isn't hogged by one strong Player. But there are only **four player-award
types** today (`bestDescriber`, `quickestDescriber`, `sharpestGuesser`, `hardestWorker`) — and
`sharpestGuesser` only fires in **Free-for-all**, so **Teams mode effectively has just three**. With
so few types, a dominant Player tends to win several and the "reward four different Players" goal is
rarely met.

Adding award types along **new dimensions** gives the selector distinct winners to choose from,
without touching the layout or the 4-slot cap.

## Problem

- Too few player-award types feed the four distinct-Player slots, so different Players rarely get
  celebrated.
- Nothing rewards **volume** (raw words landed, independent of the per-Turn ratio Best Describer uses).
- Nothing rewards a **Guesser's speed** in Free-for-all (Sharpest Guesser is count-only).
- Nothing gives limelight to a Player who mostly **fumbled** (Penalties / discards) — the dimension
  most likely to name a Player who otherwise never wins.

## Design notes / constraints

- **Three new player-subject award types**, contributed to the existing typed payload (no layout
  edits — issue 80's surface):
  - **Word Machine** — most Entries landed as Describer by **raw count** (Best Describer normalizes
    per Turn; this rewards sheer volume, often a different Player). Both formats.
  - **Lightning Guesser** — lowest **average** in-hand time across the Entries a Player guessed as
    **Guesser**. Free-for-all only (ADR 0008 attributes a Guesser only in FFA), omitted in Teams.
  - **Butterfingers** — most **fumbles**: Hard-mode **Penalties** or Easy-mode **discards**
    (a Game is one Penalty mode, frozen at roster lock — ADR 0014).
- **Both engines agree** (`server/telemetry.go` ↔ `web/src/local/engine/telemetry.ts`).
- **Confirmed-outcome discipline (ADR 0002, 0010).** Word Machine, Lightning Guesser, and Hard-mode
  Butterfingers all fold from the **CONFIRMED** Turn-recap log, so a recap correction adjusts them.
  Easy-mode discards leave **no** recap row (the server keeps no discard counter — the client folds
  `entryPenalized` for the HUD), so the Butterfingers fumble is credited **live at discard time**,
  keyed by the current Describer; discards are irreversible, so there's no correction to reconcile.
- **Cap unchanged.** `selectCallouts` keeps `PLAYER_AWARD_CAP = 4`; the new types just widen the pool
  of distinct winners. Butterfingers is appended last among player awards so positive awards get first
  pick per Player in the coverage pass.
- **Secrecy (ADR 0002, 0012).** All three are player-subject; no Entry text is exposed. Assemble/show
  only at the **Finished** Stage.
- **i18n (ADR 0004).** Labels are translation **codes** (`flow.finished.stats.<code>.label`) in en +
  uk; icons live in `StatCallouts.tsx` (emojis aren't translatable).

## Acceptance criteria

- [x] Three new player-subject award types (`wordMachine`, `lightningGuesser`, `butterfingers`)
      computed and shown, contributed to the typed payload (no layout re-authoring)
- [x] **Word Machine** = max raw Got count as Describer; **Lightning Guesser** = min average guess
      time as Guesser (FFA only, omitted in Teams); **Butterfingers** = max fumbles (Hard Penalties /
      Easy discards). All handle ties as co-winners
- [x] Awards work in the applicable formats and read on Player identity (ADR 0008)
- [x] Online stats come from the server and reflect **confirmed** Turn-recap outcomes where they fold
      from the log; Easy-mode Butterfingers is counted live at discard time (no recap row). Local
      mirrors both (ADR 0002, 0006, 0010)
- [x] Payload stays consistent between Online and Local; both engines produce identical callouts for
      the same play sequence
- [x] `selectCallouts` cap unchanged (4); the new types feed distinct-Player coverage. A dominant
      Player no longer starves others of a slot (covered by test)
- [x] Empty/degenerate cases: nobody fumbled → Butterfingers omitted; Teams → Lightning Guesser
      omitted; no crash
- [x] Dev demo (`fixtures.ts` / toybox `mockViews.ts`) shows the new awards without playing a full
      Game; dev-gated
- [x] No Secret Entry text exposed or logged (ADR 0002, 0012)
- [x] i18n: labels are translation codes in en + uk (ADR 0004); Ukrainian follows the CONTEXT.md
      glossary

## Relationships

- Extends [79](79-entry-guessing-telemetry-and-finish-stats.md) /
  [80](80-finished-screen-stats-surface-and-player-awards.md) — same surface, payload, and
  `selectCallouts` coverage logic.
- Butterfingers reads the Penalty mode from [69 / ADR 0014](../../adr/0014-penalty-modes-easy-hard.md).
