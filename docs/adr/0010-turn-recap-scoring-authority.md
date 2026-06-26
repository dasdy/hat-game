# Turn recap as scoring authority

After a **Turn** ends — timer expiry or **Hat** empty mid-**Turn** — the Game enters a
**Turn recap** phase before rotation advances to the next **Team** or **Player**. The
**Describer** reviews every **Entry** touched during that **Turn**, corrects outcomes, and
confirms before play continues.

The server maintains a provisional **turn log** for the ended **Turn**: each row is an
`entryId`, outcome (`got` | `penalty` | `missed`), and optional `guesserId` for
**Free-for-all** **Got it** attribution. **Entry** text in the log is **Describer-only**
(ADR 0002); other clients receive aggregate turn score and running totals only.

During the live **Turn**, scores update optimistically on each **Got it** and **Penalty**
so guessers see the board move in real time. The recap is the authority for final
per-**Turn** outcomes: the **Describer** may toggle success ↔ **Penalty** or change
credited **Guesser** on **Got it** rows; on `confirmTurnRecap` the server recomputes
cumulative and per-**Round** scores from the confirmed log (avoiding double-count if
outcomes were revised). **Penalty hold** merges and the **Hat** reshuffles on confirm, then
rotation advances (`endTurn`).

Advancement is **Describer**-initiated (`confirmTurnRecap`). A server-owned recap timeout
(default ~60s, configurable with other Game timing) auto-confirms with the current log so a
stuck recap cannot block the Game indefinitely. Recap editing does not span **Turn**
boundaries; **Round** intermission and **Finished** scoreboards display scores finalized at
the last recap confirm (or at **Round** end when the **Hat** emptied mid-**Turn**).

We rejected making recap optional or client-only because post-hoc correction is part of
the honor-system social contract (players agree on what counted) and the toybox reference
treats recap as a first-class pause between **Turns**.

## Consequences

- New Turn phase `recap`; `turnWire.Phase` includes it; rotation does not advance until
  recap confirms (or timeout).
- New commands: `confirmTurnRecap`; `reviseTurnOutcome` (per-entry or batch) before
  confirm. Events: `turnRecap` (per-recipient scoped), `turnRecapConfirmed`.
- **Penalty** mechanics (ADR 0009) integrate with recap toggles; issue 38 depends on issue
  37 for the outcome model.
- **Shared device** / **Handoff**: recap confirm is **Describer**-scoped; the Everyone tab
  is passive on the same client (ADR 0007).
- Recap timeout is driven by the server clock (ADR 0002), like **Turn** deadlines and
  **Round** intermission.
- **Local game** engine parity deferred to issues 15/18; Online path ships first.
