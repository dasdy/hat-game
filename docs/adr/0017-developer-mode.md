# Developer mode: fast-forward controls behind a strict gating boundary

Exercising the full game by hand is slow — you must type real Entries for every Player, wait out
each Turn's timer, and play through whole Rounds to reach late-game states, Round boundaries, and
scoring edge cases. **Developer mode** (issue 78) adds a small set of opt-in shortcut controls that
fast-forward game state. These are debugging affordances only — **never** reachable by real players.

Four controls, both engines:

- **Skip Timer** — force the in-progress Turn to end exactly as if the clock ran out (the in-hand
  Entry becomes an editable `missed` recap row, ADR 0010; no bespoke transition).
- **Jump to Round** — discard the current Round's progress and advance to the next Round's start:
  cumulative Scores carry forward, the Hat refills from a pristine sealed pool, rotation pointers
  carry forward (as at a real Round boundary), and in-hand / Penalty-hold / draw-restriction state
  is cleared. A no-op on the final Round (`DEV_AT_FINAL_ROUND`).
- **Jump to Finished** — end the Game immediately with the current Scores, for testing the end
  screen (Play stage only).
- **Fill with gibberish** — during Submission, top up every seated Player to `entriesPerPlayer`
  with generated themed words, filling only the missing Entries so real Entries are untouched.

Each control reuses the same domain primitives the real clock uses (`closeTurnIntoRecap` /
`expireTurns`, `startNextRound` / `refillHatFromSealed`, `finish`, the normal submission append), so
a dev shortcut is indistinguishable from the genuine transition — no divergence from the
timeout / Round-boundary rules (CLAUDE.md), and full parity across the Go and TS engines.

## Gating boundary (the load-bearing decision)

Developer mode adds **no new production attack surface**. Two independent gates:

- **Server (Online):** dev commands are honored **only** when the server was started with the
  `HAT_DEV_MODE` env var set (mirrors the existing `HAT_DETERMINISTIC_ROTATION` opt-in, ADR 0015).
  When it is unset, the dev command types are treated exactly like any unknown type and answered
  with `UNKNOWN_COMMAND` — a normal deployment neither advertises nor honors them, **even if a
  client sends one**. The dev handlers live in a separate `devCommandHandlers` map consulted from
  `handleCommand` only when `Hub.devEnabled` is true; they are Host-scoped. There is deliberately
  no `DEV_DISABLED` code: a disabled server is indistinguishable from one that never had the
  feature.
- **Client:** the dev control surface (`web/src/dev/DevPanel.tsx`) is mounted only under
  `import.meta.env.DEV`, so it is tree-shaken from production bundles and real players never see it.
  The dev commands are kept out of the canonical `ClientCommandType` vocabulary in a separate
  `DevCommandType` union (they are not in the Go `commandHandlers` map either), preserving the
  Go↔TS protocol-contract parity check.

The **Secret-Entry invariant** (ADR 0002/0012) is preserved: Skip Timer and the Jump commands reuse
existing recap/round paths that already never broadcast or log Entry text, and Fill generates fake
words, so there is nothing to leak.

## Consequences

- **Go**: `server/dev.go` (`DevSkipTurn`, `DevJumpToRound`, `DevJumpToFinished`, `DevFillEntries`),
  `server/ws_handlers_dev.go` (Host-scoped Hub handlers + `devCommandHandlers`), `server/devwords.go`
  (themed list). Gating in `server/ws_handlers.go` (`handleCommand`) and `Hub.devEnabled`
  (`server/hub.go`), set from `HAT_DEV_MODE` in `server/main.go`. `DEV_AT_FINAL_ROUND` is registered
  as an intentionally-untranslated code (`server/protocol_contract.go`). Tests in `server/dev_test.go`,
  including the "rejected when disabled" production-boundary check.
- **TS**: `web/src/local/engine/devCommands.ts` (mirror handlers), `devWords.ts`, dispatch cases
  (`web/src/local/engine/dispatch.ts`); `DevCommandType` (`web/src/game/protocol.ts`); dev-command
  passthrough in `web/src/game/connectionCommands.ts`; `DevActions` binder
  (`web/src/game/devActions.ts`) exposed via `useGame` / `useLocalGame`; `DevPanel` mounted DEV-only
  in `GameRouter` / `LocalGameRouter`. Tests in `web/src/local/localEngine.test.ts`.
- Relates to ADR 0002/0012 (no Entry-text leak), ADR 0010 (Skip Timer reuses the recap path), the
  CLAUDE.md Round-boundary rules (Jump to Round), and ADR 0015 (the `HAT_DETERMINISTIC_ROTATION`
  env-opt-in precedent).

We rejected a hidden `?dev` URL as the only gate (a production server would still honor the
commands); a bespoke Skip-Timer transition (would drift from real timeout behavior); and adding dev
commands to the shared `ClientCommandType` vocabulary (would pollute the frozen wire contract and
break the protocol-parity check).
