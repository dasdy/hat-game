# Backend package boundaries (incremental)

The Go server used to live in package `main` under `server/`. Domain types, the in-memory
registry, the WebSocket hub, and the HTTP handlers shared one compilation unit. That worked for
early slices but left boundaries implicit and slowed targeted testing. Issue 51 started an
incremental split without changing the wire API. Issue 89 finished the split.

## Target packages

| Package | Responsibility | Key types today |
|---------|----------------|-----------------|
| `domain` | Pure game model: Stage, Game, Player, Entry, play transitions with no I/O | `Game`, `Stage`, `PlayFormat`, hat/turn logic |
| `registry` | In-memory store, locking, guarded mutations, join-code index, wire DTO projections, per-recipient secrecy | `Registry`, `Create`, `Join`, play commands, `ScopeEventPayload` |
| `hub` | WebSocket transport: fan-out, stroke relay, connection lifecycle; calls registry scoping | `Hub`, `wsConn` |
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

## Status (2026-09-10, issue 89)

Phase 0 landed with issue 51; phases 1, 2 and 3 landed with issue 89. The split is complete: the
dependency direction the phase plan named is now compiler-enforced. Two corrections to the plan
above, found by measuring the code:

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
  (`server/registry/registry_mutate.go`), the ordering half of issue 90. The order is `Hub.mu` then
  `Registry.mu`, which the code observed but stated only from one side in each of two files.
  Issue 90 later added `lockedGame` in that same file: expect-lock Registry helpers take the view
  so calling them with a raw `*domain.Game` from `Get` is a compile error.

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

**Wire DTOs stay in `registry`.** (Phase 3 finished this: the outbound event payloads are typed
structs in `registry/wire_events.go` now, not hand-rolled maps at the broadcast sites.) Phase 2
puts the mapping on the `registry` side of the cut, so
`domain` needs no wire vocabulary and `registry` keeps the one dependency edge it must have
anyway (its command results embed `TurnWire`, `ScoreboardWire`, `RosterPlayer`). The cost is that
`Game`'s fields stay exported for the mappers to read; the ADR's "fields the other packages don't
need become unexported" is deferred rather than dropped.

## Consequences

- Each phase was a small PR. The wire JSON and error codes stayed unchanged (ADR 0004).
- Tests moved with the package they exercise. Shared fixtures live in `server/internal/testutil`.
- Connection-side Host and Active Player gates live in `server/hub/conn_scoping.go`.
  Per-recipient secrecy for snapshots and events lives in `server/registry/scoping.go`
  (`ScopeEventPayload`, `scopeSnapshot`).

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


## Phase 2 as built (issue 89)

`server/domain` holds the pure model: `Game`, `Player`, `Team`, `HatEntry`, the five enums and
the rules that move them. It imports `errors`, `fmt`, `maps`, `math`, `slices`, `strings` and
`time`, and nothing else -- no transport, no HTTP, no logging, no store, and no `crypto/rand`. `server/registry` keeps the
lock, the guarded mutation helpers, the command methods, and the outbound wire DTOs with their
projections. `main` imports `domain` directly; there is no alias shim in `registry`, because the
ADR's point is a boundary `main` can see.

Five things the phase plan did not anticipate:

- **The file layout mirrors the TypeScript engine, not the old Go files.** Counting a file's
  split by receiver said which files were mixed but not how the pure half should be organized.
  `web/src/local/engine/` already had the answer -- `hat`, `rotation`, `scoring`, `recap`,
  `flow`, `telemetry`, `lifecycle`, `types` -- so `server/domain` uses those names. The two
  engines are mirrored by hand and guarded by the parity harness (issue 86); giving the same rule
  the same filename on both sides is what makes that mirroring legible. Four TS `Mirrors ...`
  headers were pointing at Go paths that had not existed since phase 1; they point at
  `server/domain/` now.

- **The export surface, not the sort, was the work.** Fifty-odd `*Game` methods were unexported
  and called from the store above -- `scoresCopy`, `drawEntry`, `clearRecap`,
  `recomputeScoresFromLog`, `enterRecapPhase`. All of them are exported now. That is a wider API
  than `Registry`'s own, and it is the honest cost of putting the model in its own package while
  the wire projections stay in the one above; deepening it into fewer, coarser operations is a
  separate slice, not a package move.

- **`Game.telemetry` was the only unexported-field crossing.** Nothing else in `registry` reads
  or writes a lowercase field on `Game` or `Player`. Rather than export the accumulator, `Game`
  gained the fold hooks issue 87 said it should have -- `ResetTelemetry`, `FoldConfirmedTurn`,
  `CaptureUnguessedAtRoundEnd`, `CreditDescriberDiscard`, `BuildStats`, `SeedDemoTelemetry`.
  They take no arguments, because every input is already on the receiver, so the thirteen call
  sites got shorter: `game.BuildStats()` for
  `game.telemetry.buildGameStats(game.Players, game.SealedEntries)`.

