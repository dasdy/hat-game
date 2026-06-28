# 14 — Local lobby & Submission

## What to build

The TypeScript **local game engine** through **Configuration** and **Submission**, wired
into the unified `GameView` fold via `LocalEngineTransport` (ADR 0006). Online play
continues to use `WsTransport`; both implement the same narrow interface (`snapshot` +
`subscribe(events)` + `send(command)`).

**Configuration:** the Host (first Player) sets up the entire roster from one screen —
all nicknames and Team assignments — without **Handoff**. No `addPlayer` wire flow (issue 10);
seats are local only. Host commands (settings, team assign, roster lock) are accepted
regardless of **Active Player**, matching issue 10's Host hybrid scoping.

**Submission:** roster locks → **Submission** stage. Each Player writes up to N **Entries**
via **Handoff**: ready splash → tap to activate as that Player → private entry form →
neutral screen before the next Player. Author-private **Entry** text is scoped to the
**Active Player** (same invariant as ADR 0002, enforced in the engine rather than on the
wire). Live submission progress is visible to the Host. **Partial seal** applies: the Host
starts **Play** at any time and the **Hat** seals with whatever **Entries** exist.

Persist engine state through issue 13's storage on every meaningful transition so **Resume**
works mid-Submission.

The demoable behavior: tap **Play on this device**, Host adds four Players and assigns two
Teams, locks roster, passes the phone so each Player writes Entries privately, Host sees
progress climb, starts **Play** early — engine state survives a tab refresh mid-Submission.

## Acceptance criteria

### Engine & transport

- [x] `LocalEngineTransport` emits the same shaped domain events the online reducer expects
- [x] Commands (`lockRoster`, `submitEntry`, `startPlay`, `activatePlayer`, etc.) dispatch in-process to the local engine
- [x] Engine validates every command against the current **Stage** and rejects out-of-stage commands

### Configuration

- [x] Host creates a **Local game** and is the first Player
- [x] Host adds all Player nicknames and assigns **Teams** from one screen — no **Handoff** during **Configuration**
- [x] Host can adjust settings (N, turn length, team count) before roster lock
- [x] Host locks roster → **Submission**; roster and settings frozen

### Submission & Handoff

- [x] `activatePlayer` switches **Active Player** at Handoff-safe points; rejected mid-flow where secrets would leak
- [x] Each **Active Player** sees only their own **Entries**; others see submission progress only
- [x] Host can start **Play** at any time; **Hat** seals with partial seal semantics
- [x] Sealed **Entries** are anonymized in the **Hat**
- [x] Engine state persists and **Resume** restores mid-Submission

### Tests

- [x] Host-only Configuration: roster and teams without Handoff
- [x] Submission Handoff: Entry text visible only to **Active Player** after activation
- [x] Partial seal: Hat contents match submitted Entries when Host starts early
- [x] Out-of-stage command rejection
- [x] Persist → Resume round-trip mid-Submission

## Blocked by

- 13 — Local play offline shell (entry point, persistence, idle reaper)

## Notes

- **Protocol freeze:** complete online issues 01–06 (or at minimum 01–05) before substantial
  `LocalEngineTransport` / reducer work here. `web/src/game/protocol.ts` is the shared event
  vocabulary (ADR 0006); evolving it in parallel with a growing local engine risks rework.
  A stub engine in issue 13 is fine; full Configuration/Submission events land once the
  online protocol through Play is defined.
- Issue 10 defines **Handoff** and **Active Player** semantics for online **Shared device**
  play; this issue mirrors those semantics locally without `addPlayer`, `reclaimSeats`, or
  multi-seat WebSocket binding.
- Host-configurable settings (issue 08) should use the same bounds when wired; defaults
  apply until then.
