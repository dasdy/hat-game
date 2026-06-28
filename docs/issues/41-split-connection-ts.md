# 41 — Split `connection.ts` god module

## Context

`web/src/game/connection.ts` is ~1,200 LOC and owns WebSocket transport, event folding,
rejoin/`localStorage` persistence, canvas stroke batching, and command dispatch. Issues
[40](done/40-game-transport-and-fold-extractor.md) extracts the fold; this slice finishes
decomposing the remainder.

## Problem

The module's size makes every protocol or persistence change risky and slows review.
Transport concerns (connect, reconnect, `send`, message parsing) are intertwined with domain
fold side effects and drawing sync. `send()` silently no-ops when the socket is null, hiding
caller bugs. `handleMessage` uses `JSON.parse` + `as Envelope` with no runtime shape check,
so malformed server payloads corrupt state or throw deep in the fold.

## Proposed approach

Split into focused modules, for example:

- **`wsTransport.ts`** — connect lifecycle, heartbeat, `send`, raw message dispatch
- **`gamePersistence.ts`** — rejoin token, game id storage (already partially separable)
- **`canvasSync.ts`** — stroke batching and drawing-round wire helpers
- **`connection.ts`** — thin façade composing the above + `GameTransport` implementation

Add a lightweight envelope validator (e.g. zod or hand-rolled type guards) at the transport
boundary; invalid messages log and drop without folding. Make `send()` return a boolean or
throw when disconnected so callers can surface errors.

Reconnect/closed UX improvements are tracked in [52](52-connection-reconnect-ux.md); keep
this slice structural.

## Acceptance criteria

- [ ] `connection.ts` reduced to a thin composer; no single file over ~400 LOC for transport/fold/persistence/canvas concerns
- [ ] WebSocket, persistence, and canvas sync are importable and testable in isolation
- [ ] Incoming messages are validated before fold; malformed envelopes do not mutate game state
- [ ] `send()` documents disconnected behavior; callers that require delivery handle failure explicitly
- [ ] Existing `connection.test.ts` passes; new unit tests cover validator and disconnected `send`
- [ ] Online play behavior unchanged (reconnect, rejoin, drawing sync)

## Blocked by

- 40 — `GameTransport` & fold extractor (recommended order: 40 then 41)

## Notes

- Do not change wire protocol shapes; internal module boundaries only.
- Issue [42](42-protocol-contract-and-error-sync.md) may share validator types with Go contract tests.
