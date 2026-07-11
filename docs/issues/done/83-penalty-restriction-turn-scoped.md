# 83 — Penalty hold is turn-scoped; drop the cross-turn draw restriction

## Problem

In **Hard** penalty mode a penalized **Entry** re-enters the **Hat** stamped
`RestrictedFromUnitID` (ADR 0009), which blocks the penalizing unit from drawing it on **future**
Turns. That restriction is mirrored onto the sealed pool and is **never cleared** on a successful
guess or at a **Round** boundary, so a Penalty in Round 1 restricts the penalizing unit for the
**whole Game**. When such Entries are the last in the **Hat**, the unit hits "drawable-empty" and
the **Round**-boundary check rotates instead of ending the **Round** — a unit that penalized
nothing this Round silently loses its Round-ending Turn (reported live: Team B emptied the Hat in
Round 2 but did not advance to Round 3).

## Decision (ADR 0018)

A Penalty holds the Entry out of the **Hat** for the current **Turn** only. On **Turn**/**Round**
close it returns **unrestricted**, drawable by any unit — including the penalizing one — next
**Turn**. The **Penalty hold** stays the entire mechanism; `RestrictedFromUnitID`, the draw
filtering, and sealed-pool mirroring are removed. See
[ADR 0018](../../adr/0018-penalty-restriction-turn-scoped.md).

## What to build (both engines — ADR 0006 parity)

**Go (`server/`):**

- Remove `hatEntry.RestrictedFromUnitID` and `Game.syncSealedRestriction` (`domain.go`).
- Remove `entryDrawable` / `nextDrawableHatIndex`; `drawEntry` pops the next Hat Entry
  (`hat_draw.go`).
- `Penalty` no longer stamps a restriction or syncs the sealed pool (`play.go`).
- `rebuildPenaltyHoldFromLog`, `returnNeutralEntriesToHat`, `returnMissedEntriesToHat` no longer
  touch restrictions (`play_recap.go`); `dev.go` Jump-to-Round no longer scrubs sealed restrictions.
- Update comments in `resolveEntryOutcome` / `recapBoundaryFromHat` (the `penaltyHold`-keeps-Round-
  alive rationale stands; the "restricted Entry drawable by opposing unit" rationale is gone).

**TS (`web/src/local/engine/`):**

- Remove `HatEntry.restrictedFromUnitId` (`types.ts`); delete `entryDrawable`,
  `nextDrawableHatIndex`, `syncSealedRestriction`, simplify `drawEntry` (`hat.ts`).
- `handlePenalty` drops the restriction stamp + sync (`playCommands.ts`); Round-refill maps stop
  preserving `restrictedFromUnitId` (`playCommands.ts`, `flow.ts`).
- `rebuildPenaltyHoldFromLog` / `returnNeutralEntriesToHat` stop syncing sealed restrictions
  (`recap.ts`); `devCommands.ts` Jump-to-Round comment/behavior updated.

## Acceptance criteria

- [x] A hard-mode penalized Entry is held out of the **Hat** for the rest of the **Turn** (unchanged)
- [x] On **Turn** close the Entry re-enters the **Hat** with **no** draw restriction
- [x] The penalizing unit can draw that Entry on its **next Turn**
- [x] Other units can draw it on their nearest **Turn**
- [x] No restriction survives a **Round** boundary or a successful guess (nothing on the sealed pool)
- [x] Emptying the **Hat** ends the **Round** normally even after Penalties earlier in the Game
- [x] `RestrictedFromUnitID` / `restrictedFromUnitId` removed from both engines; draw-restriction
      helpers deleted
- [x] Both engines updated with parity; superseded restriction tests replaced

## Notes

- ADR 0018 supersedes only the draw-restriction clauses of ADR 0009 / ADR 0014; the −1 and the
  Penalty hold are unchanged.
