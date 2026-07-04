# 67 — Allow reclassifying an Entry outcome as neutral

## Context

During a Turn the Describer taps **Got it** (+1 / FFA +2/+1) or **Penalty** (−1, Entry to
**Penalty hold**). Both are easy to hit by mistake — a misclick marks a Penalty (or a score)
that the players didn't intend. The correction path is the **Turn recap** (ADR 0010), whose
outcomes are `got | penalty | missed` (`web/src/game/protocol.ts:55`). There is no way to say
"this Entry had **no** result — neither scored nor penalized" cleanly.

Recap is landing in Local play too ([76](76-local-turn-recap-parity.md)), so this slice
targets **both** engines through the same recap surface — not just online. (67 and 76 can ship
in either order; if 76 lands first, the neutral outcome plugs into an existing local recap; if
67 lands first, it defines the outcome that 76's local recap must also support.)

## Problem

A single misclicked **Penalty** costs a scoring unit −1 with no lightweight undo, and a
misclicked **Got it** awards a point that shouldn't count. Players want to neutralize an
Entry's outcome (0 score, 0 penalty; Entry simply returns to the Hat) rather than being
forced to choose between "success", "penalty", or "missed".

## Acceptance criteria

- [x] A **neutral** outcome exists meaning: no Score change, no Penalty deduction; the Entry
      re-enters the Hat with no draw restriction
- [x] The Describer can set/correct an Entry to neutral — during the Turn (undo a live
      Got it / Penalty) and/or in Turn recap; decide the surface(s) in the design
      — **decided: Turn recap only** (the shared correction surface for both engines; a
      three-way Got / Penalty / No Points control per editable row, `missed` stays non-editable)
- [x] Online: reclassifying a provisional Penalty to neutral reverses the −1; reclassifying a
      Got it to neutral reverses the award (and, in FFA, the Guesser credit)
- [x] The neutral outcome is available in **both** engines' recap surfaces, in parity (local
      recap comes from [76](76-local-turn-recap-parity.md)); if 76 hasn't landed yet, ensure the
      outcome model and scoring/hat effects are defined so local recap can adopt it unchanged
- [x] Both engines stay in parity on the neutral outcome's scoring/hat effects
- [x] Tests cover: penalty→neutral reverses −1; got→neutral reverses the award; Entry returns
      to the Hat
- [x] Docs: amend **ADR 0010** to add `neutral` to the recap outcome model
      (`got | penalty | missed | neutral`), with the 0-score / 0-penalty / returns-to-Hat effect;
      update CONTEXT.md "Turn recap" (it enumerates correctable outcomes); cross-reference ADR 0009

## Relationships

- Closely related to [69](69-penalty-modes-easy-hard.md): in **Easy** mode Penalty is disabled
  entirely, which removes the most common misclick — but neutralizing a **Got it** still
  applies. Keep the two changes consistent.
- Depends on / pairs with [76](76-local-turn-recap-parity.md): recap is the correction surface
  for both modes, so 76 (local recap parity) and 67 (neutral outcome) share the outcome model.
- Interacts with [68](68-final-entry-grace-on-turn-end.md) and the recap UX ([38](done/38-turn-recap-scoreboard-ux.md)).
