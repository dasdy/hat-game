# 97 — Test suite dedup: merge, parameterize, drop clones

## Context

The suite is large and coverage is already gated ([45](45-ci-and-test-infrastructure.md),
[21](21-frontend-coverage-tooling.md)). Growth came from stacking cases per feature slice.
That left three mechanical problems.

1. **Duplicates.** The same behavior is asserted twice under different names or files.
2. **Near-twins.** Same setup and teardown, assertion differs by one field or one reject code
   (table-driven / `it.each` candidates).
3. **Split assertions.** Same setup, one test checks `resp.a`, another checks `resp.b`. Those
   belong in one test with both asserts.

This issue is the pickup list for that cleanup. It does **not** replace
[95](95-unit-test-architecture.md) (architecture splits and coverage holes) or
[94](../94-e2e-gaps-penalty-carry-kick.md) (e2e depth still to add). Scope is unit (Go + Vitest)
plus **e2e-internal** consolidate. Do not drop an e2e because a unit already covers the rule.

Candidate lists below were sharpened by a read-only survey of registry, hub, web unit, and e2e
suites after the first draft of this issue.

## Problem

Hotspots (measured by size and named candidates below).

- Go registry (~215 tests). Overlay files restating keepers, Easy discard field-splits, Hard
  last-Entry recap written twice, reject siblings without tables.
- Go hub (~108 tests). Dedicated `NOT_HOST` tests already covered by the host table. FFA stroke
  fan-out subset; same-setup ROSTER_LOCKED / broadcaster / terminal-overflow twins.
- Web (~480 `it`s). Layering duplicates (connection vs fold vs canvasStore),
  `lobbyStartBlockReason` retested in connection, view twins (Lobby vs Round2 control, Drawer vs
  Panel). `localEngine.test.ts` is 103 tests / ~2540 lines (see 95 for the split).
- E2e (13 smoke + 50 full). True clones and ID collisions inside Playwright (not the smoke-vs-full
  depth split itself).

## Acceptance criteria

- [x] Chunks A-M below are each landed in their own PR (or explicitly cancelled with a note in
      this file). Every landed chunk follows the **Protocol for pickup agents**.
- [x] Coverage for touched packages does not drop on any chunk. Vitest thresholds in
      `web/vitest.config.ts` are never lowered. Raising them after a gain is allowed.
- [x] No behavioral assertion is deleted without relocating it into a merged or table case
      (true clones may delete the subset test after the keeper retains every assert).
- [x] Do-not-touch list below remains intact (parity, races, dual-engine mirrors, protocol
      fixtures, smoke-vs-full depth as a concept).

## Blocked by

- None for the umbrella. Chunk L prefers [95](95-unit-test-architecture.md) first. Chunk H
  coordinates with [91](../91-split-foldgameevent.md). Chunk K is orthogonal to
  [94](../94-e2e-gaps-penalty-carry-kick.md) (94 adds. K removes clones only). Prefer landing K
  after 94 so new penalty/carry/kick specs are not written onto a suite mid-renumber.

## Protocol for pickup agents

One chunk = one agent = one PR. Stay inside the chunk file glob.

1. **Baseline.** Capture cover for the touched package before edits.
   - Go. `go test ./<pkg> -coverprofile=/tmp/before.out && go tool cover -func=/tmp/before.out`
   - Web. `cd web && npx vitest run --coverage` (record the summary / package numbers you touch)
2. **Transform.** Prefer merge assertions and `t.Run` / `it.each` tables. Prefer deletion of
   clones over new harness layers. Copy existing table shapes (`TestJoinRejections`,
   `TestWSHostCommandsRejectNonHost`).
3. **Prove.** Re-run the same cover command. Statement/function cover for touched packages must
   be ≥ baseline. Do not lower thresholds.
4. **Preserve behavior.** Every assertion that guarded a real outcome must still run under the
   merged or table case.
5. **Close the chunk.** Check the chunk box in this file in the same PR. Record before/after
   cover numbers in the PR body.

## Do not merge / do not delete