- **`commandError` became `domain.CommandError`, and the ADR 0004 scanner had to be told.** The
  type moved down with the rules that reject, and `registry` constructs it too. Phase 1 kept it
  unexported precisely because the scanner matches the literal `commandError{Code:`; phase 2
  changed that pattern to `CommandError{Code:` in the same commit.
  `TestScanFindsCodesInSubpackages` is what stops the next rename from failing open.
  `registry.ErrorCode` moved down as `domain.ErrorCode`; `main` calls it there.

- **`ids.go` did not move, and `domain` mints no identity.** Every `newID` / `newTeamID` /
  `newEntryID` / `newRejoinToken` call site is inside a `*Registry` method, and `defaultTeams()`
  is called only from `Registry.Create`. So the store owns identity generation and `crypto/rand`
  never enters the model -- a cleaner cut than the "inject an ID generator" alternative.

Two adjustments outside the Go source. `.golangci.yml`'s `testpackage` exclusion widened to
`server/(domain|registry)/.*_test\.go`, since both packages' tests are white-box for the same
reason. And `wrapcheck` now ignores `server/domain`: domain rejections are ADR 0004 wire codes
that the store returns untouched so `ErrorCode` can read them back out, and wrapping one in
`fmt.Errorf` would add prose the protocol says never to send. Those calls were in-package before
the split; the boundary moved, the contract did not.

Tests mostly stayed put: all but four registry test files drive `*Registry`, so they kept working
against `domain.` qualified names. What moved is what could no longer compile in `registry`:
`lobbybounds_test.go` (it reads the unexported bounds consts, and generates
`web/src/game/lobbyBounds.ts` from them -- the regen command is now
`go test ./server/domain -run TestLobbyBoundsTSInSync -update`, which the generated header now
says too -- it is written into `web/src/game/lobbyBounds.ts`, so a stale one sends the next
person to a package with no such test), the `team_deal` and `roster_lock`
cross-engine fixture tests (which never touched a `Registry`), and the four telemetry tests that
fold a bare accumulator. Those four build their own three-seat `Game` now instead of borrowing
one from `reachPlay`, which is what issue 87's last criterion asked for.


## Phase 3 as built (issue 89)

`server/hub` holds the transport: `Hub` and `wsConn`, the read and write pumps, the connection
registry and seat lifecycle, supersession (ADR 0011), the per-connection command bucket, the
`Broadcaster` fan-out (issue 88), the connection-side scoping helpers, and the inbound command
vocabulary with its handlers. `server/` is `package main` with HTTP routes, `go:embed`, process
wiring, the reaper and the turn clock. The dependency direction `main` -> `hub` -> `registry` ->
`domain` is now enforced by the compiler rather than by diligence.

Four things the phase plan did not anticipate:

- **`Security` did not move, and the hub takes an interface instead.** The plan's table put
  scoping and the stroke side-channel in `hub`, but said nothing about the handshake. `Security`
  bundles the WebSocket upgrader with the IP rate limiters and the join-failure tracker, and the
  HTTP middleware in `server.go` is its only other caller. Moving it down would have put main's
  rate limiting under the transport; moving it up was impossible, since `handleWS` needs it. But
  the hub reads exactly one thing from it -- `sec.wsUpgrader` -- so `HandleWS` now takes a
  one-method `hub.Upgrader`, `Security` stays in `main` with the middleware that applies it, and
  the upgrader field stays unexported behind `Security.WSUpgrader()`. This is the ADR's own
  "registry callbacks stay interface-shaped" applied in the other direction.

- **`ratelimit.go` was two files.** The IP-level limiters guard the HTTP handshake; the
  per-connection command bucket (issue 81) guards a socket already past it, and only `wsConn`
  reads it. They shared a file because they shared a package. The bucket constants moved to
  `server/hub/ratelimit.go`, next to `allowCommand` and `admitCommand`; the rest stayed.

- **The protocol contract split, and only one half could move.** `clientCommandTypes()` reads the
  live `commandHandlers` map, so it was the one derivation that breaks at compile time rather
  than failing open -- `hub.CommandTypes()` replaces it, which is the better shape anyway: the
  dispatch table is the contract. But `protocol_contract_scan.go` walks from `serverSourceRoot =
  "."`, resolved against the test's working directory. Relocating *the scanner* into `hub` would
  have silently shrunk both `protocol_vocab.json` and `error_codes.json` -- the one fail-open
  direction the phase-1 preparation did not cover, since it hardened the scan against the
  *vocabulary* moving, not against the *scanner* moving. So the scanners stay in `main`, and only
  the fixture builders -- which need `envelope` and the inbound `*Cmd` structs -- moved to
  `server/hub/protocol_fixtures_test.go`. Regeneration names both packages now. Regenerating also
  surfaced a latent race: every fixture test is parallel, so the readers could see a golden file
  mid-write; they skip under `-update` now.

