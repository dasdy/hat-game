# In-memory transient games in a single embedded binary

Games live entirely in server memory with no database or persistence layer, and are
reaped automatically (15 minutes to reach Play; 5 minutes of no-progress during Play).
The React/Vite frontend is built to static assets and embedded into the Go binary via
`go:embed`, so the whole app ships and runs as one process serving both `/ws` and the
static assets.

We chose this deliberately: games are short-lived and disposable, expected load is
modest, and scaling is explicitly a non-goal for now. Avoiding a datastore and a separate
frontend deploy removes the largest sources of operational and CORS complexity.

## Consequences

- A server restart drops all in-flight games. Acceptable for a transient party game.
- Memory is the only resource that can leak, which is why the two reaper timers are
  load-bearing rather than nice-to-have.
- Horizontal scaling (multiple server instances) is not possible without revisiting this,
  since game state is process-local. That trade is accepted until load demands otherwise.
