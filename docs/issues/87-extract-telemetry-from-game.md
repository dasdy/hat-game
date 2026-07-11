# 87 — Extract telemetry/stats subsystem from the Game struct (Go)

## Context

`server/telemetry.go` (723 lines) is the fun-stats/awards subsystem
([79](done/79-entry-guessing-telemetry-and-finish-stats.md),
[80](done/80-finished-screen-stats-surface-and-player-awards.md),
[84](done/84-more-finished-awards.md)): per-entry/per-describer records plus ~15 award "callout"
builders (`bestDescriberCallout`, `clutchCallout`, `picassoCallout`, …) assembled by
`buildGameStats`. All of it hangs off the `*Game` receiver, and its state lives inside the `Game`
struct itself (`EntryStats`, `DescriberStats` around `server/domain.go:313-320`).

## Problem

`Game` (`server/domain.go:178`) is the server's god-struct — ~44 fields and 99 methods spanning
lobby, roster, play engine, strokes, recap, *and* telemetry. Telemetry is its largest cohesive,
purely-derived chunk, yet it is welded in with no seam: `turn_close.go:53` calls
`foldTurnTelemetry()`, `turn_close.go:81,92,123` call `captureUnguessedAtRoundEnd()`,
`turn_phase.go:42` and `hat_draw.go:27` call `captureDrawingPoints()`, `play.go:61-62`
initializes the stat maps inline, `play.go:387` mutates `describerStat(...).PenaltyCount++`
directly, and `snapshot.go:162` / `dev.go` read and seed it. Every new award grows the game
engine's receiver set, stats bugs and rule bugs share one blast radius, and the planned `domain`
package extraction (ADR [0013](../adr/0013-backend-package-boundaries.md), picked up in
[89](89-resume-adr-0013-package-extraction.md)) would drag 700+ lines of scoring trivia into the
pure game model.

## Acceptance criteria

- [ ] Telemetry state moves out of `Game` into a dedicated type (e.g. `gameTelemetry`) owned by
      the game but opaque to it — play/recap/turn-close code interacts through a narrow set of
      fold hooks (turn folded, round ended, drawing points, penalty applied) instead of reaching
      into stat maps.
- [ ] The ~15 callout builders and `buildGameStats` become methods of the telemetry type;
      `Game`'s method count drops accordingly and no rule-engine file mutates telemetry fields
      directly (today's direct spots: `play.go:61-62`, `play.go:387`).
- [ ] Recording stays where the rules fire (recap confirm remains the authority, ADR
      [0010](../adr/0010-turn-recap-scoring-authority.md)); no behavior or wire change —
      `gameStatsWire`/`statCalloutWire` output is byte-identical for existing tests.
- [ ] `telemetry_test.go` exercises the telemetry type through its hook surface rather than by
      poking `Game` fields, and `go test ./server/ -race` stays clean.
- [ ] Header comment on the new type notes the parity contract with the mirrored TS subsystem
      (`web/src/local/engine/telemetry.ts`) — see [86](86-cross-engine-parity-harness.md).

## Blocked by

- None. (Do after [86](86-cross-engine-parity-harness.md) if possible, so parity fixtures guard
  the move; before [89](89-resume-adr-0013-package-extraction.md), which it unblocks.)

## Notes

- The TS engine has the same shape mirrored (`web/src/local/engine/telemetry.ts`, 585 lines) but
  it is already a standalone module there; this slice brings the Go side to the same structure.
- Keep the seam mechanical (plain method calls on an owned struct), not an interface/observer —
  there is exactly one implementation and the goal is separation, not pluggability.