- **`internal/testutil` finally works, and phase 1's reason it could not was too strong.** Phase 1
  said the ADR's shared-fixture home "only works for packages whose tests are black-box". The real
  constraint is narrower: `testutil` must not import the package under test. `registry`'s
  white-box tests still cannot use it, but `main` and `hub` both can, and both need the same
  Registry-level fixtures. They live in `server/internal/testutil` now, which removes the copy
  phase 1 created rather than adding a third. Only `_test.go` files import it, so `testing` still
  does not link into the shipped binary.

One coverage move worth naming. The transport tests used to assert the reaper and turn-clock
wiring directly -- `reaper.OnReap(hub.events.GameEnded)`, "wired exactly as main.go does" -- which
a `hub` test can no longer see. That assertion belongs to whoever does the wiring, so `main` grew
`wireSweepers` and `wiring_test.go`: one test that every sweeper hook is plugged in (a nil one is
a broadcast players never receive) and one that drives a reap through to a live socket. The hub
tests drive the equivalent registry call directly and assert the broadcast, which is what they
were really about.


## Typed outbound payloads (issue 89, with phase 3)

The ADR's "wire DTOs get one home per direction" was the last open criterion. Twenty-nine
outbound event bodies were hand-rolled `map[string]any` at their broadcast sites, so the wire
contract was something you reconstructed by reading thirty call sites, and the ADR 0002 secrecy
gate was a string-keyed `delete`. They are typed structs now:
`registry/wire_events.go` for anything built from Game state, and unexported types beside the
envelope in `hub/protocol.go` for transport-only bodies (welcome, error, reclaimed seats, the
drawing relay) that carry none.

**The gate stayed single, and got narrower.** The fear was that typing the payloads would
decentralize `ScopeEventPayload`, which enforces ADR 0002/0010 by deleting the `entry` and `log`
map keys. Measuring first showed the blast radius was two secret fields across two payload
shapes -- the author-private Entry on entrySubmitted/entryEdited, and the Describer-only Log on
turnRecap/turnRecapRevised. So the gate is now a type switch over an unexported
`scopeFor(RecipientView)` interface: the set of payloads that can hide something is closed to
`registry`, a hub-side struct can neither opt in nor opt out, and adding a secret to a payload
means adding it to that method rather than remembering a string key in a function far away. The
copy-on-scope guarantee comes from value receivers instead of `maps.Copy`.

Three consequences worth recording:

- **`includeLogText` disappeared.** `buildTurnRecapPayload(game, includeLogText bool)` asked every
  caller "should the log be in this payload" -- a question the gate already answers. The log now
  always rides and `ScopeEventPayload` withholds it, which is what "single authoritative gate"
  was supposed to mean. `gotItRecapPayload` and `buildTurnRecapPayload` were duplicate builders
  of the same shape reached from two directions; both are one struct now, and the doubled
  `stageChanged`-finished and `roundEnded` builders in `broadcaster.go` collapsed the same way.
  Collapsing the Finished builder revealed that the dev path attached fun-stats the other two
  paths silently dropped.

- **Typing a payload can shrink `error_codes.json`, and did.** The ADR 0004 scanner finds codes
  by three literal spellings, one of which is a `"code": "..."` JSON literal. Turning the
  transport's `map[string]string{"code": "SUPERSEDED"}` into `errorPayload{Code: "SUPERSEDED"}`
  made SUPERSEDED and KICKED invisible to it. `TestWireErrorCodesCoverKnownEmissions` caught it
  immediately -- the guard doing exactly its job -- and the fix is that both are named
  `...Code` consts now, the spelling the scanner also reads. The same trap is why the HTTP
  handlers in `server.go` keep their `map[string]string` bodies: they are a different direction
  (HTTP responses, not the /ws event log), and typing them would drop BAD_REQUEST and
  GAME_NOT_FOUND from the manifest for no gain.

- **The fixtures changed bytes, not meaning.** Struct fields serialize in declaration order while
  map keys serialize sorted, so `testdata/protocol_fixtures/` regenerated with different key
  order in three files. Every fixture is semantically identical, verified by parsing both
  versions and comparing; the Vitest contract test and the e2e suite pass unchanged. This is the
  one place phase 3 could not claim the byte-identical regeneration phases 1 and 2 did.

Typed payloads also removed the last silent type assertion in the sweep loop:
`transition.Payload["round"].(int)` with a discarded `ok` became a field read, and the tests that
indexed payload maps now fail at compile time instead of at runtime. The secrecy test
(`hub/conn_scoping_test.go`) got stronger in the process: it asserts on the marshalled JSON keys
rather than the Go value, so it catches a missing `omitempty` as well as a missing strip.
