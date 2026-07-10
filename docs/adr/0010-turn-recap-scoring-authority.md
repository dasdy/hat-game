# Turn recap as scoring authority

After a **Turn** ends — timer expiry or **Hat** empty mid-**Turn** — the Game enters a
**Turn recap** phase before rotation advances to the next **Team** or **Player**. The
**Describer** reviews every **Entry** touched during that **Turn**, corrects outcomes, and
confirms before play continues.

The server maintains a provisional **turn log** for the ended **Turn**: each row is an
`entryId`, outcome (`got` | `penalty` | `missed` | `neutral`), and optional `guesserId` for
**Free-for-all** **Got it** attribution. **Entry** text in the log is **Describer-only**
(ADR 0002); other clients receive aggregate turn score and running totals only.

`neutral` (issue 67) means **no result**: 0 **Score**, 0 **Penalty**; the **Entry** re-enters
the **Hat** with **no** draw restriction — effectively the deliberate, Describer-chosen twin of
`missed` (`missed` is auto-assigned to the in-hand **Entry** at timeout; `neutral` is a recap
correction). It exists to undo a misclicked **Got it** or **Penalty** cleanly: reclassifying a
provisional **Penalty** to `neutral` reverses the −1 (and lifts the **Penalty hold** draw
restriction, cross-ref ADR 0009); reclassifying a **Got it** to `neutral` reverses the award
(and, in Free-for-all, the **Guesser** credit). The **Describer** may set any row to
`got` / `penalty` / `neutral` in recap; only `missed` is never a revision _target_ (it is
auto-assigned, not chosen).

The in-hand **Entry** at timer expiry always appears in recap as a `missed` row, and that row is
**editable** like any other (issue 68): the Guessers often call an **Entry** out right as the
clock hits zero, and the **Describer** can't tap **Got it** fast enough, so the final **Entry**'s
true outcome must still be recordable. Marking it `got` credits it and keeps it out of the
**Hat**; left as `missed`, the **Entry** returns to the **Hat** on confirm (no steal) — the
timeout no longer returns it eagerly, so **confirm** is the single authority over the **Entry**'s
fate. Unlike a `neutral` revision, a `missed` return preserves any existing draw restriction
(a timeout does not undo a **Penalty**). This does not grant extra guessing time: the server clock
still owns **Turn** end (ADR 0002); only outcome _recording_ changes.

During the live **Turn**, scores update optimistically on each **Got it** and **Penalty**
so guessers see the board move in real time. The recap is the authority for final
per-**Turn** outcomes: the **Describer** may toggle success ↔ **Penalty** or change
credited **Guesser** on **Got it** rows; on `confirmTurnRecap` the server recomputes
cumulative and per-**Round** scores from the confirmed log (avoiding double-count if
outcomes were revised). **Penalty hold** merges and the **Hat** reshuffles on confirm, then
rotation advances (`endTurn`).

Advancement is **Describer**-initiated (`confirmTurnRecap`). Recap editing does not span
**Turn** boundaries; **Round** intermission and **Finished** scoreboards display scores
finalized at the last recap confirm (or at **Round** end when the **Hat** emptied
mid-**Turn**).

**Online** backstops a stuck recap with a server-owned recap timeout (default ~60s,
configurable with other Game timing) that auto-confirms with the current log. **Local play**
has no such per-recap timeout: the client owns the clock (ADR 0006), so recap carries no
deadline (`recapDeadline` is `null` locally) and waits for the **Describer**'s confirm; the
existing client no-progress reaper (`lastProgressAt`, ~1 hour) is the only backstop. Otherwise
the Local recap mirrors online — same outcome model, score recompute, **Penalty hold** merge,
**Hat** reshuffle, and rotation on confirm.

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
- `neutral` rows (issue 67) return their **Entry** to the **Hat** unrestricted on confirm —
  a confirm-time pass parallel to the **Penalty hold** rebuild — and, like revised **Penalties**,
  a `neutral` **Entry** re-entering the **Hat** can revert a **Round**/**Game** boundary back to a
  plain rotation (the **Round** isn't over). Both engines share this effect.
- `missed` rows (issue 68) get a matching confirm-time pass: a row left `missed` returns its
  **Entry** to the **Hat** (restriction preserved), while a `missed`→`got` revision keeps it out.
  Because a recap edit can now both refill _and_ empty the **Hat**, confirm recomputes the
  **Round**/**Game** boundary from the settled **Hat** rather than trusting the boundary predicted
  when recap opened — so crediting the final timed-out **Entry** ends the **Round** (or finishes
  the **Game**) instead of continuing an empty **Turn**. Both engines share this effect.
- **Shared device** / **Handoff**: recap confirm is **Describer**-scoped; the Everyone tab
  is passive on the same client (ADR 0007).
- Recap timeout is driven by the server clock (ADR 0002), like **Turn** deadlines and
  **Round** intermission — **online only**.
- **Local game** engine reaches parity in issue 76: it drives the same `recap` phase,
  `reviseTurnOutcome` / `confirmTurnRecap` commands, and scoring/**Hat**/**Penalty hold**
  effects. The only difference is timing: no server recap timeout (client owns the clock, ADR
  0006), so `recapDeadline` stays `null` locally and a stuck recap is backstopped by the
  client no-progress reaper rather than an auto-confirm.
