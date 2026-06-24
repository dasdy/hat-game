# 15 — Local Play (Rounds, Turns, Finished)

## What to build

Extend the local game engine through **Play** and **Finished**, completing the **Local
game** lifecycle. Same rules as online issues 05–06: three **Rounds** (Alias → Charades per
ADR 0003 → one-word Alias), round-robin **Turns**, Describer rotation within the active
**Team**, server-equivalent timer semantics (deadline held in the engine; UI renders
countdown), **Got it** scoring, timeout returns in-hand **Entry** to the **Hat** (no
steal), round auto-advance after scoreboard intermission.

**Play Handoffs:** before each **Turn**, ready splash shows who should take the phone; tap
activates the **Describer** as **Active Player** before secret **Entry** text is delivered.
Guessers and watchers receive events with the **Entry** omitted — same hard invariant as
ADR 0002, enforced in the engine.

**Timer authority** is the local engine (ADR 0006). No cross-client clock sync needed.

On **Finished**, show the final scoreboard; when the user returns to splash, wipe persisted
**Local game** state. **Resume** on splash applies only to in-progress games
(**Configuration**, **Submission**, or **Play**).

The demoable behavior: complete a full **Local game** on one phone — pass-around Submission,
three **Rounds** of **Turns** with ready-splash **Handoffs**, cumulative **Score** on the
final board — refresh mid-**Play** and **Resume** continues; dismiss the final board and
storage is empty.

## Acceptance criteria

### Play loop

- [ ] **Play** starts in Round 1 (Alias); active rule shown to **Describer**
- [ ] **Teams** take **Turns** in round-robin order; **Describer** rotates within the **Team**
- [ ] **Describer** taps Start; **Entry** hidden until Start
- [ ] Engine holds turn deadline; UI renders countdown; expiry returns in-hand **Entry** to **Hat** and advances **Turn**
- [ ] Current **Entry** reaches **Describer** only — guesser/watcher views omit it
- [ ] **Got it** scores +1 and draws next **Entry**; no skip control
- [ ] **Hat** empty mid-**Turn** ends **Turn** immediately; next **Round** refills **Hat** and continues rotation
- [ ] After round scoreboard intermission, next **Round** auto-advances (Host does not gate)
- [ ] Round 2 follows ADR 0003 (Charades-only for **Local games** in v1); Round 3 is one-word Alias

### Handoff

- [ ] Ready splash before each **Turn** requires tap to `activatePlayer` before Describer-scoped data flows
- [ ] `activatePlayer` rejected mid-**Turn**

### Finished & persistence

- [ ] Three **Rounds** complete → **Finished** stage with final scoreboard (cumulative + per-Round subtotals)
- [ ] Dismissing the scoreboard (return to splash) clears persisted **Local game** state
- [ ] **Resume** after dismiss is not offered for a completed game
- [ ] **Resume** mid-**Play** restores **Turn**, **Hat**, and **Scores** correctly

### Tests

- [ ] Round-robin and Describer rotation
- [ ] Timer expiry → Entry returns to **Hat**
- [ ] Entry-secrecy invariant in engine event payloads
- [ ] Round boundary when **Hat** empties mid-**Turn**
- [ ] Finished → dismiss → storage cleared
- [ ] Persist → Resume mid-**Play**

## Blocked by

- 14 — Local lobby & Submission

## Notes

- Drawing-round canvas sync (ADR 0005) does not apply — single device, Charades-only per
  ADR 0003 for v1.
- **Protocol freeze:** event types and payloads must match `web/src/game/protocol.ts` as
  stabilized by online issues 01–06; do not add local-only wire shapes.
- Online **Shared device** Play Handoff UI (issue 10, ready splash from issue 05) should
  reuse the same screens; only the transport differs.
