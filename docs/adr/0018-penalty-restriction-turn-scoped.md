# Penalty hold is turn-scoped; no cross-turn draw restriction

**Supersedes the draw-restriction rules of [ADR 0009](0009-penalty-entries-hat-restrictions.md)**
(and the "re-enters with draw restrictions" clause its [ADR 0014](0014-penalty-modes-easy-hard.md)
amendment inherited). The −1 **Score**, the **Penalty hold**, and the Easy/Hard split are all
unchanged. What changes is the **lifetime** of a penalized Entry's un-drawability.

## Context

ADR 0009 gave a Hard-mode Penalty two effects: (1) the Entry sits in the **Penalty hold** outside
the **Hat** for the rest of the **Turn**, and (2) on **Turn** close it re-enters the **Hat**
stamped `RestrictedFromUnitID`, so the penalizing unit could not draw it on **future** Turns —
until an opposing unit drew it or the restriction was lifted.

Effect (2) turned out to be both unwanted and buggy:

- The restriction was mirrored onto the **sealed pool** (`syncSealedRestriction`) "so it survives
  Round refills", and was **never cleared** when the Entry was successfully guessed and left the
  **Hat**, nor reset at a **Round** boundary. A Penalty in Round 1 therefore restricted the
  penalizing unit for the **entire Game**.
- A permanently-restricted Entry keeps the **Hat** non-empty for its penalizing unit without being
  drawable by it. When those were the last Entries, the unit hit "drawable-empty", and the
  **Round-boundary** check (`len(Hat) > 0` ⇒ not over) **rotated** instead of ending the Round —
  so a unit that penalized nothing this Round silently lost its Round-ending Turn.

The intended semantics are simpler: a Penalty means "I can't describe this **now**". The
**Penalty hold** already delivers that — the Entry is out of the **Hat** for the rest of the
**Turn**, so it cannot be re-drawn this Turn by anyone. Nothing more is wanted.

## Decision

A hard-mode Penalty holds the Entry out of the **Hat** for the current **Turn** only. On **Turn**
(or **Round**) close the held Entry re-enters the **Hat** **unrestricted**, drawable by any unit —
including the penalizing one — on the next **Turn**. Concretely:

- **This Turn:** penalized Entry in the **Penalty hold**, not drawable (unchanged).
- **Next Turn, penalizing unit:** may freely draw it.
- **Any other unit's nearest Turn:** may freely draw it.
- **No persistence:** no `RestrictedFromUnitID`, no sealed-pool mirroring, nothing to reset at a
  **Round** boundary. The `RestrictedFromUnitID` field, `entryDrawable` /
  `nextDrawableHatIndex` draw filtering, and `syncSealedRestriction` are removed from both engines.

The **Penalty hold** still exists and still merges on **Turn** close (`mergePenaltyHold`), so the
last-Entry-penalized boundary is unchanged: the **Hat** can be empty while the hold is non-empty,
which keeps the **Round** alive until the held Entry returns — `pendingBoundary` still counts
`penaltyHold.length > 0` as "entries remain". What is gone is the drawable-empty case where the
**Hat** held Entries no unit-in-turn could draw; with restrictions removed, an empty-for-this-unit
**Hat** is genuinely empty.

## Consequences

- `hatEntry.RestrictedFromUnitID` (Go) / `HatEntry.restrictedFromUnitId` (TS) removed. `drawEntry`
  always pops the next **Hat** Entry; `entryDrawable`, `nextDrawableHatIndex`, and
  `syncSealedRestriction` are deleted in both engines.
- `rebuildPenaltyHoldFromLog`, `returnNeutralEntriesToHat`, `returnMissedEntriesToHat`, and the
  Easy-discard / Round-refill paths no longer stamp or clear restrictions; they touch only Entry
  membership and text.
- Dev "Jump to next Round" no longer needs to scrub sealed restrictions (there are none).
- Restriction-behavior tests (`TestTeamsPenaltyRestrictionBlocksPenalizingTeam`,
  `TestFFAPenaltyRestrictionBlocksPenalizerDescriber`, `TestRestrictedOnlyHatRotatesNotRoundEnd`,
  `TestRestrictedOnlyHatEntersRecapImmediately`, and their Local-engine mirrors) are replaced by
  tests asserting penalized Entries return **unrestricted** and are redrawable by the penalizing
  unit next Turn — and that emptying the **Hat** ends the **Round** even after a Penalty.
- ADR 0009 and ADR 0014 keep the −1 + Penalty-hold description; only their draw-restriction /
  `RestrictedFromUnitID` clauses are superseded here.
