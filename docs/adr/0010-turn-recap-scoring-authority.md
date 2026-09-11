# Turn recap as scoring authority

> **Draw restrictions superseded by [ADR 0018](0018-penalty-restriction-turn-scoped.md).** Where
> this ADR says an Entry re-enters the Hat "with no draw restriction", or that a `missed` return
> "preserves any existing draw restriction", read instead that every Entry re-enters the Hat
> unrestricted. The recap outcome model, the score recompute, and the Penalty hold are unchanged.
>
> **Easy Penalty mode (ADR 0014).** When `PenaltyMode` is Easy, recap cannot assign `penalty`.
> Both engines answer `INVALID_OUTCOME`. The Describer may set rows to `got` or `neutral` only
> (plus leaving an auto-assigned `missed` unchanged or turning it into `got`). The "any row to
> `got`, `penalty`, or `neutral`" sentence below applies to Hard only.
>
> **Round advance amended by [ADR 0016](0016-carry-remaining-time-into-next-round.md).** Recap
> still runs after timeout or `hatEmpty`, but confirm does not always rotate to the next unit.
> On `hatEmpty` for a non-final Round, confirm keeps the same unit with leftover time and no
> intermission. Scores always finalize at recap confirm (or the Online recap timeout), never
> via a separate mid-Turn empty path that skips recap.

After a Turn ends, by timer expiry or by the Hat emptying mid-Turn, the Game enters a **Turn
recap** phase before play continues. The Describer reviews every Entry touched during that
Turn, corrects outcomes, and confirms before the Game advances (rotation, same-unit carry, or
Finished).

The server maintains a provisional turn log for the ended Turn. Each row holds an `entryId`, an
outcome (`got`, `penalty`, `missed`, or `neutral`), and an optional `guesserId` for Free-for-all
**Got it** attribution. Entry text in the log is Describer-only (ADR 0002); other clients receive
the aggregate turn score and running totals only.

`neutral` (issue 67) means no result: 0 Score and 0 Penalty, with the Entry re-entering the Hat.
It is the deliberate, Describer-chosen twin of `missed`, which is auto-assigned to the in-hand
Entry at timeout where `neutral` is a recap correction. It exists to undo a misclicked **Got it**
or **Penalty** cleanly. Reclassifying a provisional Penalty to `neutral` reverses the −1 and
lifts the Penalty hold; reclassifying a **Got it** to `neutral` reverses the award, and in
Free-for-all the Guesser credit too. In Hard mode the Describer may set any row to `got`,
`penalty`, or `neutral` in recap. In Easy mode `penalty` is rejected (`INVALID_OUTCOME`,
ADR 0014). Only `missed` is never a revision *target*, because it is auto-assigned
rather than chosen.

The in-hand Entry at timer expiry always appears in recap as a `missed` row, and that row is
editable like any other (issue 68). Guessers often call an Entry out right as the clock hits
zero and the Describer cannot tap **Got it** fast enough, so the final Entry's true outcome must
still be recordable. Marking it `got` credits it and keeps it out of the Hat; left as `missed`,
the Entry returns to the Hat on confirm, with no steal. The timeout no longer returns it eagerly,
so confirm is the single authority over the Entry's fate. This grants no extra guessing time: the
server clock still owns Turn end (ADR 0002), and only outcome *recording* changes.

During the live Turn, scores update optimistically on each **Got it** and **Penalty** so guessers
see the board move in real time. The recap is the authority for final per-Turn outcomes. The
Describer may toggle success and Penalty, or change the credited Guesser on **Got it** rows, and
on `confirmTurnRecap` the server recomputes cumulative and per-Round scores from the confirmed
log, which avoids double-counting when outcomes were revised. The Penalty hold merges and the Hat
reshuffles on confirm, then the Game advances per ADR 0016 (same-unit carry on `hatEmpty`, or
rotation / intermission on timeout).

Advancement is Describer-initiated (`confirmTurnRecap`). Recap editing does not span Turn
boundaries. Round intermission and Finished scoreboards display the scores finalized at the last
recap confirm.

Online backstops a stuck recap with a server-owned recap timeout, roughly 60s by default via
`GameParams.RecapDuration` at Create (not a lobby `updateSettings` knob), which auto-confirms
with the current log. Local play has no such per-recap timeout. The client owns the clock
(ADR 0006), so recap carries no deadline
(`recapDeadline` is `null` locally) and waits for the Describer's confirm; the existing client
no-progress reaper (`lastProgressAt`, roughly 1 hour) is the only backstop. Otherwise the Local
recap mirrors online, with the same outcome model, score recompute, Penalty hold merge, Hat
reshuffle, and advance on confirm.

We rejected making recap optional or client-only, because post-hoc correction is part of the
honor-system social contract, where players agree on what counted, and the toybox reference
treats recap as a first-class pause between Turns.

## Consequences

- A new Turn phase, `recap`, included in `turnWire.Phase`. Play does not leave recap until confirm
  or the Online recap timeout.
- New commands: `confirmTurnRecap`, and `reviseTurnOutcome` per entry or in batch before confirm.
  New events: `turnRecap`, scoped per recipient, and `turnRecapConfirmed`.
- Penalty mechanics (ADR 0009) integrate with the recap toggles. Issue 38 depends on issue 37 for
  the outcome model.
- `neutral` rows (issue 67) return their Entry to the Hat on confirm, a confirm-time pass parallel
  to the Penalty hold rebuild. Like a revised Penalty, a `neutral` Entry re-entering the Hat can
  revert a Round or Game boundary back to a plain rotation, because the Round is not over. Both
  engines share this effect.
- `missed` rows (issue 68) get a matching confirm-time pass. A row left `missed` returns its Entry
  to the Hat, while a `missed` to `got` revision keeps it out. Because a recap edit can now both
  refill *and* empty the Hat, confirm recomputes the Round and Game boundary from the settled Hat
  rather than trusting the boundary predicted when recap opened. Crediting the final timed-out
  Entry therefore ends the Round, or finishes the Game, instead of continuing an empty Turn. Both
  engines share this effect.
- Shared device and Handoff: recap confirm is Describer-scoped, and the Everyone tab is passive on
  the same client (ADR 0007).
- The server clock drives the recap timeout (ADR 0002), as it does Turn deadlines and Round
  intermission. Online only.
- The **Local game** engine reaches parity in issue 76. It drives the same `recap` phase, the same
  `reviseTurnOutcome` and `confirmTurnRecap` commands, and the same scoring, Hat, and Penalty hold
  effects. The only difference is timing: there is no server recap timeout because the client owns
  the clock (ADR 0006), so `recapDeadline` stays `null` locally and the client no-progress reaper
  backstops a stuck recap instead of an auto-confirm.
