# Local games run on a client-side engine reusing the online event shape

A **Local game** keeps all state on one device with no server registry and no WebSocket
after the static app is loaded. A TypeScript game engine on the client implements the same
domain rules as the Go server (stage gates, partial seal, Hat draw, timer expiry, scoring,
Entry secrecy). The React UI uses one `GameView` fold for both modes: online clients
receive events from `/ws`; local clients receive the same shaped domain events from an
in-process `LocalEngineTransport` that dispatches commands directly to the engine.

We chose a parallel TypeScript implementation over compiling Go to WASM because the offline
constraint does not justify the WASM toolchain and bundle cost, and over a UI-only state
machine because local play must honor the same invariants (secret Entry text, partial seal,
Hat refill) as online play. Parity is enforced by mirroring acceptance criteria from the
online gameplay issues in local-engine tests, not by sharing executable code across Go and
TypeScript.

## Consequences

- Two rule implementations must stay aligned when domain behavior changes; update both and
  their tests in the same change.
- Extend `web/src/game/protocol.ts` while landing online issues 01–06, then treat it as the
  stable contract before substantial local-engine work (issues 14–15).
- The wire event protocol (ADR 0002) doubles as the local engine's internal UI API — a
  deliberate coupling that keeps one reducer path but surprises readers who expect the
  protocol to be transport-only.
- Timer authority moves to the client for **Local games**; clock skew across devices is
  irrelevant because there is only one device.
- Online concerns (rejoin tokens, grace windows, host transfer, server reapers) do not apply
  to **Local games**; orphaned in-progress local state is bounded by client-side idle
  timeouts and explicit abandon.
- Round 2 is Charades-only in v1 (ADR 0003); no `round2Mode` setting or canvas in the local
  engine until product scope expands.