- `server/registry/parity_test.go` and `web/src/local/parity.test.ts` ([86](86-cross-engine-parity-harness.md))
- Race / concurrency tests (`*Race*`, `*Concurrent*`, `registry_race_test.go`, lock-contract,
  reaper snapshot/delete races, one-winner clock races)
- Hub vs registry actor-revalidation pairs (different layers on purpose)
- Local engine vs Go registry mirrors (dual engines; parity owns the cross-check). Do not delete
  a `localEngine` facade row because Go or a parity script already has it until 95 seeds
  per-module seams from those fixtures.
- Protocol golden fixtures / contract scans / domain fixture tests
- `@smoke` vs `@full` as a depth split (smoke stays fast; only remove true e2e-internal clones)
- Do not cut e2e I01, S01, E05, A06, J01, G04, G05, or multi-context shared-device paths to
  "dedupe" unit/parity coverage. Those are the browser boundary.

## Chunks

Land registry overlay deletions (A) first when touching play files. Other Go chunks may run in
parallel after A if they do not edit the same keepers. Web H-J coordinate with open architecture
issues. E2e K may wait on 94.

### A. Registry overlay deletions (subtract first)

- [x] Landed

**Files.** `server/registry/play_phase_test.go`, `server/registry/play_test.go`,
`server/registry/play_recap_test.go`, `server/registry/play_penalty_test.go`

**Candidates (true duplicates).**

- Delete or gut `play_phase_test.go` overlay cases that only restate keepers.
  `TestExpireTurnsUsesClosePipeline`, `TestHatEmptyUsesClosePipeline`,
  `TestRoundBoundaryConfirmUsesClosePipeline`, `TestConfirmTurnCloseMergesPenaltyHold` restates
  `play_test.go` / `play_carry_test.go` / `play_penalty_test.go`. Keep
  `TestPhaseTransitions_startToRecapToAwaitingStart` if it is the one readable phase walk.
- Delete `play_recap_test.go` `TestTurnTimeoutEntersRecapWithoutRotation` (subset of
  `TestTurnTimeoutReturnsEntryAndPassesTurn`; name says without rotation, body asserts rotation
  after confirm).
- Strip carry assertions from `TestGotItScoresAndDrawsNext` so it only covers +1 and next-draw.
  Keeper for carry is `play_carry_test.go` `TestCarryOverKeepsLeftoverTime`.
- Dedup Hard last-Entry recap written twice. `play_penalty_test.go`
  `TestPenaltyOnLastHatEntryDoesNotEndRound` vs `play_recap_test.go`
  `TestPenaltyHoldEntersRecapInsteadOfImmediateTurnEnd`. Keep one, delete the other. Leave
  `TestPenaltyHoldOnlyHatEntersRecapImmediately` and `TestGotItLastEntryWithPenaltyHoldEntersRecap`
  (different setups).
- Drop the `ScopeEventPayload` half of `TestTurnRecapPayloadOmitsLogForNonDescriber` if
  `scoping_test.go` `TestScopeEventPayloadStripsLogForNonDescriber` already owns the strip. Keep
  the Describer-log-has-text assertion in the recap test.

**Verify.** `go test ./server/registry -cover` (full package; confirm timeout, hat-empty, carry,
and penalty-hold still covered via keepers).

### B. Registry Easy penalty assertion merge

- [x] Landed

**Files.** `server/registry/play_penalty_easy_test.go` (and Create-defaults if folding the default
mode assert into chunk C)

**Candidates (split assertions).** Same `reachPlay` + `StartTurn` + `Penalty` setup.

- Fold `TestEasyDiscardNoDeduction`, `TestEasyDiscardReturnsEntryToHatImmediately`,
  `TestEasyDiscardNoPenaltyHold`, `TestEasyDiscardLeavesNoRecapRow` into one multi-assert test.
- Keep `TestEasyDiscardSameEntryRedrawableAndTurnContinues` (single-entry hat).
- Keep `TestEasyRecapRejectsPenaltyRevision` (recap fixture).
- `TestEasyIsDefaultPenaltyMode` may move into chunk C's Create-defaults merge.

