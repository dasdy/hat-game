# Local games run on a client-side engine reusing the online event shape

A **Local game** keeps all state on one device, with no server registry and no WebSocket
once the static app has loaded. A TypeScript game engine on the client implements the same
domain rules as the Go server: stage gates, partial seal, Hat draw, timer expiry, scoring,
and Entry secrecy. The React UI uses one `GameView` fold for both modes. Online clients
receive events from `/ws`; local clients receive the same shaped domain events from an
in-process `LocalEngineTransport` that dispatches commands directly to the engine.

We chose a parallel TypeScript implementation over compiling Go to WASM, because the offline
constraint does not justify the WASM toolchain and bundle cost. We also chose it over a
UI-only state machine, because local play must honor the same invariants as online play:
secret Entry text, partial seal, Hat refill. Parity is enforced by mirroring acceptance
criteria from the online gameplay issues in local-engine tests, not by sharing executable
code across Go and TypeScript.

## Consequences

- Two rule implementations must stay aligned when domain behavior changes. Update both, and
  their tests, in the same change.
- Extend `web/src/game/protocol.ts` while landing online issues 01-06, then treat it as the
  stable contract before substantial local-engine work (issues 14-15).
- The wire event protocol (ADR 0002) doubles as the local engine's internal UI API. That
  coupling is deliberate and keeps one reducer path, but it surprises readers who expect the
  protocol to be transport-only.
- Timer authority moves to the client for **Local games**. Clock skew across devices is
  irrelevant because there is only one device.
- Online concerns, namely rejoin tokens, grace windows, host transfer, and server reapers, do
  not apply to **Local games**. Client-side idle timeouts and explicit abandon bound orphaned
  in-progress local state.
- Round 2 is Charades-only in v1 (ADR 0003). There is no `round2Mode` setting and no canvas in
  the local engine until product scope expands.
