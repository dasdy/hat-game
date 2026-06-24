# 07 — Lifecycle reapers & "game ended"

## What to build

The memory-safety layer that makes the in-memory design safe to leave running (ADR 0001).
Two reapers:

- **Pre-play cap:** a Game must reach the Play stage within 15 minutes of creation (covering
  Configuration + Submission). Otherwise it is reaped.
- **Play no-progress cap:** during Play, a 5-minute clock is reset by any progress event —
  Turn started, Entry guessed, Turn ended, Round advanced. If it elapses with no progress
  the Game is reaped. Normal play never trips it; a held Turn nobody starts, or a fully
  empty Game, does.

This slice also makes explicit the **held-turn** behavior: if the active Team has no
available Describer (disconnected past grace, or present but never taps Start), the Turn
simply waits — the 5-minute reaper is the only backstop (no auto-skip in v1).

Reaping removes the Game from the in-memory registry and pushes a "game ended" message to
any connected clients, which show an ended state.

The demoable behavior: leave a freshly created Game idle in the lobby past 15 minutes, or
stall a Turn during Play for 5 minutes, and the Game is reaped with connected clients shown
"game ended".

## Acceptance criteria

- [ ] A Game that has not reached Play within 15 minutes of creation is reaped
- [ ] During Play, a 5-minute no-progress clock is reset by turn-start, correct-guess, turn-end, and round-advance events
- [ ] A Game with no progress for 5 minutes during Play is reaped
- [ ] A held Turn (no available Describer) waits rather than auto-skipping; only the reaper ends it
- [ ] Reaping frees the Game from memory and pushes "game ended" to connected clients, which render an ended state
- [ ] Tests cover both caps (including the progress-event clock reset) and the reaped-game "game ended" push

## Progress

Most of this slice landed early with the ADR 0001 lifecycle layer (`server/reaper.go`,
`Registry.RecordProgress`, `Hub.GameEnded`). What remains is wiring `RecordProgress` from
gameplay progress events (issue 05 onward), held-turn documentation in tests, and acceptance
verification once Play exists.

- Done: pre-play 15-minute cap; play no-progress 5-minute cap skeleton; reaping removes the
  Game and pushes `gameEnded` to connected clients; `RecordProgress` API on the registry.
- Remaining: gameplay calls `RecordProgress` on turn-start, correct-guess, turn-end, and
  round-advance; tests for progress-event clock reset and held-turn behavior during Play.

## Blocked by

- 05 — Single-turn play loop (Round 1, Alias)
