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

## Consequences

- Each phase is a small PR. The wire JSON and error codes stay unchanged (ADR 0004).
- Tests move with the package they exercise. Shared fixtures may live in `internal/testutil`.
- Until phase 3 completes, some scoping helpers stay next to the hub they serve.