**Verify.** `go test ./server/registry -run TestEasy -cover`

### C. Registry lobby / submission / freeze tables

- [x] Landed

**Files.** `server/registry/config_test.go`, `server/registry/submission_test.go`,
`server/registry/strokes_test.go` (Round2 freeze row only)

**Candidates.**

- Merge create defaults. `TestCreateHasDefaultTeams` + `TestCreateAppliesDefaultTimings` +
  `TestCreateDefaultsToTeamsFormat` (+ Easy default mode if not kept in B).
- Table rename/pick rejects. `TestRenameTeamRejectsUnknownTeam`,
  `TestRenameTeamRejectsInvalidName`, `TestPickTeamRejectsUnknownTeam`,
  `TestPickTeamRejectsUnknownPlayer`.
- Table settings frozen after lock. `TestUpdateSettingsFrozenAfterLock`,
  `TestSetPlayFormatFrozenAfterLock`, `TestUpdateSettingsRound2ModeFrozenAfterLock` (move the
  Round2 row out of strokes into this table).
- Table submission rejects. `TestSubmitEntryRejectsOverLimit`,
  `TestSubmitEntryRejectsInvalidText`, `TestSubmitEntryRejectsUnknownPlayer`,
  `TestEditEntryRejectsInvalidText`, `TestEditEntryRejectsUnknownID`,
  `TestRemoveEntryRejectsUnknownID`. Keep edit/remove happy paths separate.

**Verify.**
`go test ./server/registry -run 'TestCreate|TestRename|TestPickTeam|TestUpdateSettings|TestSetPlayFormat|TestSubmit|TestEdit|TestRemove' -cover`

### D. Registry play rejects + duration table

- [x] Landed

**Files.** `server/registry/play_test.go`, `server/registry/play_penalty_test.go`

**Candidates.**

- Parameterize StartTurn duration twins. `TestStartTurnHonorsConfiguredTurnDuration` vs
  `TestStartTurnHonorsLobbyConfiguredTurnDuration`.
- Table actor/idle rejects. `TestStartTurnRejectsNonDescriber`, `TestGotItRejectsNonDescriber`,
  `TestGotItRejectsWithoutActiveTurn`, `TestPenaltyRejectsNonDescriber`,
  `TestPenaltyRejectsWithoutActiveEntry`. Keep `TestStartTurnRejectsWhenTurnAlreadyActive`,
  `TestStartTurnRejectsEmptyHat`, and `TestPenaltyRejectsAfterTurnEndsFromLastEntryPenalized`
  (extra state).
- Keep races and one-winner clock tests separate.

**Verify.**
`go test ./server/registry -run 'TestStartTurn|TestGotIt|TestPenalty|TestTeamsPenalty|TestFFAPenalty' -cover`

### E. Registry strokes tables

- [x] Landed

**Files.** `server/registry/strokes_test.go`

**Candidates.**

- Table reject/abort rows on `reachDrawingTurn`: `TestStrokeFillRejectedWithLiveStroke`,
  `TestStrokeUndoRejectedWithLiveStrokeOrEmpty`, `TestStrokeClearRejectedWhenEmpty`,
  `TestStrokeClearAbortsLiveStroke` (plus non-describer / outside-drawing if they share setup).
- Pair `TestStrokesClearedOnGotIt` with `TestStrokesClearedOnTimeout`.
- Pair `TestStrokeBufferStrokeCountCap` with `TestStrokeBufferPointCap`.
- Keep fill/undo/clear success cases and wire JSON round-trips separate.
- Round2 freeze row already moved in chunk C if C landed first.

**Verify.** `go test ./server/registry -run TestStroke -cover`

### F. Registry recap reject (+ optional revise matrix)

- [x] Landed

**Files.** `server/registry/play_recap_test.go`

**Candidates.**

- Table rejects. `TestRecapCommandsRejectWrongStage`, `TestRecapCommandsRejectNotInRecap`,
  `TestRecapCommandsRejectNonDescriber`, `TestReviseTurnOutcomeRejectsInvalidOutcome`,
  `TestReviseTurnOutcomeRejectsUnknownEntry`.
