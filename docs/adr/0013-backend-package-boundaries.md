# Backend package boundaries (incremental)

The Go server currently lives in package `main` under `server/`. Domain types, the in-memory
registry, the WebSocket hub, and the HTTP handlers share one compilation unit. That worked for
early slices but leaves boundaries implicit and slows targeted testing. Issue 51 starts an
incremental split without changing the wire API.

## Target packages

| Package | Responsibility | Key types today |
|---------|----------------|-----------------|
| `domain` | Pure game model: Stage, Game, Player, Entry, play transitions with no I/O | `Game`, `Stage`, `PlayFormat`, hat/turn logic |
| `registry` | In-memory store, locking, guarded mutations, join-code index | `Registry`, `Create`, `Join`, play commands |
| `hub` | WebSocket transport: fan-out, scoping, stroke relay, connection lifecycle | `Hub`, `wsConn`, `scopeEventPayload` |
| `main` | HTTP routes, process wiring, embed static assets, reaper tick | `main.go`, `server.go`, `Reaper` |

Dependencies flow one way: `main` → `hub` → `registry` → `domain`. Nothing in `domain` imports
transport or sync primitives beyond what the model needs.

## Phase plan

**Phase 0, this slice.** Correctness and index fixes inside `main`: the join-code map, a
`Create` error return, copy-on-scope events, an injectable stroke clock, and rotation-unit docs.

**Phase 1.** Extract `registry`, moving `Registry`, the guarded mutation helpers, and the join
and play command methods. `main` and the tests import `github.com/dasdy/hat-game/registry`.
There is no behavior change, and `go test ./... -race` must stay clean.

**Phase 2.** Extract `domain`, moving `Game`, the stage and format enums, and the pure helpers
(`rotationUnitIDs`, roster views). The registry holds a `*domain.Game`.

**Phase 3.** Extract `hub`, moving the WebSocket read and write pumps, event scoping, and the
stroke side-channel. Registry callbacks stay interface-shaped so the hub does not reach into
private Game fields.

Full domain extraction can wait until after the play-state refactor (issue 39), when the turn
and recap paths have stabilized.

## Status (2026-09-09, issue 89)

Phase 0 landed with issue 51; phase 1 landed with issue 89, whose preparation is done. Phases 2-3
have not run. Two corrections to the plan above, found by measuring the code:

**The phases are not file moves.** Every candidate file is roughly half `func (g *Game)` and half
`func (r *Registry)` -- `play.go` is 11 and 9, `config.go` 7 and 10, `play_recap.go` 16 and 4.
Phase 1 as written therefore pulls `Game` into `registry` along with `Registry`, and phase 2
splits it back out. Expect to split files, not relocate them; `gopls` move will not do this on
its own. What the code does have is a correct dependency direction already: no `*Game` method
references `Registry`, and `Registry` has no outbound edge to the hub at all, so phase 1 does not
need to invent an interface boundary.

**Packages nest under `server/`, not the repo root.** The import paths in the phase plan above
(`github.com/dasdy/hat-game/registry`) become `.../server/registry` and so on. This keeps the
`./server/...` globs in the Makefile, the lint config and CI working unchanged, and keeps the
`go:embed` of `server/static` colocated with the package that serves it.

Preparation landed ahead of phase 1 (issue 89):

- The protocol-contract scanners walk the tree instead of reading one flat directory, and locate
  the event vocabulary by content rather than by filename. A non-recursive scan would have failed
  open once emission sites moved into a sub-package -- reporting fewer ADR 0004 codes rather than
  erroring.
- `Registry` gained exported construction options (`WithClock`, `WithShuffle`, `WithOrderShuffle`,
  `WithMaxGames`). `main` and the shared test helpers were assigning unexported fields after
  construction, which only compiles while everything is one package.
- The two places a wire DTO was load-bearing in the domain are fixed: `Game` stored its drawing
  canvas as `[]strokeWire` (the JSON DTO *was* the canvas state) and `Registry.ReviseTurnOutcome`
  took the inbound `[]turnLogRevisionCmd`. Both now have a domain type with mapping at the hub
  boundary.
