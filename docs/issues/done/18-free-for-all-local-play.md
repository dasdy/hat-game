# 18 — Free-for-all: Local Play

## What to build

Mirror issue 17 in the **Local game** engine (ADR 0006): when Play format is
**Free-for-all**, the in-process engine applies the same rules — Player round-robin
**Turns**, all non-Describers as guessers, asymmetric **Score** on attributed **Got it**
(+2 Describer, +1 credited Guesser), Player scoreboards, and per-Player round-boundary
pointer
carry-over (ADR 0008).

**Configuration** for FFA is covered in issue 16 (flat roster, no Team assignment on the Host
screen). **Submission** and **Play** **Handoff** sequences are unchanged — author-private
Entries and Describer-private Entry text still require `activatePlayer` on the ready splash.

The demoable behavior: **Play on this device** with three local seats, Free-for-all
selected, each Player writes Entries via Handoff, then Play runs with +2/+1 scoring on each
attributed **Got it** and every non-Describer guessing during each Turn.

## Acceptance criteria

- [x] Local engine honors **Free-for-all** Play format end-to-end (Configuration through Finished)
- [x] Player round-robin **Turns**, guesser scoping, and Describer-only **Entry** delivery match issue 17 semantics
- [x] Asymmetric **Score** on attributed **Got it** (+2 Describer, +1 credited Guesser); Player scoreboards with per-Round subtotals
- [x] Round-boundary pointer carry-over per Player
- [x] **Handoff** before Describer secrets and author-private Submission unchanged
- [x] **Teams** Local play behavior unchanged (regression)
- [x] Tests cover FFA play path and Teams regression in the local engine

## Blocked by

- 15 — Local Play
- 16 — Free-for-all: Configuration & lobby
- 17 — Free-for-all: Online Play

## Notes

- Turn recap parity remains deferred in the local transport (`LocalEngineTransport.ts`);
  the local engine skips recap and advances directly to `turnEnded`/`roundEnded`, matching
  issue 15 scope.