- Optional second commit in the same PR. Table score-toggle revises
  (`Got↔Penalty`, Got/Penalty→neutral, FFA Got→neutral) only if expected scores and Hat size stay
  literal. Keep issue-68 missed→Got boundary tests out of that matrix.
- Do not retouch keepers already cleaned in chunk A in the same commit if avoidable.

**Verify.**
`go test ./server/registry -run 'TestRecap|TestRevise|TestConfirm|TestTurnTimeout|TestPenaltyHold' -cover`

### G. Hub WS tables (transport layer only)

- [x] Landed

**Files.** `server/hub/ws_*_test.go`, `broadcaster_test.go`, `hub_test.go`,
`actor_revalidation_test.go` (not race, not protocol fixtures, not conn-scoping gate)

**Candidates (ordered inside the PR or as sequential micro-commits).**

- Delete dedicated `NOT_HOST` tests already in `TestWSHostCommandsRejectNonHost`.
  `TestWSUpdateSettingsRejectedForNonHost`, `TestWSSetPlayFormatRejectedForNonHost`.
- Delete or fold FFA stroke subset. `TestFFADrawingStrokeRelayFanOut` is a subset of
  `TestDrawingStrokeRelayFanOut` for the start-point fan-out.
- Add assignment rows (`shuffleAssignments`, `resetAssignments`) to
  `TestWSHostCommandsRejectNonHost`. Do not fold `NOT_YOUR_SEAT` kick denies into that table.
- Table post-lock `ROSTER_LOCKED`: `TestAddPlayerThenRejectAfterLock`,
  `TestRemovePlayerRejectedAfterLock`.
- Merge connect snapshot twins. `TestWSSendsSnapshotOnConnect` + `TestWSSnapshotIncludesTeams`.
- Broadcaster tables. Continue twins (`PenaltyScoredContinue` / `GotItScoredContinue`). GotIt
  boundary mapping (`TurnEnded` / `RoundEnded` / `Finished`).
- Table terminal enqueue when buffer full in `hub_test.go` (keep ordinary overflow separate).
- Table reap `gameEnded` Configuration vs Play.
- Merge play-command deny tables (`TestWSPlayerTurnCommandsRejectNonDescriber` +
  `TestWSPlayCommandRejectionsMapDomainCodes`) if the shared fixture stays readable.
- Table shared-device seat-mutation negatives (`NOT_YOUR_SEAT`, `CANNOT_REMOVE_HOST`). Leave kick
  happy paths alone.
- Thin carry-over restated in `TestWSPlaysThroughRoundsToFinished` if
  `TestWSRoundCarryOverContinuesSameDescriber` keeps the detailed leftover-clock asserts.
- Table `handleGotIt` seat-cleared vs stale-epoch. Keep
  `TestRequireActingPlayerRejectsClearedSeat` as the helper unit.

**Verify.** `go test ./server/hub -cover`

### H. Web layering. Connection vs fold vs canvasStore

- [x] Landed

**Files.** `web/src/game/connection.test.ts`, `web/src/game/foldGameEvent.test.ts`,
`web/src/game/connection.strokes.test.ts`, `web/src/drawing/canvasStore.test.ts`

**Rule.**

- Fold tests own pure `foldDelta` / snapshot / optimistic fold helpers.
- `CanvasStore` owns canvas rules (gen ignore, no double-paint, fill/undo/clear).
- Connection owns socket lifecycle, seq gap, reconnect, optimistic *send*, relay payload shape,
  and clears driven by WS events.

Delete connection cases that only re-assert fold or canvasStore after confirming identical
inputs and outputs. Named overlaps include team/stage/settings folds, submission
entrySubmitted, optimistic submit/edit/remove (keep connection only where lastSeq / echo /
requestSnapshot matters), and stroke gen/dedup/fill/undo/clear twins.

