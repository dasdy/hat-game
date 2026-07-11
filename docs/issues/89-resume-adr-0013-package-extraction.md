# 89 — Resume ADR 0013 package extraction (registry → domain → hub)

## Context

ADR [0013](../adr/0013-backend-package-boundaries.md) decided to split the flat backend into
`domain` → `registry` → `hub` → `main` packages, in phases. Phase 0 (correctness fixes inside
`main`) landed with [51](done/51-backend-layering-and-robustness.md); phases 1–3 never ran. The
ADR deferred full domain extraction until "after the play-state refactor (issue 39) when
turn/recap paths stabilize" — [39](done/39-play-state-refactor.md) is long done, as are the recap
([76](done/76-local-turn-recap-parity.md)), rotation
([71](done/71-randomize-rotation-order-at-play-start.md)), and carry-over
([75](done/75-carry-remaining-time-into-next-round.md)) waves that were churning those paths.

## Problem

The server is still one ~11.9k-line `package main` (37 non-test files). Consequences measured
today:

- No compiler-enforced boundary: `Game` internals are assigned directly from 21 files; any file
  can reach any field, so encapsulation exists only by diligence.
- Wire/domain mixing: the domain object builds its own wire views (`turnWire`, `scoreboardWire`,
  `settingsWire` in `config.go:254`, …), and `strokeWire` (`strokes.go:49`) doubles as a *domain
  field* (`Game.Strokes []strokeWire`, `server/domain.go:273`) — the JSON DTO is the canvas
  state.
- Targeted testing and review stay slow, which is the original ADR motivation.

## Acceptance criteria

- [ ] Phase 1 — extract `registry`: `Registry`, guarded mutation helpers
      (`registry_mutate.go`), join/play command methods move to their own package; `main` and
      tests import it; no behavior change, `go test ./... -race` clean.
- [ ] Phase 2 — extract `domain`: `Game`, stage/format/phase enums, hat/turn/recap/rotation
      logic, with **no I/O or transport imports**. Fields the other packages don't need become
      unexported — the 21-file direct-mutation surface shrinks to the domain package plus
      explicit methods.
- [ ] Phase 3 — extract `hub`: pumps, seat lifecycle, event scoping, stroke side-channel;
      registry callbacks stay interface-shaped per the ADR.
- [ ] Wire DTOs get one home per direction (inbound `*Cmd` / outbound `*Wire`), mapping lives at
      the boundary (snapshot/scoping layer), and `strokeWire` is split into a domain stroke type
      + wire mapping so `Game` no longer stores a JSON DTO.
- [ ] Each phase is its own PR (per the ADR); wire JSON, error codes (ADR
      [0004](../adr/0004-client-side-i18n.md)), and behavior are unchanged throughout — protocol
      contract tests and e2e `@smoke` stay green after every phase.
- [ ] ADR 0013 gets a status note recording completion (and any deviations from the 2024-era
      table).

## Blocked by

- [87](87-extract-telemetry-from-game.md) — telemetry must stop being welded into `Game` before
  `domain` extraction, or the pure model drags 700+ lines of stats along.
- [88](88-split-hub-fanout-from-transport.md) — gives phase 3 its cut line.
- Strongly prefer [86](86-cross-engine-parity-harness.md) landed first so parity fixtures guard
  the moves.

## Notes

- Keep phases mechanical: `gopls` rename/move, no logic edits mixed in. The lock-discipline work
  ([90](90-explicit-lock-contracts.md)) can ride along with phase 1 since that's where
  `mutateLocked` lives — coordinate the two slices rather than rebasing one across the other.
- Dev-mode files (`dev.go`, `ws_handlers_dev.go`, `devwords.go`; ADR
  [0017](../adr/0017-developer-mode.md)) follow whichever package their handlers land in; they
  stay gated behind `devEnabled`.
