# In-memory transient games in a single embedded binary

Games live entirely in server memory with no database or persistence layer, and are
reaped automatically. Online games have 1 hour to reach Play, then 1 hour of no progress
during Play, and Finished games are deleted after 30 minutes. Create is also capped by
`DefaultMaxGames` / `HAT_MAX_GAMES` (1000 by default) so a create flood cannot grow the
map unboundedly. The React/Vite frontend is built to static assets and embedded into the
Go binary via `go:embed`, so the whole app ships and runs as one process serving both
`/ws` and the static assets.

We chose this deliberately. Games are short-lived and disposable, expected load is
modest, and scaling is a non-goal for now. Dropping the datastore and the separate
frontend deploy removes the largest sources of operational and CORS complexity.

## Consequences

- A server restart drops all in-flight games. That is acceptable for a transient party game.
- Memory is the main resource that can leak, so the three reaper TTLs and the admission
  cap are required, not a nicety. Reaping a Finished Game closes sockets without emitting
  `gameEnded` (the Game is already Finished).
- The reaper classifies from a `Snapshot()` so it does not hold the registry lock while
  deciding; delete is compare-and-delete (`DeleteIf`) so a progress bump or stage change
  between snapshot and delete cannot drop a live Game.
- Multiple server instances are not possible without revisiting this, since game state is
  process-local. We accept that trade until load demands otherwise.