**Also in this chunk or G.** Table stroke-clear events inside `connection.strokes.test.ts`
(`entryGuessed` / `turnEnded` / `strokeCleared`). Mirror the same table shape inside
`LocalEngineTransport.test.ts` without merging the two files.

**Coordinate.** [91](../91-split-foldgameevent.md) will split fold tests by module. Prefer dedup
**before** or **inside** that split.

**Verify.** vitest on the listed files with coverage.

### I. Web `lobbyStartBlockReason` + small helper tables

- [x] Landed

**Files.** `web/src/game/connection.test.ts`, `web/src/game/lobbyStartBlockReason.test.ts`,
`web/src/game/useGame.test.ts`, `web/src/game/envelopeValidator.test.ts`,
`web/src/drawing/strokeCompression.test.ts`

**Candidates.**

- Drop the five roster accept/reject cases from `connection.test.ts`
  `describe('lobbyStartBlockReason')`. Canonical boolean coverage is
  `lobbyStartBlockReason.test.ts` + `testdata/lobby_roster_cases.json`. Move i18n *keys* into
  that fixture suite or one `it.each` next to it.
- Keep `folds playFormat from settingsChanged` in connection (mis-nested today).
- Table `canHostCommands` and `useGame` terminal statuses.
- Table `parseEnvelope` null cases. Table `shouldSendPoint`. Delete
  `compression toggle constant is enabled by default` if it only pins
  `STROKE_COMPRESSION_ENABLED === true`.

**Verify.**
`cd web && npx vitest run src/game/lobbyStartBlockReason.test.ts src/game/connection.test.ts src/game/useGame.test.ts src/game/envelopeValidator.test.ts src/drawing/strokeCompression.test.ts --coverage`

### J. Web UI view tables

- [x] Landed

**Files.** `LobbyView`, `PlayView`, `TurnRecapView`, `FinishedView`, `Round2ModeControl`,
`GameInfoDrawer`, `GameInfoPanel` tests under `web/src/`

**Candidates.**

- Lobby vs `Round2ModeControl`. Keep control widget tests. Keep one Lobby wiring test for
  `updateSettings`. Drop the Lobby copy of read-only Round2 labels.
- `GameInfoDrawer` vs `GameInfoPanel`. Extract shared content checks. Keep one Drawer-only
  open/close test.
- `PlayView`: Merge describer HUD one-assert splits (penalty badge, hat count, turn score, round
  label). Table penalty send (`penaltyMode` / `round2Mode` / button name). Merge hide-controls
  twins that differ only by `round2Mode`.
- `TurnRecapView`: Table revise outcome buttons. Table discard-tally visible vs omitted.
- `LobbyView`: Table lock/start enablement and kick visibility.
- `FinishedView`: Table callout fixtures. Do not merge `StatCallouts.test.tsx` selection policy
  into FinishedView.

**Verify.** vitest on those files with coverage.

### K. E2e-internal consolidate

- [x] Landed

**Files.** `web/e2e/`

**Prefer after [94](../94-e2e-gaps-penalty-carry-kick.md)** so new depth specs land on a stable ID
map. Still allowed earlier if renumbers are coordinated.

**Candidates (subtract clones first).**

- True clone. `E2E-E06` (drawing-round) vs `E2E-G07` (reconnect). Keep E06 (asserts ink before
  reload). Drop G07 or make E06 the single authoritative case.
- ID collision. Two different tests labeled `E2E-H14` (shared-device mid-handoff vs
  offline-commands). Renumber one.
- Fold smoke `E2E-A02` into `E2E-B01` if B01 keeps nickname + splash Join asserts.
- Fold `E2E-B04` into `E2E-B03` if B03 already covers remote "On this device" absence.
- Merge `E2E-D02` seated-player asserts into `E2E-D01` (same Switch click).
- Parameterize `E2E-C06` / `C07` / `C08` (and optionally D04) as one setup with expected copy
  rows. Still e2e UI. Do not delete them solely because unit `lobbyStartBlockReason` exists.
