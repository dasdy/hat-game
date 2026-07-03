# 76 — Turn recap for Local play (fix mistakes and misclicks)

## Context

Online games end each **Turn** into a **Turn recap** (ADR 0010): the **Describer** reviews
every **Entry** touched that Turn, corrects outcomes (`got | penalty | missed`, plus FFA
**Guesser** credit), and confirms before rotation advances. Recap is the authority for final
per-Turn scoring — live **Got it** / **Penalty** taps are provisional until confirm.

**Local games skip recap entirely.** The local engine advances straight to
`turnEnded` / `roundEnded` (`web/src/local/localEngine.ts` — `endTurn`, boundary handling
around lines 430, 524–596, 1451–1588), reports the Turn phase as only `'awaitingStart' |
'inProgress'` (`localEngine.ts:382`), and always emits `turnRecap: null` /
`recapDeadline: null` (`localEngine.ts:1647`). This is a documented intentional gap
(CLAUDE.md "Turn recap"; ADR 0010 "Local game engine parity deferred to issues 15/18";
[issue 38](38-turn-recap-scoreboard-ux.md) Notes).

The wire contract is **already recap-ready** and shared by both engines
(`web/src/game/protocol.ts`, ADR 0006): `TurnPhase` includes `'recap'`, `TurnRecapSummary`
exists, and `confirmTurnRecap` / `reviseTurnOutcome` are defined commands. The online
`TurnRecapView.tsx` renders off that contract. So this slice is mostly wiring the local
engine to drive the recap state it already knows how to describe — not new protocol.

## Problem

During a live Turn, **Got it** and **Penalty** are one tap each and easy to fumble — a
misclick awards a point that shouldn't count or docks −1 by mistake, and a genuinely guessed
Entry can be missed. Online players fix this in recap. Local players have **no correction
path at all**: the Turn ends, scores are final, and the only "undo" is arguing verbally and
living with a wrong scoreboard. For an honor-system party game where everyone shares one
screen, that's exactly where a "confirm what counted" pause is most useful.

## Desired behavior

When a Local Turn ends (timer expiry **or** Hat empty mid-Turn), enter a **recap** phase
before rotation advances, mirroring the online behavior:

1. The Turn phase becomes `'recap'`; the local engine does **not** advance rotation until the
   Describer confirms.
2. The Describer sees the per-Entry list for that Turn with each outcome and can toggle
   `got ↔ penalty ↔ missed` and, in **FFA**, change the credited **Guesser**.
3. On confirm (`confirmTurnRecap`): recompute per-Turn / cumulative / per-Round scores from
   the confirmed log (no double-counting revised rows), merge **Penalty hold**, reshuffle the
   **Hat**, then advance rotation (`endTurn`) — the existing online recompute semantics.
4. **Entry text stays Describer-only** (ADR 0002) — trivially satisfied locally since the
   Describer holds the device, but the recap summary must still not leak text into any
   broadcast/non-Describer surface.

Local-specific differences from online (call out in the design/ADR update):

- **No server clock, so no server recap timeout.** The client owns the clock (ADR 0006).
  Recap is Describer-confirmed; there is no ~60s auto-confirm backstop the way online has.
  If a backstop is wanted at all, it's the existing client idle/abandon timeout, not a
  per-recap deadline — decide in the design whether `recapDeadline` stays `null` locally.
- **Shared device / Handoff:** recap confirm is Describer-scoped; because it's one device,
  the Describer simply confirms on the same client (no cross-client scoping needed, but the
  Everyone tab must stay passive during recap per ADR 0007).

## Acceptance criteria

- [x] Local Turn ends into a `recap` phase; the local engine does **not** advance rotation
      until the Describer confirms — on both timer expiry and Hat-empty mid-Turn
- [x] Describer can revise per-Entry outcomes (`got | penalty | missed`) and, in **FFA**,
      the credited **Guesser**, before confirm (`reviseTurnOutcome`)
