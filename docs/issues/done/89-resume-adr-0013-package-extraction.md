# 89 — Resume ADR 0013 package extraction (registry → domain → hub)

## Context

ADR [0013](../adr/0013-backend-package-boundaries.md) decided to split the flat backend into
`domain` → `registry` → `hub` → `main` packages, in phases. Phase 0 (correctness fixes inside
`main`) landed with [51](done/51-backend-layering-and-robustness.md); phases 1–3 ran here. The
ADR deferred full domain extraction until "after the play-state refactor (issue 39) when
turn/recap paths stabilize" — [39](done/39-play-state-refactor.md) is long done, as are the recap
([76](done/76-local-turn-recap-parity.md)), rotation
([71](done/71-randomize-rotation-order-at-play-start.md)), and carry-over
([75](done/75-carry-remaining-time-into-next-round.md)) waves that were churning those paths.

## Problem

As of phase 1 the server is `main` + `registry` + `internal/logging`. The measurements below
are from before the split, when it was one flat `package main`. By Go's own file classification
(`go list -f '{{.GoFiles}}' ./server`): 40 compiled files totalling 8,980 lines, of which 38
files / 8,477 lines are production and 47 further `_test.go` files hold 11,954 lines.
Consequences measured today:

- No compiler-enforced boundary: `Game` internals are assigned directly from 21 files; any file
  can reach any field, so encapsulation exists only by diligence.
- Wire/domain mixing: the domain object builds its own wire views (`turnWire`, `scoreboardWire`,
  `settingsWire` in `config.go:254`, …). `strokeWire` also doubled as a *domain field*
  (`Game.Strokes []strokeWire`) — the JSON DTO was the canvas state — and
  `Registry.ReviseTurnOutcome` took the inbound `turnLogRevisionCmd`. All fixed; see Preparation
  below. The wire views are free functions taking a `*Game` (`registry/wire_views.go`) and the
  event payloads are typed structs (`registry/wire_events.go`), so nothing remains under this
  heading.
- Targeted testing and review stay slow, which is the original ADR motivation.

## Acceptance criteria

- [x] Phase 1 — extract `registry`: `Registry`, guarded mutation helpers
      (`registry_mutate.go`), join/play command methods move to their own package; `main` and
      tests import it; no behavior change, `go test ./... -race` clean. `Game` and the outbound
      wire DTOs moved with it, as the ADR's status note predicted; phase 2 splits them out.
      Logging became `server/internal/logging` to break a cycle, and the test-helper files were
      renamed to `_test.go` (the binary no longer links `testing`).
- [x] Phase 2 — extract `domain`: `Game`, stage/format/phase enums, hat/turn/recap/rotation
      logic, with **no I/O or transport imports** (it imports `errors`, `maps`, `math`, `slices`,
      `strings`, `time` and nothing else). Wire DTOs and their mapping stayed in `registry`, so
      `Game`'s fields stay exported — and so do ~50 of its methods, which the plan did not
      anticipate: the store and the wire projections call them from the package above.
      Unexporting either is a follow-up that has to deal with `reaper.go` reading
      `Game.Stage`/`CreatedAt`/`LastProgressAt`/`FinishedAt` off `Registry.Snapshot`, and with the
      `EditUnderLock` / `Registry.Get(id).Field = …` escape hatches in the test fixtures. See
      "Phase 2 as built" in ADR 0013 for the five deviations.
- [x] Phase 3 — extract `hub`: pumps, seat lifecycle, event scoping, stroke side-channel;
      registry callbacks stay interface-shaped per the ADR. `Security` did not move — the hub
      reads only the upgrader from it, so `HandleWS` takes a one-method `hub.Upgrader` and the IP
      limiters stay in `main` with the HTTP middleware. The protocol-contract scanners stay in
      `main` too: their root is cwd-relative, so relocating them would have shrunk both manifests
      silently; only the fixture builders moved. `internal/testutil` now holds the Registry-level
      fixtures `main` and `hub` share. See "Phase 3 as built" in ADR 0013.