- Weak / redundant vs unit or harness. Consider dropping `E2E-A07` (create API timers; covered by
  `server_test.go` + `api.test.ts`; ends with a helper-constant pin) and `E2E-J02` (health;
  `webServer` already waits on `/api/health`). Only if the smoke budget still proves the binary
  is up some other way.
- Do **not** delete smoke G01/G02 because full G03–G07 exist.
- Do **not** delete I01, I03, S01, E05, or the smoke gate to dedupe parity/unit.

**Verify.** `make e2e` smoke plus the touched `@full` specs. Gate is "same scenarios remain
reachable, fewer clones."

### L. Web `localEngine` merge / parameterize (after 95)

- [x] Landed

**Files.** Split files from [95](95-unit-test-architecture.md), or
`web/src/local/localEngine.test.ts` with **no file moves** if 95 is not started.

**Rule.** Do not redo 95's split. Inside each `describe` (or post-95 file).

- Table recap revise score toggles that share `reachSingleEntryTurn`. Keep final-Round empty-Hat
  finish and FFA credit revises separate (ADR 0016 / FFA rules).
- Table developer-mode reject one-liners (`devSkipTimer` / `devJumpToRound` /
  `devJumpToFinished` / `devFillEntries`).
- Parameterize Easy/Hard/FFA/carry/telemetry only *inside* the post-95 files. Do not drop a
  facade case until the matching `engine/*.ts` seam test or parity script asserts the same
  outcome (95 keeps facade coverage).

**Verify.** `npx vitest run src/local/localEngine*.test.ts --coverage` (or the post-95 set)

### M. Main package reaper progress table

- [x] Landed

**Files.** `server/reaper_test.go`

**Candidates.** Table `TestReaperPlayProgressResetsClock`, `TestReaperPlayProgressResetsOnGotIt`,
`TestReaperPlayProgressResetsOnTurnEnd`. Leave snapshot/delete race tests and TTL policy tests
alone.

**Verify.** `go test ./server -run TestReaper -cover`

## Notes

- [95](95-unit-test-architecture.md) owns splitting `localEngine.test.ts` and filling Go 0%
  paths. This issue owns dedup / tables / merge-assertions. Do both. Do not collapse them.
- [94](../94-e2e-gaps-penalty-carry-kick.md) adds penalty / carry / kick e2e. Chunk K only removes
  internal clones and renumbers collisions.
- [91](../91-split-foldgameevent.md) may absorb chunk H if the fold split lands first.
- Prefer the existing hub table style (`ws_host_authz_test.go`) and registry
  `TestJoinRejections` as Go reject-table patterns.
- Accidental triples (Go unit + `localEngine` + parity script) for Easy/Hard/FFA/carry/recap are
  intentional dual-engine coverage until 95 seeds submodule tests from parity. Do not delete the
  TS facade row in this issue's Go chunks.

## Landed as

- [#128](https://github.com/dasdy/hat-game/pull/128) A. registry overlay deletions
- [#129](https://github.com/dasdy/hat-game/pull/129) B. Easy discard assert merge
- [#131](https://github.com/dasdy/hat-game/pull/131) C. lobby create and reject tables
- [#135](https://github.com/dasdy/hat-game/pull/135) D. play start and actor rejects
- [#138](https://github.com/dasdy/hat-game/pull/138) E. drawing stroke rejects and caps
- [#136](https://github.com/dasdy/hat-game/pull/136) F. recap command rejects
- [#130](https://github.com/dasdy/hat-game/pull/130) G. hub WS host and relay tables
- [#132](https://github.com/dasdy/hat-game/pull/132) H. connection fold and canvas twins
- [#139](https://github.com/dasdy/hat-game/pull/139) I. lobby helpers and roster clones
- [#137](https://github.com/dasdy/hat-game/pull/137) J. lobby play and recap views
- [#143](https://github.com/dasdy/hat-game/pull/143) K. e2e-internal consolidate
- [#133](https://github.com/dasdy/hat-game/pull/133) L. localEngine recap and dev tables
- [#142](https://github.com/dasdy/hat-game/pull/142) M. reaper play-progress table
