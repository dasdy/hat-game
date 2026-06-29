# Backend package boundaries (incremental)

The Go server currently lives in package `main` under `server/`. Domain types, the in-memory
registry, WebSocket hub, and HTTP handlers share one compilation unit. That worked for early
slices but makes boundaries implicit and slows targeted testing. Issue 51 starts an incremental
split without changing the wire API.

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

**Phase 0 (this slice):** correctness and index fixes inside `main` — join-code map,
`Create` error return, copy-on-scope events, injectable stroke clock, rotation-unit docs.

**Phase 1:** extract `registry` — move `Registry`, guarded mutation helpers, and join/play
command methods. `main` and tests import `github.com/dasdy/hat-game/registry`. No behavior
change; `go test ./... -race` must stay clean.

**Phase 2:** extract `domain` — move `Game`, stage/format enums, and pure helpers
(`rotationUnitIDs`, roster views). Registry holds `*domain.Game`.

**Phase 3:** extract `hub` — WebSocket read/write pumps, event scoping, stroke side-channel.
Registry callbacks stay interface-shaped so the hub does not reach into private Game fields.

Full domain extraction can wait until after the play-state refactor (issue 39) when turn/recap
paths stabilize.

## Consequences

- Each phase is a small PR; wire JSON and error codes stay unchanged (ADR 0004).
- Tests move with the package they exercise; shared fixtures may live in `internal/testutil`.
- Until phase 3 completes, some scoping helpers remain co-located with the hub they serve.
