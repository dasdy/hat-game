# 59 — Decompose localEngine.ts monolith

## Context

`web/src/local/localEngine.ts` is a single 1611-line module holding the entire local rule engine:
stage transitions, turn mechanics, rotation, scoring, hat management, and event-envelope building.
It is the largest source file in the web tree and the hardest to reason about for parity against
the Go online engine.

## Problem

The size makes correctness review (e.g. the drawable-empty divergence in
[58](58-local-drawable-empty-turn-resolution.md)) and parity verification against the Go engine
slow and error-prone. Several smaller frontend slices have already split large modules
([26](done/26-split-lobbyview.md), [41](done/41-split-connection-ts.md)); the local engine is the
remaining outlier.

## Acceptance criteria

- [x] `localEngine.ts` is split into focused modules with clear responsibilities, e.g.:
      flow/stage transitions, turn mechanics, rotation, scoring, hat management, event generation
      — now `web/src/local/engine/{types,util,lifecycle,persistence,rotation,hat,scoring,view,flow,guards,lobbyCommands,playCommands,dispatch}.ts`
- [x] Public API consumed by `useLocalGame.ts` / `LocalEngineTransport.ts` is unchanged (pure
      refactor; `web/src/game/protocol.ts` remains the shared UI/wire contract) — `localEngine.ts`
      is now a barrel re-exporting the same surface, so no consumer or test imports changed
- [x] No behavior change; existing `localEngine.test.ts` passes unmodified (or is split alongside)
- [x] Each new module has a header comment noting which rules it owns and any ADR 0006 intentional
      gaps (no Turn recap, no drawing in v1)
- [x] Cross-engine scoring numbers documented as a single source of truth: `engine/scoring.ts`
      exports a `SCORING` constants block mirroring `server/play.go` (see notes / issue 65)

## Blocked by

- None (but easier to land after [58](58-local-drawable-empty-turn-resolution.md) so the fix
  isn't rebased across a large move)

## Notes

- Cross-engine scoring numbers (Teams +1; FFA +2 describer / +1 guesser) are implemented twice
  (`server/play.go` ~220-236 and the local scoring path). Consider documenting them as a single
  source of truth (shared constants/spec note) while splitting the scoring module — see
  [65](65-style-consistency-cleanup.md).
