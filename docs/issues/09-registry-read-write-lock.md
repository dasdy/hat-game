# 09 — Registry read/write lock

## What to build

Replace `Registry`'s `sync.Mutex` with `sync.RWMutex` so read-only lookups do not block each
other. Today every path — including hot read paths like `Get`, `GetByJoinCode`, and
`RosterSnapshot` (every WS connect and resnapshot) — takes an exclusive lock, so concurrent
readers serialize unnecessarily.

**Read paths** (use `RLock` / `RUnlock`):

- `Get`, `GetByJoinCode`, `RosterSnapshot`, `Len`, `Snapshot`

**Write paths** (keep `Lock` / `Unlock`):

- `Create`, `Join`, `Leave`, `RecordProgress`, `Delete`, and any internal helpers that mutate
  the map or a stored `*Game` (e.g. `joinCodeTakenLocked`)

`Snapshot` copies `Game` values under a read lock; the reaper already sweeps that copy without
holding the registry lock, so the existing reap pattern stays valid.

**Pointer safety:** `Get` returns a live `*Game`. Callers that mutate Game fields must either
hold the registry write lock for the mutation or acquire a per-Game lock — document whichever
convention this slice adopts so readers under `RLock` cannot race writers. Prefer keeping
mutations on registry write-locked methods where possible.

The Hub (`server/ws.go`) keeps its own mutex for now; this slice is scoped to the Game registry
only.

## Acceptance criteria

- [ ] `Registry` uses `sync.RWMutex`; read-only methods use `RLock`, mutating methods use `Lock`
- [ ] Concurrent read-only registry calls (e.g. multiple `RosterSnapshot` / `Get` in parallel) do not block each other
- [ ] No data race on the games map or returned `*Game` pointers under the `-race` detector
- [ ] Tests cover concurrent reads (and at least one read/write overlap) for the registry

## Blocked by

- None — can land any time; ideally after 01 stabilizes the registry API so the lock split
  does not churn under active feature work
