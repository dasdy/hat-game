# 64 — Close remaining test coverage gaps

## Context

The test suite is strong: `go test -race -cover` in CI, Vitest + tiered Playwright, a golden
protocol contract test, and explicit coverage of penalty/recap/FFA scoring and the Secret Entry
invariant at the Go layer. Review found no `.only`/`fdescribe` left behind. A few targeted gaps
remain.

## Problem

- **No UI-level Secret Entry guard:** Go tests prove a Guesser/Watcher never receives entry text,
  but there is no e2e asserting the Guesser page never *displays* entry text during Play (no UI
  regression guard).
- **No shared-device + reconnect-mid-handoff e2e:** `shared-device.spec.ts` and `reconnect.spec.ts`
  exist separately; the combination (reload a local seat mid-handoff while another seat is active)
  is untested.
- **Protocol golden fixtures miss Finished/Intermission:** `protocol_contract_test.go` locks
  Lobby/Submission/Play stages but not the Finished snapshot or an intermission/roundEnded event.

## Acceptance criteria

- [ ] `@full` e2e: a Guesser's page never shows entry text during a Play turn
- [ ] `@full` e2e: shared-device seat reloads mid-handoff and recovers correct active-seat state
- [ ] Protocol golden fixtures extended to cover the Finished snapshot and a roundEnded/intermission
      event (wire shape locked)

## Blocked by

- None

## Notes

- Extends [54](54-comprehensive-e2e-suite.md) and
  [42](done/42-protocol-contract-and-error-sync.md). All Low/Medium; no core-logic gap found.
