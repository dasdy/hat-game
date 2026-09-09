# Penalty entries and Hat draw restrictions

> **Draw restrictions superseded by [ADR 0018](0018-penalty-restriction-turn-scoped.md).** The
> Penalty hold, which keeps an Entry out of the Hat for the current Turn, and the −1 both stand.
> A penalized Entry no longer carries a cross-Turn `RestrictedFromUnitID` when it re-enters the
> Hat; it returns unrestricted, drawable by any unit including the penalizing one, on the next
> Turn. Every mention of `RestrictedFromUnitID` or "drawable only by an opposing unit" below is
> superseded. Treat the hold as the whole mechanism.
>
> **Amended by [ADR 0014](0014-penalty-modes-easy-hard.md) (issue 69).** This document now
> describes the **Hard** penalty mode, which is no longer the default. **Easy** is: a
> frictionless discard worth 0 points that goes straight back into the Hat, with no hold and no
> restriction. The rules below apply only when `PenaltyMode` is Hard.

During Play the Describer may mark the in-hand Entry as a **Penalty** when the active Team or
Player broke the Round's rule, for instance by saying the Entry aloud in Alias. This is
honor-system, like the per-Round rule display (ADR 0003): the server does not detect speech,
gestures, or canvas content. The Describer taps **Penalty** and the game applies the mechanical
consequences.

A Penalty costs the active scoring unit 1 Score for that Turn, meaning the Team in Teams and
the active Describer Player in Free-for-all. The Entry leaves play into a **Penalty hold**
outside the Hat for the rest of the Turn and is not drawable while held. When the Turn closes,
held Entries re-enter the Hat and the Hat is reshuffled.

Re-entered penalized Entries carry a draw restriction keyed to whoever penalized them:

- **Teams.** An Entry penalized by Team A may only be drawn while an opposing Team is
  describing, meaning any Team other than A.
- **Free-for-all.** An Entry penalized by Player P may not be drawn on any future Turn where P
  is Describer; any other Player may draw it.

The restriction is stored on the Entry as `RestrictedFromUnitID`, the penalizing Team ID or
Player ID. `drawEntry` skips Entries the active unit is restricted from drawing. If every
remaining Entry in the Hat is restricted for the active unit, the Describer draws nothing and
the Turn is held until the restriction clears or the Round ends.

On timeout, the in-hand Entry at clock expiry is recorded as a `missed` recap row. Left
unchanged, it returns to the Hat on recap confirm with no restriction *added* but any existing
restriction *preserved* (issue 68, ADR 0010). It is no longer returned eagerly at expiry, so
the Describer may still mark it **Got it**. The Penalty hold merges on Turn close regardless of
how the Turn ended.

We rejected applying the restriction immediately on Penalty, putting the Entry back in the Hat
mid-Turn, because it complicates concurrent draw order and makes "words back in the hat"
ambiguous during an active clock. Holding until Turn end matches the toybox reference and keeps
the reshuffle a single, predictable moment.

## Consequences

- A new `penalty` client command and wire events. The payload shape mirrors the `gotIt` continue
  and boundary variants: scores, hat size, and the next Entry to the Describer only.
- `hatEntry` gains `RestrictedFromUnitID`, and `Game` gains `PenaltyHold`, cleared on Turn close.
- Scoring, draw logic, and tests branch on Play format for restriction semantics (ADR 0008).
- **Turn recap** (ADR 0010) may revise Penalty versus success outcomes before scores finalize.
  The live −1 during the Turn is provisional until recap confirm when recap is enabled.
- The **Local game** engine (ADR 0006) must mirror these rules when the Free-for-all and penalty
  slices land in issues 15 and 18.
