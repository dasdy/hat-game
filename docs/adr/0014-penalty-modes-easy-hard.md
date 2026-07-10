# Penalty modes: Easy (default) vs Hard

Amends **ADR 0009** (Penalty entries and Hat draw restrictions).

> **Draw restrictions superseded by [ADR 0018](0018-penalty-restriction-turn-scoped.md):** where
> this ADR says Hard "re-enters with draw restrictions" / "keyed by `RestrictedFromUnitID`", read
> instead: Hard holds the Entry out of the **Hat** for the current **Turn** (Penalty hold) and
> re-enters it **unrestricted** on **Turn** close. The −1 and the Easy/Hard split are unchanged.

**Penalty** behavior is now a Host-configurable Game setting, `PenaltyMode`, chosen in
Configuration and frozen when the roster locks like the other settings (issue 08, ADR 0008).
There are two modes; **Easy** is the default.

| Mode               | Penalty points | In-hand Entry on the Describer's action                                                                 |
| ------------------ | -------------- | ------------------------------------------------------------------------------------------------------ |
| **Easy** (default) | none           | Returns to the **Hat** immediately, reshuffled, redrawable this **Turn** (possibly the same Entry twice) — no **Penalty hold**, no draw restriction |
| **Hard**           | −1 per Penalty | ADR 0009 unchanged: to **Penalty hold** until the **Turn** closes, then re-enters with draw restrictions |

**Easy** removes the −1, the **Penalty hold**, and the ADR 0009 draw restrictions. The
Describer's button reframes as a frictionless **Discard**: if you can't or don't want to
describe an Entry, it goes straight back into the **Hat** and can come up again — even for the
same Describer the same **Turn**. This is the mode most casual groups want; "penalty always
deducts and holds" (ADR 0009) is no longer the default.

**Hard** is exactly ADR 0009: −1 to the active scoring unit (Teams: the active **Team**;
Free-for-all: the active **Describer**), the Entry sits in **Penalty hold** outside the **Hat**
for the rest of the **Turn**, and on **Turn** close it re-enters keyed by `RestrictedFromUnitID`
so an opposing unit draws it later.

## Interaction with Turn recap (ADR 0010)

A live **Easy** discard resolves **immediately, mid-Turn** — unlike the ADR 0010 `neutral`
correction, which only re-enters an Entry at recap confirm. Because a discarded Entry is already
back in the **Hat** (and may be re-drawn and guessed the same **Turn**), an **Easy** discard
writes **no** turn-log row: there is nothing to revise, and a row would double-count against a
possible later `got`. Instead the running **discard tally** (the same per-Turn counter Hard uses
for its Penalty badge, folded client-side from the `entryPenalized` event) surfaces as
"N discarded" in the HUD and recap.

Consequently **Penalty is not a recap outcome in Easy mode**: the recap outcome control offers
only **Got it** and **No Points**, and both engines reject a `reviseTurnOutcome` that assigns
`penalty` when `PenaltyMode` is Easy (`INVALID_OUTCOME`). All of ADR 0010's recap machinery
(`recomputeScoresFromLog`, `rebuildPenaltyHoldFromLog`, `returnNeutralEntriesToHat`,
`mergePenaltyHold`) stays Hard-only in effect, since Easy produces no penalty rows and an
always-empty **Penalty hold**.

## Hat exhaustion

With **Easy** there is no **Penalty hold**, so held Entries can never block the **Hat** from
emptying (cross-ref issue 75 / ADR 0009's pending-boundary note): a discarded Entry simply comes
back and, if guessed, lets the **Turn** continue toward exhaustion. A discard never ends a
**Turn** on its own (the Entry it returns keeps the **Hat** non-empty); a **Turn** still ends
only on timeout or an empty **Hat** via **Got it**.

## Consequences

- New `PenaltyMode` enum (`easy` | `hard`, Easy the zero-value default) on the settings wire
  (`web/src/game/protocol.ts`), server config (`server/config.go`, `server/domain.go`), and the
  Snapshot / `settingsChanged` payloads. Host-settable via `updateSettings`, validated
  server-side (`SETTINGS_BOUNDS`), frozen at roster lock.
- Implemented with parity in **both** engines: Go `Registry.Penalty` (`server/play.go`) and TS
  `handlePenalty` (`web/src/local/engine/playCommands.ts`) branch on the mode; Hard is unchanged.
- UI: a lobby `PenaltyModeControl`, mode-aware Describer button/hint (**Discard** vs
  **Penalty −1**), badge ("N discarded" vs "N penalties"), and recap outcome filtering + discard
  tally. Ukrainian per CONTEXT.md (**Discard → «Пропустити»**).
- CONTEXT.md ("Penalty", "Penalty hold", "Turn") and CLAUDE.md ("Penalty") now read
  penalty-mode-dependent with **Easy** as default. ADR 0009 remains the definition of the **Hard**
  path.

We rejected keeping a per-Entry recap row for Easy discards (so they'd be undoable like a Hard
Penalty) because a discarded Entry is already redrawable that **Turn**, so a row could not be
reconciled with a later `got` without double-counting; the frictionless "back in the Hat, no
trace" model is the point of Easy mode.
