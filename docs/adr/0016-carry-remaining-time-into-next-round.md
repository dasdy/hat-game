# Emptying the Hat mid-Turn carries the remaining time into the next Round for the same unit

When the active **Rotation unit** empties the **Hat** mid-**Turn** on a non-final **Round**, the
**Round** ends, the Hat refills for the next Round, and the **same unit keeps describing with only
the time it had left** — under the new Round's rules. The clock is **continuous across the boundary**:
no reset to a full Turn, no bonus time (issue 75).

Before this, a Round that ended mid-Turn (someone guessed the last Entry) ended that Turn, opened a
scoreboard **intermission**, and started the next Round with the **next** unit on a **full** clock.
That handed the finishing unit's leftover time to its opponents: clearing the Hat quickly was
punished. Now the unit that cleared the Hat keeps the remainder of its Turn.

## Rule

A Round boundary is reached only when the Hat is genuinely empty (held **Penalty** Entries in
**Hard** mode are not in the Hat, so a penalizing unit cannot empty it — the held Entries re-enter
on Turn close first). On a non-final Round the boundary now has two outcomes, chosen by **how the
Turn ended**:

- **Emptied mid-Turn while the clock ran** (recap reason `hatEmpty`) → **carry-over**: bump the
  Round, refill the Hat from the sealed pool, keep the same unit and Describer, re-arm the Turn
  awaiting Start, and resume with the captured leftover time. **No intermission, no rotation.**
- **Ended by timeout** (recap reason `timeout`, e.g. the last in-hand Entry is credited in recap
  after the clock expired) → the existing **intermission** path: the leftover time is zero, so the
  next unit fairly opens the next Round on a full clock.

The leftover time is captured when the Turn enters recap (`Deadline − now`, clamped ≥ 0) and consumed
by the next Start, which sets the resumed Turn's deadline to `now + leftover` instead of a full
Turn. The **ready splash / Handoff still happens** where Describer privacy requires it — pausing on
the splash does not spend the carried time (like any awaitingStart pause). The final Round has no
next Round to carry into, so emptying the Hat there **finishes the Game**.

Recap confirm recomputes the boundary from the **settled** Hat (after neutral/missed returns and the
Penalty-hold merge, ADR 0010, issues 67/68), so a recap edit that refills or empties the Hat lands
on the right outcome — including a carry-over triggered when a held/penalized Entry revised to Got it
empties the Hat mid-Turn.

## Clock authority

Consistent with the two-engine split: **Online** games keep the server-owned clock (ADR 0002) — the
leftover is a server-side duration (`Game.CarryRemaining`), surfaced only as a display hint on the
wire; **Local** games keep the client-owned clock (ADR 0006) — the leftover is `carryRemainingMs`
in engine state. Both engines implement the identical rule (parity, CLAUDE.md).

## Wire

No new event or command. The carried Turn rides the existing `turnRecapConfirmed` event, which now
carries the **next** Round (and its zeroed subtotal) with an **awaitingStart** `TurnWire` and **no**
`intermissionDeadline` — so clients land directly on the resume splash. `TurnWire` gains an optional
`carryRemainingMs` (present only in `awaitingStart` while a carry-over is pending) so the splash can
tell players the resumed Turn's remaining time; it also flows in the reconnect snapshot. Guessers see
the same splash (the value is not secret).

## Consequences

- Go: `Game.CarryRemaining` (`server/domain.go`); captured in `enterRecapPhase`, consumed in
  `startTurnProgress` (`server/turn_phase.go`); new `gotItRoundCarry` boundary and
  `confirmRoundCarry` branch (`server/play.go`, `server/turn_close.go`); `turnWire` emits
  `carryRemainingMs`; `recapConfirmPayload` / `Hub.RecapConfirmed` carry the new Round without an
  intermission. Tests in `server/play_carry_test.go` (plus updated round-boundary tests, which now
  reach a genuine intermission through a new `reachRoundIntermission` timeout helper).
- TS: `LocalEngineState.carryRemainingMs` (`web/src/local/engine/types.ts`, reset in
  `emptyPlayFields`); captured in `enterRecap`, consumed in `handleStartTurn`; carry branch in
  `handleConfirmTurnRecap`; `turnWire` emits `carryRemainingMs`. Tests in
  `web/src/local/localEngine.test.ts`.
- UI: the `awaitingStart` splash (`web/src/game/play/AwaitingStartPanel.tsx`) shows a carry-over
  message — new Round planned, the same Describer continues, and the remaining seconds — driven by
  `turn.carryRemainingMs`. Strings in `web/src/locales/{en,uk}/common.json`.
- Docs: CONTEXT.md ("Round", "Turn", "Rotation unit") and CLAUDE.md "Round boundary" updated — a
  mid-Turn Hat exhaustion no longer starts the next unit on a full clock.

We rejected keeping a scoreboard intermission before the carried Turn: the issue asks the unit to
**continue its Turn**, so a between-Rounds pause that rotates or resets the clock would contradict
"continuous clock, same unit." We also rejected carrying on a timeout (there is no leftover time to
carry — the unit used its whole Turn), which keeps the intermission path meaningful and fair.
