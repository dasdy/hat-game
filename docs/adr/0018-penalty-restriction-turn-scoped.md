# Penalty hold is turn-scoped; no cross-turn draw restriction

**Supersedes the draw-restriction rules of [ADR 0009](0009-penalty-entries-hat-restrictions.md)**,
and the "re-enters with draw restrictions" clause that its
[ADR 0014](0014-penalty-modes-easy-hard.md) amendment inherited. The −1 Score, the Penalty hold,
and the Easy/Hard split are all unchanged. What changes is how long a penalized Entry stays
undrawable.

## Context

ADR 0009 gave a Hard-mode Penalty two effects. First, the Entry sits in the Penalty hold outside
the Hat for the rest of the Turn. Second, on Turn close it re-enters the Hat stamped
`RestrictedFromUnitID`, so the penalizing unit could not draw it on future Turns until an opposing
unit drew it or the restriction was lifted.

The second effect turned out to be both unwanted and buggy:

- The restriction was mirrored onto the sealed pool (`syncSealedRestriction`) so that it would
  survive Round refills, and it was never cleared when the Entry was successfully guessed and left
  the Hat, nor reset at a Round boundary. A Penalty in Round 1 therefore restricted the penalizing
  unit for the entire Game.
- A permanently restricted Entry keeps the Hat non-empty for its penalizing unit without being
  drawable by it. When those were the last Entries, the unit hit a drawable-empty Hat, and the
  Round-boundary check (`len(Hat) > 0` implies not over) rotated instead of ending the Round, so a
  unit that penalized nothing this Round lost its Round-ending Turn with no explanation.

The intended semantics are simpler. A Penalty means "I cannot describe this now", and the Penalty
hold already delivers that: the Entry is out of the Hat for the rest of the Turn, so nobody can
redraw it this Turn. Nothing more is wanted.

## Decision

A Hard-mode Penalty holds the Entry out of the Hat for the current Turn only. On Turn close, or
Round close, the held Entry re-enters the Hat unrestricted, drawable by any unit.

- **This Turn.** The penalized Entry is in the Penalty hold and not drawable. Unchanged.
- **Next Turn, penalizing unit.** May freely draw it.
- **Any other unit's nearest Turn.** May freely draw it.
- **No persistence.** No `RestrictedFromUnitID`, no sealed-pool mirroring, and nothing to reset at
  a Round boundary. The `RestrictedFromUnitID` field, the `entryDrawable` and
  `nextDrawableHatIndex` draw filtering, and `syncSealedRestriction` are removed from both engines.

The Penalty hold still exists and still merges on Turn close (`mergePenaltyHold`), so the
last-Entry-penalized boundary is unchanged. The Hat can be empty while the hold is non-empty,
which keeps the Round alive until the held Entry returns, and `pendingBoundary` still counts
`penaltyHold.length > 0` as entries remaining. What is gone is the drawable-empty case where the
Hat held Entries that no unit in turn could draw. With restrictions removed, a Hat that is empty
for this unit is genuinely empty.

## Consequences

- `hatEntry.RestrictedFromUnitID` in Go and `HatEntry.restrictedFromUnitId` in TS are removed.
  `drawEntry` always pops the next Hat Entry, and `entryDrawable`, `nextDrawableHatIndex`, and
  `syncSealedRestriction` are deleted in both engines.
- `rebuildPenaltyHoldFromLog`, `returnNeutralEntriesToHat`, `returnMissedEntriesToHat`, and the
  Easy-discard and Round-refill paths no longer stamp or clear restrictions. They touch only Entry
  membership and text.
- Dev "Jump to next Round" no longer needs to scrub sealed restrictions, because there are none.
- The restriction-behavior tests (`TestTeamsPenaltyRestrictionBlocksPenalizingTeam`,
  `TestFFAPenaltyRestrictionBlocksPenalizerDescriber`, `TestRestrictedOnlyHatRotatesNotRoundEnd`,
  `TestRestrictedOnlyHatEntersRecapImmediately`, and their Local-engine mirrors) are replaced by
  tests asserting that penalized Entries return unrestricted and are redrawable by the penalizing
  unit next Turn, and that emptying the Hat ends the Round even after a Penalty.
- ADR 0009 and ADR 0014 keep their −1 and Penalty-hold description. Only their draw-restriction and
  `RestrictedFromUnitID` clauses are superseded here.
