# 05 — Single-turn play loop (Round 1, Alias)

## What to build

The core gameplay loop, for one Round (Round 1, Alias — describe with words). On entering
Play, Teams take Turns in round-robin order; within the active Team the Describer role
rotates across Turns. The active Team's other members guess; other Teams watch.

A Turn begins when the Describer taps **Start** (the Entry is hidden until then). The server
owns the clock: it holds the deadline timestamp and clients only render the countdown
(default 60s). The current Entry is revealed **to the Describer only** — guessers and
watchers receive events with the Entry omitted (hard invariant, ADR 0002). The Describer
taps **Got it** to score the Entry (+1 to the Team) and draw the next. There is **no skip**.
When the timer expires, the in-hand Entry returns to the Hat (no steal) and the Turn passes
to the next Team.

The demoable behavior: one Team plays a full 60s Turn — the Describer sees Entries and marks
them, the Team's score ticks up, the timer is consistent across clients, and no other client
ever receives the Entry text.

## Acceptance criteria

- [x] Starting Play moves the Game to the Play stage in Round 1 (Alias); the active rule is shown to the Describer
- [x] Teams take Turns in round-robin order; the Describer rotates within the Team across Turns
- [x] The Describer must tap Start to begin; the Entry is hidden until Start
- [x] The server is the timer authority (holds the deadline; clients render only); the countdown is consistent across clients
- [x] The current Entry reaches the Describer only — verified that guesser/watcher event payloads omit it
- [x] "Got it" scores +1 to the active Team and draws the next Entry; there is no skip control
- [x] On timeout the in-hand Entry returns to the Hat (no steal) and the Turn passes to the next Team
- [x] Tests cover round-robin/describer rotation, server-timer expiry → entry-returns-to-Hat, scoring, and the Entry-secrecy invariant

## Progress

**Complete.** Merged in PR #4. Server play loop in `server/game.go` (`StartPlay`, `StartTurn`,
`GotIt`, `ExpireTurns`) with server-owned deadline in `server/turnclock.go`. Entry secrecy
enforced via per-recipient scoping in `server/scoping.go`. Client play UI and countdown in
`web/src/game/PlayView.tsx`. Tests: `TestStartPlaySetsUpRoundOneTurn`,
`TestDescriberRotatesAcrossTurns`, `TestGotItScoresAndDrawsNext`,
`TestTurnTimeoutReturnsEntryAndPassesTurn`, `TestWSTurnStartedScopesEntryToDescriber`,
`PlayView.test.tsx`, `connection.test.ts`.

## Blocked by

- 04 — Submission phase