- [x] Confirm recomputes scores from the confirmed log (misclicks corrected, no
      double-count), merges **Penalty hold**, reshuffles the **Hat**, then advances rotation
- [x] Live **Got it** / **Penalty** during the local Turn are provisional until confirm,
      matching online semantics
- [x] `TurnRecapView.tsx` renders for local play (reuse the online component/contract; no
      duplicate UI) — wired via `PlayView.tsx` when `turn.phase === 'recap'`
- [x] Entry text never leaves the Describer surface (ADR 0002); Everyone tab passive during
      recap on the shared device (ADR 0007)
- [x] No server recap timeout is assumed locally (client owns the clock, ADR 0006); document
      what, if anything, backstops a stuck local recap
- [x] **Parity:** local recap scoring/hat/penalty-hold effects match the online engine; both
      engines covered by tests
- [x] Tests: local Turn → recap on both boundaries; penalty→got and got→missed revisions
      recompute correctly; FFA guesser revision; Penalty hold merges and Hat reshuffles on
      confirm; rotation blocked until confirm
- [x] Docs: amend **ADR 0010** — remove the "local parity deferred to issues 15/18" consequence
      and record the local difference (**no server recap timeout**; client owns the clock,
      ADR 0006). Update CONTEXT.md ("Turn recap", "Turn") and CLAUDE.md ("Intentional local gaps:
      no Turn recap" / "Local engine still skips recap"), which all state local skips recap

## Relationships

- Closes the deferred-parity item from [issue 38](38-turn-recap-scoreboard-ux.md) and
  ADR 0010 ("Local game engine parity deferred to issues 15/18").
- Unblocks the Local half of [67](../67-neutral-outcome-correction.md): if the **neutral**
  outcome lands, local players need recap as the surface to apply it (67's AC calls out that
  Local games have "no correction path at all" today). Keep the outcome set aligned.
- Interacts with [68](../68-final-entry-grace-on-turn-end.md) (final-Entry grace on Turn end)
  and [69](../69-penalty-modes-easy-hard.md) (Easy mode disables Penalty, changing which
  misclicks recap must fix).
- **Docs:** update CLAUDE.md ("Local engine still skips recap" / "Intentional local gaps")
  and amend ADR 0010's local-parity consequence to reflect that local recap ships here,
  including the no-server-timeout difference.

## Implementation notes

- The recap UI (`PlayView.tsx` → `TurnRecapView.tsx`) was already engine-agnostic (driven by
  `playRoute(view)` and `view.turnRecap`), so no UI was added — the work was making the local
  engine _produce_ the recap state. The local transport rebuilds `GameView` from `toSnapshot`
  each command, so recap surfaces through the snapshot (`turn.phase === 'recap'` +
  Describer-scoped `turnRecap.log`), not event folding.
- New engine module `web/src/local/engine/recap.ts` mirrors `server/play_recap.go`: enter/clear
  recap, the log builders, `recomputeScoresFromLog`, `rebuildPenaltyHoldFromLog`, and
  `applyRevisions`. `flow.resolveEntryOutcome` / `expireTurns` now close a drawable-empty or
  timed-out Turn into recap instead of advancing; `playCommands.handleConfirmTurnRecap` /
  `handleReviseTurnOutcome` drive it. The boundary re-evaluation (a Round/Game boundary reverts
  to a plain rotation when revised Penalties refill the Hat) matches the online engine.
- **Backstop decision (recapDeadline):** stays `null` locally — the client owns the clock (ADR
  0006), so there is no per-recap auto-confirm. A recap left open is discarded by the existing
  client no-progress reaper (`localReaper` `NO_PROGRESS_TTL`, ~5 min), same as any stalled Turn.
- **Neutral outcome (issue 67):** kept the outcome set at `got | penalty | missed` in parity
  with online today; the recap outcome/scoring code is structured so 67 can add `neutral` to
  both engines without rework.
