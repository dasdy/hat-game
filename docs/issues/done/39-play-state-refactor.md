# 39 — Play-state refactor (penalty & recap foundation)

## Context

Issues [37](37-penalty-fail-entry.md) and [38](38-turn-recap-scoreboard-ux.md) add **Penalty**
hold, draw restrictions, and a **Turn recap** phase on top of the current play engine in
`server/play.go`. ADR 0009 and ADR 0010 describe mechanics that cut across turn lifecycle,
scoring, hat draw logic, and event scoping. The play loop today is a flat sequence of
methods (`StartTurn`, `GotIt`, `ExpireTurns`, `endTurn`, round-boundary helpers) with
turn phase encoded implicitly in scattered flags rather than an explicit state machine.

## Problem

Code review found that penalty hold, restricted re-draw, and recap confirmation will not
fit cleanly into the current structure without tangled conditionals and duplicated
turn-close paths. Shipping 37/38 on top of today's engine risks regressions in timeout,
round-boundary, and **Hat**-empty behavior, and makes client fold logic harder to extend
(`PlayView` already branches on implicit phase combinations).

## Proposed approach

Refactor the server play engine around an explicit **Turn phase** model (e.g.
`awaitingStart` → `inProgress` → `recap` → closed) and a single turn-close pipeline
that handles score finalize, **Penalty hold** merge, **Hat** reshuffle, and rotation
advance. Extract hat-draw and restriction filtering into one place so penalty restrictions
(ADR 0009) are not reimplemented in multiple draw sites.

On the client, align `connection.ts` / `PlayView` routing with named phases so recap and
penalty UI plug in without more mega-component conditionals. Keep wire shapes stable;
this slice is structural only. Land before or in tight coordination with 37 — 38 remains
blocked on 37.

## Acceptance criteria

- [x] Server play engine models **Turn** phases explicitly; phase transitions are centralized
- [x] A single turn-close path handles normal end, timeout, and recap-confirm (stub ok until 38)
- [x] Hat draw and draw-restriction filtering live in one module callable from `GotIt`, `Penalty`, and `StartTurn`
- [x] Existing play-loop tests pass unchanged (behavior-preserving refactor)
- [x] New tests cover phase transitions and prove timeout / round-boundary / hat-empty paths still use the shared close pipeline
- [x] Client fold exposes a stable `turn.phase` (or equivalent) that `PlayView` can route on without nested ad-hoc flags
- [x] Issues 37 and 38 notes reference this refactor as the intended foundation

## Blocked by

- None — should land before or alongside issue 37

## Notes

- Do not change protocol event names in this slice unless required for phase visibility; prefer snapshot fields.
- **Local game** engine (issues 14–15) should mirror the same phase model when Play lands locally.

## Progress

**Complete.** Merged in PR #65. Server: `TurnPhase` on `Game` (`server/domain.go`);
phase helpers in `server/turn_phase.go`; hat draw/restrictions in `server/hat_draw.go`;
shared close pipeline in `server/turn_close.go` (`closeTurnIntoRecap`, `confirmTurnClose`).
Client: `turn.phase` folded in `web/src/game/foldGameEvent.ts`; `playRoute()` in
`web/src/game/playPhase.ts` routes `PlayView` branches. Tests: `server/play_phase_test.go`,
existing play-loop suites unchanged.