- [x] Wire DTOs get one home per direction (inbound `*Cmd` in `hub/protocol.go` / outbound
      `*Wire` in `registry/wire_events.go`), mapping lives at the boundary, and `strokeWire` is
      split into a domain stroke type + wire mapping so `Game` no longer stores a JSON DTO (the
      last part landed in the phase-2 preparation). All 29 hand-rolled `map[string]any` payloads
      are typed. `ScopeEventPayload` stayed a single authoritative gate — it is a closed type
      switch over an unexported `scopeFor` method now rather than a string-keyed delete — because
      the secrets turned out to be two fields across two payload shapes. Typing the transport's
      error body hid SUPERSEDED/KICKED from the ADR 0004 scanner until the existing guard caught
      it; they are named `...Code` consts now. The HTTP handlers in `server.go` deliberately keep
      their map bodies: a different direction, and typing them would shrink the manifest.
- [x] Each phase is its own PR (per the ADR); wire JSON, error codes (ADR
      [0004](../adr/0004-client-side-i18n.md)), and behavior are unchanged throughout — protocol
      contract tests and e2e `@smoke` stay green after every phase. Held through phase 2: all
      three generated artifacts (`testdata/protocol_fixtures/`, `testdata/error_codes.json`,
      `web/src/game/lobbyBounds.ts`) regenerate byte-identical. Phase 3's extraction commit held
      it too; the typed-payload commit changes key *order* in three fixture files, because struct
      fields serialize in declaration order and map keys sorted. Every fixture is semantically
      identical (verified by parsing both versions), `error_codes.json` and `protocol_vocab.json`
      are untouched, and Vitest plus `make e2e` pass.
- [x] ADR 0013 gets a status note recording completion (and any deviations from the 2024-era
      table). Landed with the preparation work below; extend it as each phase lands.

## Preparation (landed)

The groundwork phases 1-3 depended on, done ahead of them:

- [x] The flaky `Player.Connected` race in the WS tests, which read a live `Game` off-lock while
      the server cleared the flag under the registry lock. Five call sites now go through
      `Registry.PlayerConnected`.
- [x] The protocol-contract scanners walk the tree and locate the event vocabulary by content,
      not by a hardcoded `protocol.go` path. The old flat `os.ReadDir` skipped subdirectories, so
      moving any `commandError{Code:...}` into a package would have quietly shrunk
      `testdata/error_codes.json` instead of failing. Both behaviors have regression tests.
- [x] `Registry` has exported construction options (`WithClock`, `WithShuffle`,
      `WithOrderShuffle`, `WithMaxGames`). `main` and the shared test helpers set those seams by
      assigning unexported fields, which stops compiling the moment the registry moves.
- [x] `Game` no longer stores a JSON DTO: `[]strokeWire` became `[]canvasStroke`, with
      `strokeWire`/`strokePointWire` as the projection and mapping at the hub boundary.
- [x] `Registry.ReviseTurnOutcome` takes a domain `turnRevision` instead of the inbound
      `turnLogRevisionCmd` -- the only place a wire command was a domain parameter type.
- [x] Lock domains and their acquisition order documented in one place
      (`server/registry/registry_mutate.go`), the cheap half of [90](90-explicit-lock-contracts.md).

### Phase 2 as built (landed)

The move itself, on top of the phase 2 preparation below:

- [x] `server/domain` holds the model and the rules, in files that mirror
      `web/src/local/engine/` module for module (`types`, `lifecycle`, `roster`, `hat`,
      `rotation`, `scoring`, `recap`, `flow`, `canvas`, `telemetry`). Four stale `Mirrors ...`
      headers on the TS side now point at the Go files that exist.
- [x] `Game.telemetry` was the only unexported field `registry` reached into. It got the fold
      hooks [87](done/87-extract-telemetry-from-game.md) specified instead — `ResetTelemetry`,
      `FoldConfirmedTurn`, `CaptureUnguessedAtRoundEnd`, `CreditDescriberDiscard`, `BuildStats`,
      `SeedDemoTelemetry` — which take no arguments because every input is on the receiver.
- [x] `commandError` became `domain.CommandError`; the ADR 0004 scanner pattern moved with it and
      `TestScanEmittedWireErrorCodesWalksSubpackages` now covers the package-qualified spelling
      too, so the next rename fails loudly instead of shrinking `testdata/error_codes.json`.
- [x] `ids.go` and `defaultTeams` stayed in `registry`: every ID mint is inside a `*Registry`
      method, so `crypto/rand` never enters the model.
- [x] `main` imports `domain` directly — no alias shim in `registry`, so the boundary is visible
      where phase 3 will need to see it.
- [x] `.golangci.yml`: the `testpackage` exclusion covers both packages, and `wrapcheck` ignores
      `server/domain` (ADR 0004 codes travel unwrapped by design).

### Phase 2 preparation (landed)

