# Developer mode: fast-forward controls behind a strict gating boundary

Exercising the full game by hand is slow. You must type real Entries for every Player, wait out
each Turn's timer, and play through whole Rounds to reach late-game states, Round boundaries, and
scoring edge cases. **Developer mode** (issue 78) adds a small set of opt-in shortcut controls
that fast-forward game state. These are debugging affordances only, and must never be reachable
by real players.

Five controls, in both engines:

- **Skip Timer** forces the in-progress Turn to end exactly as if the clock ran out. The in-hand
  Entry becomes an editable `missed` recap row (ADR 0010), with no bespoke transition.
- **Jump to Round** discards the current Round's progress and advances to the next Round's start.
  Cumulative Scores carry forward, the Hat refills from a pristine sealed pool, and rotation
  pointers carry forward as at a real Round boundary. In-hand and Penalty-hold state is cleared.
  It is a no-op on the final Round, answering `DEV_AT_FINAL_ROUND`.
- **Jump to Finished** ends the Game immediately with the current Scores, for testing the end
  screen. Play stage only.
- **Demo finished** jumps to Finished with synthetic per-Round Scores so the end-screen stats
  path is exercisable without playing out the Game (`devDemoFinished`).
- **Fill with gibberish** tops up every seated Player to `entriesPerPlayer` during Submission with
  generated themed words, filling only the missing Entries so real Entries are untouched.

Each control reuses the same domain code the real clock uses (`closeTurnIntoRecapLocked` and
`expireTurns`, `startNextRoundLocked` and `refillHatFromSealed`, `finish`, and the normal submission
append), so a dev shortcut is indistinguishable from the genuine transition. Nothing diverges from
the timeout and Round-boundary rules in CLAUDE.md, and the Go and TS engines stay at parity.

## Gating boundary (the decision this ADR turns on)

Developer mode adds no new production attack surface. Two independent gates:

- **Server, for Online games.** The server honors dev commands only when it was started with the
  `HAT_DEV_MODE` env var set, mirroring the existing `HAT_DETERMINISTIC_ROTATION` ops opt-in
  documented in ADR 0015 Consequences. When it is unset, the server treats the dev command types
  exactly like any unknown type and answers `UNKNOWN_COMMAND`, so a normal deployment neither
  advertises nor honors them even if a client sends one. The dev handlers live in a separate
  `devCommandHandlers` map that `handleCommand` consults only when `Hub.devEnabled` is true, and
  they are Host-scoped. There is deliberately no `DEV_DISABLED` code: a disabled server is
  indistinguishable from one that never had the feature.
- **Client.** The dev control surface (`web/src/dev/DevPanel.tsx`) is mounted only under
  `import.meta.env.DEV`, so it is tree-shaken from production bundles and real players never see
  it. The dev commands are kept out of the canonical `ClientCommandType` vocabulary in a separate
  `DevCommandType` union, and out of the Go `commandHandlers` map, which preserves the Go and TS
  protocol-contract parity check.

The secret-Entry invariant (ADR 0002, ADR 0012) holds. Skip Timer and the Jump commands reuse
existing recap and round paths that already never broadcast or log unrevealed Entry text, and Fill
generates fake words, so there is nothing to leak.

## Consequences

- **Go**: `server/registry/dev.go` (`DevSkipTurn`, `DevJumpToRound`, `DevJumpToFinished`,
  `DevDemoFinished`, `DevFillEntries`), `server/hub/ws_handlers_dev.go` (Host-scoped Hub handlers
  plus `devCommandHandlers`), and `server/registry/devwords.go` (the themed list). Gating in
  `server/hub/ws_handlers.go` (`handleCommand`) and `Hub.devEnabled`, which `server/main.go` sets
  from `HAT_DEV_MODE` through `hub.WithDevMode`. `DEV_AT_FINAL_ROUND` is registered as an
  intentionally untranslated code (`server/protocol_contract.go`). Behavior tests live in
  `server/registry/dev_test.go`. The "rejected when disabled" production-boundary check lives in
  `server/hub/ws_dev_test.go`.
- **TS**: `web/src/local/engine/devCommands.ts` (mirror handlers), `devWords.ts`, and dispatch
  cases (`web/src/local/engine/dispatch.ts`); `DevCommandType` (`web/src/game/protocol.ts`);
  dev-command passthrough in `web/src/game/connectionCommands.ts` (must list every
  `DevCommandType`, including `devDemoFinished`); the `DevActions` binder
  (`web/src/game/devActions.ts`) exposed via `useGame` and `useLocalGame`; `DevPanel` mounted
  DEV-only in `GameRouter` and `LocalGameRouter`. Tests in `web/src/local/localEngine.test.ts`.
- Relates to ADR 0002 and ADR 0012 (no Entry-text leak), ADR 0010 (Skip Timer reuses the recap
  path), the CLAUDE.md Round-boundary rules (Jump to Round), and ADR 0015 (deterministic-rotation
  env opt-in precedent).

We rejected a hidden `?dev` URL as the only gate, since a production server would still honor the
commands. We rejected a bespoke Skip-Timer transition, which would drift from real timeout
behavior. And we rejected adding dev commands to the shared `ClientCommandType` vocabulary, which
would pollute the frozen wire contract and break the protocol-parity check.
