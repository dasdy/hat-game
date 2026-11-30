# CLAUDE.md

Project memory for Hat (Шляпа), a transient in-memory party game. Read the canonical docs
first; this file records only the constraints and pitfalls that the code does not show.

- `CONTEXT.md` is the domain glossary. Use its exact terms in code and UI.
- `docs/adr/` records the decisions later work depends on. Read it before changing architecture.
- `README.md` has the player rules and the dev commands.
- `docs/CONTRIBUTING.md` has the checklist for changing the wire protocol. Follow it: a new
  event or command touches Go wire types, the TS contract, the client fold, the local engine,
  and the error translations. Two artifacts are generated, not hand-written: protocol fixtures
  (`go test ./server ./server/hub -run TestProtocol -update` -- two packages, see below) and the
  lobby bounds TS constants (`go test ./server/domain -run TestLobbyBoundsTSInSync -update`).
- `docs/issues/` holds open slices; `docs/issues/done/` holds completed ones (all checkboxes checked).

## Stack

A Go server and a React/TS/Vite frontend ship as one binary (`go:embed`) and sync over `/ws`.
There is no database, so a server restart drops online games (ADR 0001). The client owns i18n
in `web/src/i18n/`. The server sends error codes and the client translates them (ADR 0004).

Two rule engines. Go runs Online games, where the server owns the clock (ADR 0002). A
TypeScript engine runs the Local game (issues 13-18, ADR 0006). Turn recap runs in both
engines (issue 76); rejoin, host transfer, and the server reapers stay online-only. A domain
change must update both engines whenever the behavior applies to both.
`web/src/game/protocol.ts` is the wire contract and the local engine's UI API at once, not a
transport-only file.

Online rules live in `server/domain/`, whose files mirror `web/src/local/engine/` module for
module (`hat`, `rotation`, `scoring`, `recap`, `flow`, `telemetry`, `lifecycle`, `types`); the
store and the command methods over them live in `server/registry/`. The two engines are mirrored
by hand, marked with `Mirrors ...` comments, and held together by the parity harness (issue 86):
`testdata/parity/scripts/` are golden command sequences and `testdata/parity/expectations/`
the single outcome both suites assert against (`server/registry/parity_test.go` and
`web/src/local/parity.test.ts`). A deliberate rule change means regenerating one expectation
file from the Go engine, which is the authority:
`HAT_PARITY_UPDATE=1 go test ./server/registry -run TestParity`, then reviewing the diff and
running both suites. See `testdata/parity/README.md`.

`make dev` runs Vite HMR plus Go, `make test` runs Vitest and `go test`, `make e2e` runs the
`@smoke` suite.

`mise.toml` pins the toolchain (Go, Node, golangci-lint, govulncheck) and CI installs from that same file.
`make audit` (npm prod audit + `govulncheck`) is the dependency vulnerability gate; CI runs it after `make deps`.
Run under `mise`. An ambient Go newer than the pinned golangci-lint makes `make check` panic
inside the linter's type checker while `go build` and `go test` stay green. Bump the pins
together. `Dockerfile` and `.pre-commit-config.yaml` carry their own copies of the same
versions; `TestToolchainPinsInSync` fails if those copies drift from `mise.toml`.

ADR 0013's `domain` / `registry` / `hub` package table is the layout now: phases 0-3 all landed
(issue 89). `server/domain` is the pure model -- `Game`, the enums, and the
hat/rotation/scoring/recap/flow/canvas/telemetry rules -- and imports nothing but stdlib.
`server/registry` is the store over it: the lock, the guarded mutation helpers, the command
methods, and the wire DTOs plus their projections (`wire.go`, `wire_events.go`, `wire_views.go`),
which deliberately stayed there so `domain` needs no wire vocabulary. `server/hub` is the
transport: the pumps, seat lifecycle, connection-side scoping, the stroke side-channel, the
`Broadcaster` fan-out, and the inbound command vocabulary with its handlers. `server/` itself is
`package main` and keeps only HTTP routes, `go:embed`, process wiring, the reaper and the turn
clock. `server/internal/logging` sits below everything; `server/internal/testutil` holds the
Registry-level fixtures `main` and `hub` tests share.

Dependencies flow one way: `main` -> `hub` -> `registry` -> `domain`. Two seams keep it that way
and are worth knowing before you add a cross-package call. `hub` takes a one-method `Upgrader`
interface rather than main's `*Security`, so the HTTP rate limiters stay above it. And `main`
wires the reaper and turn clock to `hub.Events()` in one place (`wireSweepers`), which is what
`wiring_test.go` checks -- a sweeper hook left unwired is a broadcast players never receive.

Two consequences of the phase 2 cut, both deliberate: `Game`'s fields and roughly fifty of its
methods are exported because the wire projections and the command methods read them from the
package above, and `go test -cover` reports `server/domain` low on its own -- the rules are
exercised through `server/registry`'s tests, which is where the command surface lives.

The protocol contract is split across two packages on purpose. The vocabulary and error-code
scans live in `main` (`protocol_contract*.go`) because they walk the whole tree from `server/`;
moving them into a sub-package would shrink both manifests silently rather than fail. The
representative wire fixtures live in `server/hub`, built from the protocol DTOs themselves. So
regeneration names both: `go test ./server ./server/hub -run TestProtocol -update`.

## Do not break these invariants

- Secret Entry text belongs to the Describer's snapshot and events only. Never broadcast it,
  never log it (ADR 0002, 0012).