The same shape as the phase 1 preparation: un-tangle inside `registry` so the move itself is
mechanical.

- [x] The shuffle seam. `mergePenaltyHold`, `shuffleHat` and `refillHatFromSealed` were `Registry`
      methods for one reason — they read `r.shuffle` — so otherwise pure Hat logic sat on the shell
      receiver. They take the shuffle as a parameter now, like `dealAssignments` and
      `shuffledMemberOrder` already did. `StartPlay`'s inline `r.orderShuffle` block over
      `game.TeamOrder` became `Game.shuffledRotationOrder`, matching its sibling one line below.
- [x] The shell's hand-written field writes became model methods: `Game.recordProgress(now)`,
      `Player.disconnect(now)`, `Player.reconnect()`. `clearRecap` lost its `Registry` receiver.
- [x] **The domain object no longer builds its own wire views.** Twenty-three methods
      (`buildSnapshot` and its eleven `...ForSnapshot` helpers, `turnWire`, `turnLogWire`,
      `settingsWire`, `rosterView`, `teamsWire`, `scoreboardWire`, `submissionProgressWire`, …)
      became free functions taking a `*Game`, collected in `registry/wire_views.go` — the shape
      `scopeSnapshot` and `strokesToWire` already had. `SettingsWire` moved to `wire.go`.
- [x] The telemetry awards return `statCallout` / `statSubject` / `gameStats`, projected by
      `gameStatsWire`. They were returning wire types out of computation that touches no `Game`
      and does no I/O — the sharpest domain/wire coupling in the package.
- [x] `scoresWire` / `roundScoresWire` → `scoresCopy` / `roundScoresCopy`: they have no JSON tags
      and build no DTO, so the name put them in the wrong family.
- [x] The `...Locked` naming convention, [90](90-explicit-lock-contracts.md)'s first criterion.
      Five `Registry` helpers took the suffix; the `Game`/`Player` contract is stated once on the
      type instead of ninety times, since after phase 2 that lock lives in another package.

Closed with phase 3: the ~30 hand-rolled `map[string]any` payloads are typed, and the predicted
redesign of `ScopeEventPayload` turned out small — the secrecy gate covers two fields across two
payload shapes, so it became a closed type switch rather than a string-keyed delete. The
duplicate builders this note called out (`stageChanged`-finished and `roundEnded` twice each,
`gotItRecapPayload` mirroring `buildTurnRecapPayload`) collapsed rather than being mirrored, and
`buildTurnRecapPayload` lost its `includeLogText` parameter — a question the gate already
answers. See "Typed outbound payloads" in ADR 0013.

## Blocked by (all landed before this shipped)

- [87](87-extract-telemetry-from-game.md) — telemetry must stop being welded into `Game` before
  `domain` extraction, or the pure model drags 700+ lines of stats along.
- [88](88-split-hub-fanout-from-transport.md) — gives phase 3 its cut line. It did: `Broadcaster`
  moved into `hub` as one piece, and `Hub` had no Stage/Round/Turn knowledge left to untangle.
- Strongly prefer [86](86-cross-engine-parity-harness.md) landed first so parity fixtures guard
  the moves.

## Notes

- **`game_test_helpers.go` and `ws_test_helpers.go` ship in the production binary.** They hold
  only test fixtures and import `testing` / `net/http/httptest`, but they do not end in
  `_test.go`, so Go compiles them into `package main` and the shipped binary links `testing`
  (`go tool nm bin/hat | grep testing.` is non-empty). Phase 1/3 has to place them anyway --
  ADR 0013 suggests `internal/testutil` -- so fix the suffix at the same time. Note the
  interaction with the ADR 0004 scan: `game_test_helpers.go` declares
  `notDescriberCode = "NOT_DESCRIBER"`, which the error-code scanner currently picks up, so
  confirm `testdata/error_codes.json` is unchanged after the rename (the code is also emitted
  from `registry_mutate.go`, so it should be).

- Keep phases mechanical: `gopls` rename/move, no logic edits mixed in. The lock-discipline work
  ([90](90-explicit-lock-contracts.md)) can ride along with phase 1 since that's where
  `mutateLocked` lives — coordinate the two slices rather than rebasing one across the other.
- Dev-mode files (`dev.go`, `ws_handlers_dev.go`, `devwords.go`; ADR
  [0017](../adr/0017-developer-mode.md)) follow whichever package their handlers land in; they
  stay gated behind `devEnabled`.
