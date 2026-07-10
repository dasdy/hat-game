# Penalty entries and Hat draw restrictions

> **Draw restrictions superseded by [ADR 0018](0018-penalty-restriction-turn-scoped.md):** the
> **Penalty hold** (Entry out of the **Hat** for the current **Turn**) and the −1 stand, but a
> penalized Entry no longer carries a cross-**Turn** `RestrictedFromUnitID` when it re-enters the
> **Hat** — it returns unrestricted, drawable by any unit (including the penalizing one) next
> **Turn**. Every mention of `RestrictedFromUnitID` / "drawable only by an opposing unit" below is
> superseded; treat the hold as the whole mechanism.
>
> **Amended by [ADR 0014](0014-penalty-modes-easy-hard.md) (issue 69):** this document now
> describes the **Hard** penalty mode. It is no longer the default — **Easy** (frictionless
> discard: 0 points, straight back into the **Hat**, no hold, no restriction) is. The rules below
> apply only when `PenaltyMode` is **Hard**.

During Play the **Describer** may mark the in-hand **Entry** as a **Penalty** when the
active Team or Player broke the Round's rule (e.g. said the Entry aloud in Alias). This
is honor-system, like per-Round rule display (ADR 0003): the server does not detect
speech, gestures, or canvas content — the Describer taps **Penalty** and the game applies
the mechanical consequences.

A **Penalty** costs −1 **Score** to the active scoring unit for that **Turn** (**Team**
in **Teams**; the active **Describer** **Player** in **Free-for-all**). The Entry leaves
play into a **Penalty hold** outside the **Hat** for the rest of the **Turn** — it is not
drawable while held. When the **Turn** closes, held Entries re-enter the **Hat** and the
**Hat** is reshuffled.

Re-entered penalized Entries carry a draw restriction keyed to whoever penalized them:

- **Teams:** an Entry penalized by Team A may only be drawn while an opposing **Team** is
  describing (any Team other than A).
- **Free-for-all:** an Entry penalized by Player P may not be drawn on any future **Turn**
  where P is **Describer**; any other **Player** may draw it.

The restriction is stored on the Entry (`RestrictedFromUnitID` — the penalizing Team ID or
Player ID). `drawEntry` skips Entries the active unit is restricted from drawing; if every
remaining Entry in the **Hat** is restricted for the active unit, the **Describer** draws
nothing (held **Turn** until the restriction clears or the **Round** ends).

Timeout: the in-hand Entry at clock expiry is recorded as a `missed` recap row and, left
unchanged, returns to the **Hat** on recap confirm with no restriction _added_ but any existing
restriction _preserved_ (issue 68, ADR 0010) — no longer an eager return at expiry, so the
**Describer** may still mark it **Got it**. **Penalty hold** merges on **Turn** close regardless
of how the **Turn** ended.

We rejected applying the restriction immediately on Penalty (Entry back in the **Hat**
mid-**Turn**) because it complicates concurrent draw order and makes "words back in the
hat" ambiguous during an active clock. Holding until **Turn** end matches the toybox
reference and keeps reshuffle a single, predictable moment.

## Consequences

- New `penalty` client command and wire events; payload shape mirrors `gotIt` continue /
  boundary variants (scores, hat size, next Entry to Describer only).
- `hatEntry` gains `RestrictedFromUnitID`; `Game` gains `PenaltyHold` cleared on **Turn**
  close.
- Scoring, draw logic, and tests branch on **Play format** for restriction semantics
  (ADR 0008).
- **Turn recap** (ADR 0010) may revise Penalty vs success outcomes before scores finalize;
  live −1 during the **Turn** is provisional until recap confirm when recap is enabled.
- **Local game** engine (ADR 0006) must mirror these rules when FFA/penalty slices land in
  issues 15/18.
