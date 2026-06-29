# 55 — State machine unhappy-path test coverage

## Context

Play lifecycle is implemented as **stage guards + command dispatch + clock sweeps** — not a
standalone state-machine type. Online rules live in `server/registry_mutate.go`, `play.go`,
`play_recap.go`, `config.go`, and `submission.go`; the Local game engine mirrors them in
`web/src/local/localEngine.ts` (ADR 0006).

Happy paths and WS authorization denies are well tested (see
[22](done/22-ws-host-command-coverage.md)). Server statement coverage is ~83% (`go test -cover
./server/...`), but many **domain guard rejections** and nearly all **local-engine error paths**
are untested. This slice closes those gaps without changing production behavior unless tests
surface bugs.

Relates to [42](42-protocol-contract-and-error-sync.md) (error-code sync) and
[45](done/45-ci-and-test-infrastructure.md) (coverage gates) but focuses on **behavioral
rejections**, not CI plumbing.

## Problem

### Go server — implemented error codes with weak or missing tests

| Error code | Source | Gap |
|------------|--------|-----|
| `TURN_ALREADY_ACTIVE` | `StartTurn` | No test for double Start while turn active |
| `HAT_EMPTY` | `StartTurn` | No test for Start tap with empty Hat (distinct from mid-turn empty-Hat recap, which is tested) |
| `TURN_NOT_ACTIVE` | `GotIt` | Penalty covered; GotIt not directly tested |
| `NOT_DESCRIBER` | `guardDescriberTurn` | StartTurn only; GotIt/Penalty code assertion missing |
| `WRONG_STAGE` | play/submission guards | StartPlay / SubmitEntry / GotIt from wrong stage not domain-tested |
| `ENTRY_INVALID` | `SubmitEntry` | No blank/overlong entry test |
| `ENTRY_LIMIT` | `SubmitEntry` | Failure checked but not exact code |
| `PLAYER_NOT_FOUND` | `SubmitEntry` | WS assignTeam only; domain path untested |
| `NOT_IN_RECAP` | recap revise/confirm | No dedicated test |
| `INVALID_OUTCOME` | recap revise | No test |
| `ENTRY_NOT_FOUND` | recap revise | No test |
| `MISSED_NOT_EDITABLE` | recap revise | No test |
| `NOT_DESCRIBER` (recap) | `guardDescriberRecap` | Guard at 62.5% coverage |
| `INVALID_CREDIT` (recap) | FFA revise | Behavior tested; error code not asserted |
| `TEAM_NOT_FOUND`, `NAME_INVALID` | config | Partial; rename/pick unknown team gaps |
| `INVALID_TOKEN` | shared-device reclaim | Connection fold only |

Coverage hotspots (reject branches): `StartTurn` 86.7%, `GotIt` 88.9%, `guardSubmission`
66.7%, `guardDescriberRecap` 62.5%, `ReviseTurnOutcome` 81.8%. WS handlers
`handlePenalty`, `handleReviseTurnOutcome`, and `handleStrokeClear` show **0%** on error paths.

### Local engine — severe gap

`web/src/local/localEngine.test.ts` has ~20 happy-path tests and **3 explicit rejection
tests** (`WRONG_STAGE`, `NOT_IN_INTERMISSION`, `NOT_HANDOFF_SAFE`). Every other `err('…')`
path in `localEngine.ts` is untested:

- **Configuration:** `NAME_INVALID`, `SETTINGS_BOUNDS`, `ROSTER_NOT_READY`, `TEAM_BOUNDS`,
  `TEAM_NOT_EMPTY`, `TEAM_NOT_FOUND`, `NOT_TEAMS_FORMAT`, `CANNOT_REMOVE_HOST`,
  `PLAYER_NOT_FOUND`
- **Submission:** `ENTRY_INVALID`, `ENTRY_LIMIT`, play commands from wrong stage
- **Play:** `NOT_DESCRIBER`, `TURN_ALREADY_ACTIVE`, `HAT_EMPTY`, `TURN_NOT_ACTIVE`
- **Dispatch:** unknown command → `WRONG_STAGE`

FFA local tests cover describer rotation happy path only; `INVALID_CREDIT` and +2/+1 scoring
rejections are untested (issue [18](18-free-for-all-local-play.md) still open).

## Proposed approach

1. **Error-code matrix (Go)** — table-driven helper: given `(command, fixture stage, actor)`,
   assert exact `commandError.Code` and no state mutation. Start with play loop
   (`StartTurn`, `GotIt`, `Penalty`, recap commands), then submission and config gaps.
