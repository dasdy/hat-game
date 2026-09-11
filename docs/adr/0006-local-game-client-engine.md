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
secret Entry text, partial seal, Hat refill. Parity is enforced by the golden-script harness
in `testdata/parity/` (issue 86): both engines assert the same expectation files, with the Go
engine as the authority when regenerating. Mirrored unit tests still cover engine-local
edges the harness does not script.

## Consequences

- Two rule implementations must stay aligned when domain behavior changes. Update both, and
  their tests, in the same change. When a rule change alters a golden outcome, regenerate the
  expectation from Go (`HAT_PARITY_UPDATE=1 go test ./server/registry -run TestParity`), review
  the diff, and run both suites.
- `web/src/game/protocol.ts` is the shared wire contract and the local engine's UI API. Keep
  extending it whenever Online and Local both need the change (see `docs/CONTRIBUTING.md`).
- The wire event protocol (ADR 0002) doubles as the local engine's internal UI API. That
  coupling is deliberate and keeps one reducer path, but it surprises readers who expect the
  protocol to be transport-only.
- Timer authority moves to the client for **Local games**. Clock skew across devices is
  irrelevant because there is only one device.
- Online concerns, namely rejoin tokens, grace windows, host transfer, and server reapers, do
  not apply to **Local games**. Client-side idle timeouts and explicit abandon bound orphaned
  in-progress local state.
- Round 2 mode (`round2Mode`, Charades or Drawing) is Host-configurable on the same device,
  matching Online (ADR 0003). Drawing strokes live in a client-side `CanvasStore` owned by
  `LocalEngineTransport`; the rule engine itself holds no canvas state.
