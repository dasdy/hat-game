# 68 — Don't auto-return the in-hand Entry the instant the Turn clock hits zero

## Context

When a Turn's timer expires, the in-hand Entry returns to the Hat with no steal (CONTEXT.md
"Turn"; "No skip; no steal" in CLAUDE.md). But real play has latency: the Guessers often call
out the answer *right as* the clock hits zero, and the Describer simply can't tap **Got it**
fast enough. The result was there, but the Entry snaps back to the Hat and no one is credited.

## Problem

The hard zero-second cutoff loses legitimately-guessed final Entries. This is a fairness/UX
gap, not a rules gap — the Entry *was* guessed in time by the room's judgement, but the tap
landed a beat late.

## Acceptance criteria

- [x] The last in-hand Entry at Turn expiry is not silently discarded to the Hat; the Describer
      gets a chance to record its true outcome (Got it / neutral / missed) — it is logged as an
      **editable `missed` recap row** and no longer returned to the Hat eagerly.
- [x] Preferred surface: the **Turn recap** (online, ADR 0010) reviews every Entry from
      the Turn — the final in-hand Entry appears there and can be marked **Got it**
      after the clock expires. Current behavior appended a `missed` row but locked it
      (`MISSED_NOT_EDITABLE`) and eagerly returned the Entry to the Hat; both are fixed — the row
      is editable and the Entry returns (unchanged) only on confirm.
- [x] Local games get the same recap affordance (issue 76 brought recap to both engines); the
      TypeScript engine mirrors the Go change exactly (`web/src/local/engine/`).
- [x] The server clock still owns Turn end (ADR 0002); this changes outcome *recording*, not the
      timer — no extra guessing time is granted.
- [x] Tests cover: Entry in hand at expiry can be credited via recap and scoring reflects it
      (Go `TestRecapReviseMissedToGotCreditsFinalEntry`, `TestRecapMissedToGotOnLastEntryEndsRound`;
      TS `credits a missed row reclassified to Got it and ends the Round`; UI
      `TurnRecapView.test.tsx` editable-missed-row test).
- [x] Docs: updated CLAUDE.md "No skip; no steal", CONTEXT.md "Turn" + "Turn recap", ADR 0010
      (final in-hand Entry appears in recap and is editable) and ADR 0009 (timeout return path).

## Relationships

- Builds on the recap outcome model in [67](67-neutral-outcome-correction.md) and
  [38](done/38-turn-recap-scoreboard-ux.md).
- Interacts with [75](75-carry-remaining-time-into-next-round.md) — that issue changes what
  happens when the Hat empties mid-Turn; this one is about the clock-expiry path.
