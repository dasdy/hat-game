# 58 — Local engine: resolve drawable-empty turns instead of idling

## Context

In the TypeScript local engine, `resolveEntryOutcome` (`web/src/local/localEngine.ts:526-535`)
draws the next entry after a Got-it/penalty. `drawEntry` (`localEngine.ts:458-466`) returns
`currentEntry: null` when no remaining hat entry is drawable for the active unit (all remaining
entries are restricted from it — reachable in multi-team games once a penalty-held entry with
`restrictedFromUnitId` re-enters the hat, see `localEngine.ts:1476`). When that happens but the
hat is non-empty, the function returns `boundary: 'continue'` with `currentEntry === null`
(line 534-535). Verified in source.

## Problem

The describer's turn stays active with nothing to describe until the wall-clock timer expires —
a "held turn" with no productive state. The Go online engine instead resolves the turn at this
drawable-empty point. This is a behavioral divergence between the two engines (the kind the
CLAUDE.md says must be kept in parity where the rule applies — this is not one of the documented
intentional gaps like Turn recap or rejoin). The timer backstops it so it is not data
corruption, but the UX is wrong and parity is broken.

## Acceptance criteria

- [x] When `drawEntry` yields no drawable entry, the local engine resolves the turn (ends the
      turn / advances the boundary) rather than returning `continue` with a null `currentEntry`
- [x] Behavior matches the Go engine's drawable-empty handling within the local engine's
      no-recap model (advance on `turnEnded`, per ADR 0006)
- [x] A local-engine unit test covers an all-restricted hat for the active unit and asserts the
      turn resolves instead of idling

## Blocked by

- None

## Notes

- During review the related claim that "entry IDs recreated each round orphans penalty
  restrictions" (`localEngine.ts:566-572`) was checked and found **incorrect**:
  `restrictedFromUnitId` is carried forward from `sealedEntries` (lines 569-571), where
  restrictions are stored (line 486-487). Only a cosmetic ID-stability difference vs. the Go
  engine's `slices.Clone(SealedEntries)` remains — not in scope here.