- Lock domains and their acquisition order are documented in one place
  (`server/registry_mutate.go`), the ordering half of issue 90. The order is `Hub.mu` then
  `Registry.mu`, which the code observed but stated only from one side in each of two files.

Preparation landed ahead of phase 2 (issue 89), on the same principle:

- **The domain object no longer builds its own wire views.** This was the phase-2 blocker the
  measurement above missed: counting a file's split by receiver (`func (g *Game)` vs
  `func (r *Registry)`) tells you registry-shaped from shell-shaped code, but not domain-shaped
  from wire-shaped. Twenty-three `*Game` methods were building JSON DTOs -- `buildSnapshot` and
  its eleven `...ForSnapshot` helpers, `turnWire`, `settingsWire`, `scoreboardWire`, `rosterView`
  and the rest. They are free functions taking a `*Game` now (`registry/wire_views.go`), so the
  model is the input to a projection rather than its author.
- The telemetry awards were the sharper case: fourteen callout builders returning wire types out
  of computation that touches no `Game` at all. They return `statCallout`/`gameStats`, projected
  by `gameStatsWire`.
- The shuffle was the last seam pulling pure logic onto the `Registry` receiver, the way the clock
  no longer does. `mergePenaltyHold`, `shuffleHat` and `refillHatFromSealed` take it as a
  parameter; `StartPlay`'s inline rotation shuffle became `Game.shuffledRotationOrder`.
- Issue 90's `...Locked` convention was applied, which settled a question phase 2 would have
  forced anyway: the suffix is right for the five `Registry` helpers that expect the lock, and
  wrong for the ninety-odd `Game` methods, which after phase 2 would be naming a lock in another
  package. That contract is stated once on the `Game` type.

**Wire DTOs stay in `registry`.** Phase 2 puts the mapping on the `registry` side of the cut, so
`domain` needs no wire vocabulary and `registry` keeps the one dependency edge it must have
anyway (its command results embed `TurnWire`, `ScoreboardWire`, `RosterPlayer`). The cost is that
`Game`'s fields stay exported for the mappers to read; the ADR's "fields the other packages don't
need become unexported" is deferred rather than dropped.

## Consequences

- Each phase is a small PR. The wire JSON and error codes stay unchanged (ADR 0004).
- Tests move with the package they exercise. Shared fixtures may live in `internal/testutil`.
- Until phase 3 completes, some scoping helpers stay next to the hub they serve.

## Phase 1 as built (issue 89)

`server/registry` holds `Registry`, the guarded mutation helpers, and -- as the phase plan's own
correction predicted -- `Game` and the outbound wire DTOs, which phase 2 splits back out.
`server/` stays `package main` with the hub, HTTP, reaper, turn clock, and the inbound command
vocabulary. Three things the plan did not anticipate:

- **A third package.** `log.go` served both sides, and its event helpers took `Stage` and
  `gotItBoundary`. Keeping it in `main` would have made registry import main; moving it into
  registry would have put logging under the domain. It became `server/internal/logging`, whose
  helpers take primitives so it can sit below both.
- **`scoping.go` split rather than moved.** Half of it reads `*Game`, half takes `*wsConn`.
  `RecipientView.Conn` turned out to be written and never read, so dropping that field left the
  recipient half free of transport types; only `mayExecuteHostCommand`, `mayExecuteAsPlayer` and
  `recipientView` stayed behind, in `conn_scoping.go`, for phase 3.
- **`commandError` stays unexported.** Seven transport sites asserted on it to read `.Code`. The
  ADR 0004 scanner matches the literal text `commandError{Code:`, so exporting the type would
  have quietly shrunk `testdata/error_codes.json`. `registry.ErrorCode(err)` replaced the
  assertions instead.

Test fixtures could not be shared. The registry's tests are white-box (`package registry`), so
an `internal/testutil` they imported would be an import cycle -- the ADR's suggested home only
works for packages whose tests are black-box. Registry fixtures live in
`registry/fixtures_test.go`; the transport keeps a smaller set in `server/fixtures_test.go`,
written against the exported API. Both files now end in `_test.go`, so the shipped binary no
longer links `testing`.
