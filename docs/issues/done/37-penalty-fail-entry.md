# 37 — Penalty / fail entry (−1, held, restricted re-draw)

## What to build

Implement the **Penalty** mechanic end-to-end for **Online games** (server + client), per
ADR 0009. Mirror in the **Local game** engine when issues 15/18 land — follow-up parity,
not a blocker for online delivery.

During an active **Turn**, the **Describer** may tap **Penalty −1** instead of **Got it**
when the active Team or Player broke the Round's rule. The active scoring unit loses 1
**Score**; the Entry moves to **Penalty hold** outside the **Hat** for the rest of the
**Turn** (not drawable). When the **Turn** closes, held Entries re-enter the **Hat**,
are reshuffled, and carry draw restrictions:

- **Teams:** penalized Entries may only be drawn while an opposing **Team** is describing.
- **Free-for-all:** penalized Entries may not be drawn on any **Turn** where the
  penalizing **Player** is **Describer**; any other **Player** may draw them.

Timeout behavior is unchanged: the in-hand Entry at clock expiry returns to the **Hat**
immediately (no restriction). **Penalty hold** merges on **Turn** close.

**Server** (`server/domain.go`, `server/play.go`, `server/protocol.go`,
`server/ws_handlers.go`):

- Extend `hatEntry` with `RestrictedFromUnitID` (penalizing Team ID or Player ID).
- Add `PenaltyHold []hatEntry` on `Game`; clear/merge on **Turn** close.
- New `Penalty(gameID, playerID)` command — same guards as `GotIt` (active Describer,
  **Turn** in progress, Entry in hand): debit −1, append Entry to hold, draw next Entry
  (or trigger round boundary if **Hat** empty).
- Update `drawEntry` to skip Entries the active unit is restricted from drawing.
- Wire events: `penalty` result mirrors `gotIt` continue/boundary shape; scores in payload.
- Tests: penalty −1 scoring (**Teams** + **FFA**), hold not drawable mid-**Turn**, merge +
  reshuffle on **Turn** end, restriction prevents penalizing unit from re-drawing, opposing
  side can draw, **FFA** penalizer excluded on future Describer **Turns**, round-boundary
  interaction.

**Client** (`web/src/game/PlayView.tsx`, `connection.ts`, `protocol.ts`):

- Add **Penalty −1** beside **Got it** (Teams `DescriberPanel`, FFA `FFADescriberPanel`,
  Drawing round Describer controls).
- Show penalty count badge during **Turn** (toybox styling; add `flow.play.penalty*` i18n
  keys in en + uk).
- Honor reminder: penalty sends Entry back to the **Hat** and costs a point.

The demoable behavior: during Round 1 Alias, the Describer marks a rule-break as **Penalty**,
the score drops by 1, the badge increments, and after the **Turn** ends the held Entry
re-enters the **Hat** — drawable only by the other **Team** (or, in **FFA**, not on the
penalizer's future Describer **Turns**).

## Acceptance criteria

- [x] Describer can mark the in-hand Entry as **Penalty** during an active **Turn** (**Teams** and **FFA**)
- [x] **Penalty** applies −1 to the active scoring unit; Entry is held outside the **Hat** for the rest of the **Turn**
- [x] On **Turn** close, held Entries re-enter the **Hat** and are reshuffled
- [x] **Teams:** penalized Entries drawable only when an opposing **Team** is describing
- [x] **FFA:** penalized Entries not drawable on **Turns** where the penalizing **Player** is **Describer**
- [x] **Penalty** coexists with **Got it**, timeout, and **Hat**-empty round boundary; no skip control added
- [x] Entry text remains Describer-only on the wire (ADR 0002)
- [x] Server tests cover scoring, hold/merge, draw restrictions, and round-boundary interaction
- [x] Client tests cover **Penalty** button wiring and score/hatSize updates

## Blocked by

- None for Online path (builds on completed play loop issues 05–06, 17)

## Notes

- ADR 0009 landed with this slice.
- Live −1 during the **Turn** is provisional until **Turn recap** confirm (ADR 0010, issue
  38).
- Local **Penalty** parity shipped in issues 15/18 (`localEngine.ts`).
- Turn-close and hat-draw centralized in [issue 39](../39-play-state-refactor.md).

## Progress

**Complete.** Merged in PR #37. Follow-ups: PR #46 (disable **Penalty** when no in-hand
Entry), PR #49 (enter recap when drawable **Hat** is exhausted but **Penalty hold**
remains). Server logic in `server/play.go` (`Penalty`, `debitPenalty`, `drawEntry`
restrictions); client controls in `web/src/game/PlayView.tsx`. Tests:
`server/play_penalty_test.go`, `web/src/game/PlayView.test.tsx`,
`web/src/game/connection.test.ts`, `web/src/local/localEngine.test.ts`.