- Clock and transitions. Online, the server owns the timer and the stage changes while clients
  send intents. Local, the client engine owns the clock (ADR 0006).
- Stage, Round, and Turn are three different things. The stages run Configuration, Submission,
  Play (3 Rounds), Finished.

## Non-obvious rules

- **Play format** (ADR 0008) is Teams (default) or Free-for-all, frozen at roster lock. Branch
  scoring, turn rotation, and event recipients on the format, not only the lobby UI. In
  Free-for-all every non-Describer guesses, and Got it credits the Guesser (+1) and the
  Describer (+2).
- **Shared device** (ADR 0007) means one client acting for several seated Players via Handoff.
  Host commands are client-scoped when the Host seat is on that client; every other command
  requires the Active Player.
- **Partial seal.** The Hat seals on Start with whatever Entries exist. Do not block stragglers.
- **The Host gates the lobby only.** Rounds advance on their own after the scoreboard intermission.
- **No skip, no steal.** A timeout ends the Turn with no steal, but the final in-hand Entry's
  outcome stays recordable (issue 68, both engines). It becomes an editable `missed` recap row
  instead of returning to the Hat right away. Left `missed`, it returns to the Hat on recap
  confirm. Marked Got it, it scores and stays out. This buys no extra guessing time. The server
  clock still owns Turn end; only outcome recording changes. Confirm recomputes the Round and
  Game boundary from the settled Hat, so crediting the last Entry can end the Round.
- **Penalty mode** (ADR 0014, amends 0009) is a Host setting frozen at roster lock. In **Easy**
  (the default) the Describer's Discard deducts nothing and returns the Entry to the Hat at
  once, redrawable this Turn, with no hold and no recap row, only a discard tally. In **Hard** a
  Penalty costs 1 Score and sends the Entry to the Penalty hold until the Turn closes, after
  which it re-enters the Hat unrestricted. ADR 0018 supersedes ADR 0009's cross-Turn
  `RestrictedFromUnitID`: the hold lasts one Turn, so the penalizing unit can redraw the Entry
  next Turn and nothing persists across Rounds or into the sealed pool. Both modes run in both
  engines, and Penalty is not a recap outcome in Easy.
- **Turn recap** (ADR 0010, both engines). A Turn ends into recap, and the Describer confirms or
  edits outcomes before rotation advances. Live Got it and Penalty during play stay provisional
  until recap confirm. The backstop differs by engine: online auto-confirms on a server recap
  timeout, while local has no per-recap deadline (`recapDeadline` is `null` because the client
  owns the clock, ADR 0006) and relies on the no-progress reaper alone (issue 76).
- **Rotation order** (ADR 0015) is shuffled once at Play start and frozen for the Game, so it no
  longer opens with Team 1 / Player 1. In Teams both the unit order and each Team's Describer
  order are shuffled; in Free-for-all the Player order is. The server decides it for Online
  games. The shuffle is an injected seam that defaults to identity, which keeps the core
  deterministic and lets tests pin a known permutation. The order stays stable across Rounds
  (pointers carry forward), frozen in `TeamOrder` and `MemberOrder` in Go, `teamOrder` and
  `memberOrder` in TS.
- **Round boundary** (ADR 0016, both engines). Emptying the Hat mid-Turn while the clock runs
  (recap reason `hatEmpty`) on a non-final Round carries the leftover time to the *same* unit:
  bump the Round, refill the Hat, keep the same Describer awaiting Start, and resume at
  `now + leftover`. Never reset the clock, and hold no intermission. Recap entry captures the
  leftover (`CarryRemaining` in Go, `carryRemainingMs` in TS), the next Start consumes it, and
  awaitingStart surfaces it in `TurnWire.carryRemainingMs` for the resume splash. A Round that
  ends by timeout (the last in-hand Entry credited in recap) has no leftover and takes the older
  intermission path to the *next* unit on a full clock. Emptying the Hat on the final Round
  finishes the Game. Hard-mode held Entries are not in the Hat, so a penalizing unit cannot
  empty it early.
- **Held turns.** With no describer a turn waits, and the 1-hour no-progress reaper is the backstop.
- **Honor-system rules** (ADR 0003). The app shows the Round rule; the server does not enforce
  speech, gesture, or canvas content. The Rounds are Alias, then Charades or drawing (a Host
  setting), then one-word Alias.
- **Drawing Round 2** (ADR 0005). Live strokes are relayed outside the sequenced event log, and
  the server keeps a per-Entry stroke buffer for reconnect only.
- **Multi-tab** (ADR 0011). The newest tab wins: a duplicate seat reclaim supersedes the old
  socket (`SUPERSEDED`, with no auto-reconnect). A persisted client key dedupes the first-join race.

## Lifecycle

A Rematch (ADR 0020) sends a Finished Game back to Configuration with the same roster and
settings and restarts that pre-Play clock. Online, the server answers it with a fresh scoped
snapshot to every connection, not a new event.

Before Play, a Game has 1 hour to reach Play or it is reaped. During Play a 1-hour no-progress
clock applies, reset by turn or round progress; reaping emits `gameEnded`. Online games keep a
rejoin token in `localStorage` and allow roughly 30s of disconnect grace before host transfer.

## Feature development

One slice at a time. Pick from `docs/issues/`, branch from `main`, implement, check off the
criteria in the issue file, and open a PR. Move the issue to `docs/issues/done/` in the same PR
when nothing is left to do.

## Git

Never put a `Co-Authored-By` or "Co-authored" trailer, or any similar co-author attribution, in
a commit message. It must never appear in this repository.
