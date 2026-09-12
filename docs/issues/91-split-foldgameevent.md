# 91 — Split foldGameEvent.ts into a fold-handler table

## Context

`web/src/game/foldGameEvent.ts` (773 lines) is the client's event-to-`GameView` reducer for the
online path: snapshot fold (`foldSnapshot`, shared with the local engine via
`LocalEngineTransport`), welcome and seat fold, the delta fold, optimistic submit, edit, and
remove reconciliation ([81](done/81-submission-entries-lost-on-reconnect.md)), and the exported
event-set constants (`DELTA_EVENT_TYPES`, `OUT_OF_BAND_FOLD_EVENTS`, `FOLDED_DELTA_EVENT_TYPES`).

## Problem

`foldDelta` is a ~230-line switch (L170-401) dispatching to ~30 `foldX` helpers (L402-773).
Every server event type flows through one module regardless of stage or concern. The file is the
largest non-test frontend module after the test files. It is the busiest merge point for
any wire change, and its test (`foldGameEvent.test.ts`, 852 lines) mirrors the monolith. The
server side solved the same shape with a dispatch table
([27](done/27-ws-handlers-dispatch-table.md), `server/hub/ws_handlers.go:11-43`) split across focused
handler files.

A related boundary problem sits nearby: the local engine imports upward from UI-layer modules.
`web/src/local/engine/lobbyCommands.ts:8,17` pulls `lobbyStartBlockReason` from
`game/gameView.ts` and bounds from `game/lobbyBounds.ts` (the shared source of truth from
[24](done/24-shared-lobby-bounds-source-of-truth.md)). Sharing is right. The location is not.
The engine should not depend on `game/` view modules.

## Acceptance criteria

- [ ] `foldDelta`'s switch becomes a per-event-type handler table
      (`Record<ServerEventType, FoldHandler>`). The event-set constants are derived from the
      table keys instead of hand-maintained parallel lists.
- [ ] Fold handlers move into focused modules (suggested cut: snapshot and welcome fold, lobby and
      submission deltas, play and turn deltas, recap deltas, optimistic-submission reconciliation).
      `foldGameEvent.ts` remains the barrel so importers (`connection.ts`,
      `LocalEngineTransport.ts`, tests) keep their import path.
- [ ] The protocol-contract test guarantee is preserved or strengthened: exhaustiveness over
      `ServerEventType` is checked at compile time (table type) so a new server event fails the
      build until a fold handler exists.
- [ ] `foldGameEvent.test.ts` (852 lines) is split alongside the modules it exercises.
- [ ] Shared lobby validation moves to a neutral module (for example alongside `lobbyBounds.ts` in a
      location both `game/` and `local/engine/` may import, or into the engine with the view
      re-exporting) so `local/engine/*` no longer imports from `game/gameView.ts`.
- [ ] No behavior change: existing fold fixtures (`testdata/protocol_fixtures/`) round-trip
      unchanged. `npm test` and protocol contract suites pass untouched apart from import paths.

## Blocked by

- None.

## Notes

- Keep `foldSnapshot` reusable by `LocalEngineTransport.rebuildView()`. That shared path is why
  the local engine needs no delta layer at all (it re-snapshots per command), and it must
  not be disturbed.
- `protocol.ts` (632 lines) was checked and is fine as-is: 77 exported types, zero runtime code.
  It is a large but single-purpose contract file. Do not split it as part of this slice.
- Connection vs fold vs canvasStore overlap cleanup is [97](done/97-test-suite-dedup.md) chunk H.
  Prefer absorbing that dedup into this split (or landing H before file moves) so agents do not
  fight.
