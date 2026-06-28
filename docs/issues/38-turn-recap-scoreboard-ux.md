# 38 — Turn recap & toybox-style scoreboard UX

## What to build

Replace the abrupt **Turn** handoff and plain scoreboard lists with toybox-style summary
screens (reference: `web/src/toybox/screens.tsx` — `RecapScreen`, `RoundScoreScreen`,
`FinalScreen`). Depends on issue 37 for **Penalty** outcomes in the turn log; **Got it** /
missed editing ships in the same slice.

**Server — Turn recap** (ADR 0010):

- Add `recap` to **Turn** phases (`turnPhaseRecap`); rotation does not advance until recap
  confirms.
- Track per-**Turn** `TurnLog` (entry ID + text for Describer snapshot only, outcome:
  `got` | `penalty` | `missed`, optional `guesserId` for **FFA**).
- `turnEnded` / **Hat**-empty transitions enter recap instead of calling `endTurn` immediately.
- New commands: `confirmTurnRecap` (**Describer**); `reviseTurnOutcome` (per-entry or batch)
  before confirm.
- On confirm: recompute scores from log, merge **Penalty hold**, reshuffle **Hat**, then
  `endTurn`.
- Recap timeout backstop on server clock (default ~60s, configurable).
- Events: `turnRecap` (per-recipient scoped), `turnRecapConfirmed` → next `awaitingStart`.
- **FFA:** Describer can change credited **Guesser** per `got` Entry in recap.

**Client — Turn recap UI:**

- New `TurnRecapView` (port layout from `RecapScreen`): Describer tab (word list, toggle
  penalty/success, missed styling for timeout Entry), Everyone tab (secret-words message +
  turn score), sidebar with running score comparison, words-returning count, **Next turn**
  button.
- Wire into `PlayView.tsx` when `turn.phase === 'recap'`.
- Reuse `Sticker` / `ChunkyButton` from `toybox/ui.tsx`.

**Client — Round intermission & Finished redesign:**

- Upgrade `Intermission` in `PlayView.tsx` to column bar charts (`ScoreColumn` pattern):
  team/player color, height proportional to round subtotal, per-member chips in **Teams**
  mode.
- Upgrade `FinishedView.tsx` to `FinalScreen`-style columns with per-**Round** breakdown
  under each bar.
- Keep server-timed round auto-advance (issue 06); visual/interaction change only.

**i18n:** promote `toybox.recap.*`, `toybox.round.*`, `toybox.final.*` patterns into
`flow.recap.*`, `flow.intermission.*`, `flow.finished.*` (en + uk).

The demoable behavior: a **Turn** ends into recap — the Describer reviews words, toggles a
**Penalty**, confirms; the next **Turn** starts. Between **Rounds**, bar-chart intermission;
at **Finished**, bar-chart totals with per-**Round** breakdown.

## Acceptance criteria

- [ ] **Turn** ends into a recap phase; next **Turn** does not start until Describer confirms (with server timeout backstop)
- [ ] Describer sees per-Entry list for the **Turn**; can mark Entries as success, **Penalty**, or missed (timeout)
- [ ] **FFA:** Describer can change which **Guesser** received credit for each successful Entry
- [ ] Non-Describers see aggregate turn score and running totals only — no Entry text (ADR 0002)
- [ ] Confirmed recap finalizes scores, merges **Penalty hold**, reshuffles **Hat**, advances rotation
- [ ] Round intermission shows bar-chart score columns (**Teams** and **FFA**)
- [ ] **Finished** screen shows bar-chart columns with per-**Round** breakdown
- [ ] **Shared device** / **Handoff**: recap confirm remains Describer-scoped; Everyone tab for non-Describers on same device
- [ ] Tests: server recap state machine, score recompute on edit, **FFA** guesser revision, client recap + bar chart render smoke tests

## Blocked by

- 37 — Penalty / fail entry (recap **Penalty** toggles need the server outcome model)

## Notes

- ADR 0010 must land with or before this issue.
- **Local game** engine parity tracked separately (issues 15/18); acceptance criteria target
  Online + production client first.
- Recap phase lifecycle consolidated in [issue 39](39-play-state-refactor.md).