2. **Recap unhappy paths (Go)** — tests in `play_recap_test.go` for `NOT_IN_RECAP`,
   `INVALID_OUTCOME`, `ENTRY_NOT_FOUND`, `MISSED_NOT_EDITABLE`, non-describer
   revise/confirm; upgrade existing FFA invalid-guesser test to assert `INVALID_CREDIT`.
3. **Play guard tests (Go)** — in `play_test.go`: `TURN_ALREADY_ACTIVE`, `HAT_EMPTY`,
   `GotIt`/`Penalty` when turn inactive or wrong actor; `StartPlay`/`SubmitEntry` wrong stage.
4. **WS mirror (Go)** — minimal wire tests for play-command rejections not yet covered
   (`penalty`, `reviseTurnOutcome`, `confirmTurnRecap` error paths).
5. **Local engine parity (TS)** — table-driven `dispatch()` rejection tests mirroring Go matrix
   for codes the local engine implements today; defer recap codes until local recap ships
   (issue [38](done/38-turn-recap-scoreboard-ux.md); online only — local recap still deferred).
6. **Optional:** test or script diffing Go `commandError` codes against codes asserted in
   `_test.go` (feeds into issue 42 later).

## Acceptance criteria

### Go — play loop

- [x] `StartTurn` rejects with `TURN_ALREADY_ACTIVE` when turn already active; no mutation
- [x] `StartTurn` rejects with `HAT_EMPTY` when Hat is empty at Start tap; no mutation
- [x] `GotIt` rejects with `TURN_NOT_ACTIVE` when no active entry / turn inactive; no mutation
- [x] `GotIt` rejects with `NOT_DESCRIBER` for non-describer (code asserted)
- [x] `Penalty` rejects with `NOT_DESCRIBER` (code asserted, not just `err != nil`)

### Go — recap

- [x] `ReviseTurnOutcome` / `ConfirmTurnRecap` reject with `NOT_IN_RECAP`, `NOT_DESCRIBER`,
      `WRONG_STAGE` as appropriate
- [x] Recap revise rejects `INVALID_OUTCOME`, `ENTRY_NOT_FOUND`, `MISSED_NOT_EDITABLE` with
      exact codes
- [x] FFA recap revise invalid guesser asserts `INVALID_CREDIT` (upgrade existing test)

### Go — submission & config

- [x] `SubmitEntry` rejects `ENTRY_INVALID`, `ENTRY_LIMIT` (exact code), `PLAYER_NOT_FOUND`
- [x] `StartPlay` rejects `WRONG_STAGE` outside submission
- [x] Config gaps: at least one test each for untested `TEAM_NOT_FOUND`, `NAME_INVALID` paths

### Go — WS

- [x] Wire-level rejection tests for `penalty`, `reviseTurnOutcome`, `confirmTurnRecap` mapping
      domain codes

### Local engine

- [x] Table-driven unhappy-path tests covering all error codes implemented in `localEngine.ts`
      today (except recap-only codes deferred)
- [x] FFA `INVALID_CREDIT` on `gotIt` once issue 18 behavior lands; or document deferral in
      Notes

### Verification

- [x] `make test` passes
- [x] `StartTurn` / `GotIt` / `guardDescriberRecap` function coverage rises on reject branches
      (record baseline in PR)

## Blocked by

- None for Go play/submission/config gaps
- Local recap rejection tests blocked on local recap implementation
  ([38](done/38-turn-recap-scoreboard-ux.md) / [18](done/18-free-for-all-local-play.md) for FFA scoring)

## Notes

- Pure test additions; no production behavior change expected unless tests reveal bugs.
- Mirror patterns from `play_penalty_test.go` (`errors.As` + code assert) and
  `ws_host_authz_test.go` (table-driven WS negatives).
- Do not duplicate issue [49](49-drawing-surface-tests.md) (drawing surface) or issue 22 (host
  auth) scope — only fill remaining play-state-machine holes.
- After merge, move to `docs/issues/done/` when all checkboxes checked.
- Local FFA `INVALID_CREDIT` on `gotIt` is covered by `rejects invalid FFA got it credit`;
  recap-only codes remain deferred until local recap ships.
- Coverage after this slice: `StartTurn` 100%, `GotIt` 100%, `guardDescriberRecap` 100%;
  server statements ~87%.
