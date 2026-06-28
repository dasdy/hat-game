# 42 — Protocol contract tests & error-code sync

## Context

Go types in `server/protocol.go` and TypeScript in `web/src/game/protocol.ts` are maintained
by hand. Issue [24](done/24-shared-lobby-bounds-source-of-truth.md) fixed lobby numeric
bounds drift; the wire event/command vocabulary remains a dual manual copy. Server errors use
string codes (ADR 0004); the client maps them in `translateApiError.ts`. Adding a protocol
field today touches Go structs, TS types, fold branches, WS handlers, and often tests — four
or more touch points with no CI guard.

## Problem

Protocol and error-code drift is discovered only at runtime or during manual review. New
server `ErrorCode` values can ship without client translations. Extending the protocol is
error-prone and has no automated contract test. `handleMessage` trusts parsed JSON (see
[41](41-split-connection-ts.md) for client-side validation).

## Proposed approach

1. **Contract tests** — golden JSON fixtures generated from Go (or checked in) asserted by
   Vitest and/or Go tests so event/command envelopes stay aligned. Fail CI on shape mismatch.
2. **Error-code sync** — single manifest (YAML/JSON) or generated enum consumed by Go and TS,
   or a test that diffs `server` error constants against `translateApiError` keys.
3. **Extension checklist** — document required touch points in issue Notes or `CONTRIBUTING`
   snippet; optional CI script lists files that must change when `protocol.go` edits.
4. Prefer the smallest mechanism that prevents drift; full protobuf/OpenAPI codegen is out of
   scope unless cost is justified.

## Acceptance criteria

- [x] CI fails when Go protocol samples and TS `protocol.ts` expectations diverge (representative events + commands)
- [x] CI fails when a server error code lacks a client translation key (or explicit allowlist for intentional gaps)
- [x] Documented checklist for adding a new event/command field (Go + TS + fold + handler + test)
- [x] At least one round-trip fixture test per major stage (lobby, submission, play turn)
- [x] No change to on-wire JSON format unless required for test harness

## Blocked by

- None — can start immediately

## Notes

- Lobby bounds codegen pattern from issue 24 is the precedent; this slice generalizes to the event vocabulary.
- Coordinate envelope validation with [41](41-split-connection-ts.md).
