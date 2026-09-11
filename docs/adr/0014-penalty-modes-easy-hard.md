# Penalty modes: Easy (default) vs Hard

Amends **ADR 0009**, Penalty entries and Hat draw restrictions.

> **Draw restrictions superseded by [ADR 0018](0018-penalty-restriction-turn-scoped.md).** Where
> this ADR says Hard "re-enters with draw restrictions", or names `RestrictedFromUnitID`, read
> instead that Hard holds the Entry out of the Hat for the current Turn, in the Penalty hold, and
> re-enters it unrestricted on Turn close. The −1 and the Easy/Hard split are unchanged.

Penalty behavior is now a Host-configurable Game setting, `PenaltyMode`, chosen in Configuration
and frozen when the roster locks like the other settings (issue 08, ADR 0008). There are two
modes, and Easy is the default.

| Mode               | Penalty points | In-hand Entry on the Describer's action                                                                 |
| ------------------ | -------------- | ------------------------------------------------------------------------------------------------------ |
| **Easy** (default) | none           | Returns to the Hat immediately, reshuffled, redrawable this Turn, possibly the same Entry twice. No Penalty hold, no draw restriction |
| **Hard**           | −1 per Penalty | ADR 0009 unchanged: to the Penalty hold until the Turn closes, then re-enters with draw restrictions |

Easy removes the −1, the Penalty hold, and the ADR 0009 draw restrictions. The Describer's button
reframes as a frictionless **Discard**: if you cannot or do not want to describe an Entry, it goes
straight back into the Hat and can come up again, even for the same Describer in the same Turn.
This is the mode most casual groups want, and "penalty always deducts and holds" (ADR 0009) is no
longer the default.

Hard is exactly ADR 0009. The active scoring unit loses 1 Score, the active Team in Teams or the
active Describer in Free-for-all. The Entry sits in the Penalty hold outside the Hat for the rest
of the Turn, and on Turn close it re-enters keyed by `RestrictedFromUnitID` so an opposing unit
draws it later.

## Interaction with Turn recap (ADR 0010)

A live Easy discard resolves immediately, mid-Turn, unlike the ADR 0010 `neutral` correction,
which only re-enters an Entry at recap confirm. Because a discarded Entry is already back in the
Hat, and may be redrawn and guessed in the same Turn, an Easy discard writes no turn-log row.
There is nothing to revise, and a row would double-count against a possible later `got`. Instead
the running discard tally, the same per-Turn counter Hard uses for its Penalty badge, folded
client-side from the `entryPenalized` event, appears as "N discarded" in the HUD and recap.

Penalty is therefore not a recap outcome in Easy mode. The recap outcome control offers only
**Got it** and **No Points**, and both engines reject a `reviseTurnOutcome` that assigns `penalty`
when `PenaltyMode` is Easy, answering `INVALID_OUTCOME`. All of ADR 0010's recap machinery
(`recomputeScoresFromLog`, `rebuildPenaltyHoldFromLog`, `returnNeutralEntriesToHat`,
`mergePenaltyHold`) stays Hard-only in effect, since Easy produces no penalty rows and an
always-empty Penalty hold.

## Hat exhaustion

With Easy there is no Penalty hold, so held Entries can never block the Hat from emptying (see
issue 75 and ADR 0009's pending-boundary note). A discarded Entry simply comes back and, if
guessed, lets the Turn continue toward exhaustion. A discard never ends a Turn on its own, because
the Entry it returns keeps the Hat non-empty; a Turn still ends only on timeout or on an empty Hat
via **Got it**.

## Consequences

- A new `PenaltyMode` enum, `easy` or `hard`, with Easy as the zero-value default, on the settings
  wire (`web/src/game/protocol.ts`), in the server config (`server/config.go`, `server/domain.go`),
  and in the Snapshot and `settingsChanged` payloads. The Host sets it via `updateSettings`, the
  server validates it (`SETTINGS_BOUNDS`), and it freezes at roster lock.
- Implemented with parity in both engines. Go's `Registry.Penalty` (`server/registry/play.go`) and TS's
  `handlePenalty` (`web/src/local/engine/playCommands.ts`) branch on the mode; Hard is unchanged.
- UI: a lobby `PenaltyModeControl`, a mode-aware Describer button and hint (Discard versus
  Penalty −1), a badge reading "N discarded" or "N penalties", and recap outcome filtering plus
  the discard tally. Ukrainian per CONTEXT.md, where Discard is «Пропустити».
- CONTEXT.md ("Penalty", "Penalty hold", "Turn") and CLAUDE.md ("Penalty") now read
  penalty-mode-dependent with Easy as the default. ADR 0009 remains the definition of the Hard
  path.

We rejected keeping a per-Entry recap row for Easy discards, which would make them undoable like a
Hard Penalty. A discarded Entry is already redrawable that Turn, so a row could not be reconciled
with a later `got` without double-counting, and the frictionless "back in the Hat, no trace" model
is the point of Easy mode.
