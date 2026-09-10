# Contributing

## Extending the wire protocol

Online play mirrors the Go server (`server/hub/protocol.go`, `server/registry/wire.go`, handlers) and the
TypeScript contract (`web/src/game/protocol.ts`). A field or message type change must land in
**both** engines when the behavior applies to local play too (ADR 0006).

### Checklist

When adding or changing a **server event** or **client command**:

1. **Go wire types** — one home per direction (ADR 0013). Outbound event payloads are typed
   structs in `server/registry/wire_events.go`, the shared view types in
   `server/registry/wire.go`; inbound command payloads are `*Cmd` structs in
   `server/hub/protocol.go`, with the handlers that unmarshal them. Never build a payload as an
   ad-hoc `map[string]any`: the secrecy gate and the client contract both key off the struct.
   An outbound struct built from Game state gets its projection in
   `server/registry/wire_views.go`, as a free function taking a `*Game` — never as a method on
   `Game`, which is what keeps the wire vocabulary out of the model.
   Transport-only bodies that carry no Game state (the welcome ack, errors, reclaimed seats, the
   drawing relay) stay unexported in `server/hub/protocol.go` beside the envelope.

   **If the payload carries a secret** — author-private Entry text or the Describer-only recap
   log — give it a `scopeFor(RecipientView)` method in `server/registry/scoping.go`'s family and
   make the secret field a pointer or slice with `omitempty`. `ScopeEventPayload` is the only
   place that decides who may see it; the payload only declares which field holds it. Never strip
   a secret at the broadcast site.
2. **Go vocabulary** — add an `event*` constant in `server/hub/protocol.go` or register the
   command in `commandHandlers` (`server/hub/ws_handlers.go`). Event names are parsed from
   `protocol.go` by content, not by path; error codes are scanned from emission sites across every
   package — no hand-maintained list. Keep the constants lowercase-`event`-prefixed: that prefix
   is what the scanner matches.
3. **Go handler / emitter** — implement the handler or broadcast site; return stable
   `domain.CommandError` codes for rejections (ADR 0004). The scanner in
   `server/protocol_contract_scan.go` finds emission sites by the literal text
   `CommandError{Code:`, a `sendError(...)` call, or a `"code": "..."` JSON literal, so keep one
   of those spellings. A code that only ever appears inside a typed struct literal is invisible
   to it — declare it as a `...Code = "..."` const instead, which the scanner also reads.
4. **TypeScript contract** — extend `ServerEventType` / `ClientCommandType` and payload
   interfaces in `web/src/game/protocol.ts`.
5. **Client fold** — handle the event in `web/src/game/foldGameEvent.ts` (or mark it
   out-of-band in `OUT_OF_BAND_FOLD_EVENTS`).
6. **Connection / local engine** — send or apply the command in `web/src/game/connection.ts`
   and, when applicable, `web/src/local/localEngine.ts`.
7. **Error translations** — map new server error codes in
   `web/src/i18n/translateApiError.ts` and `web/src/locales/en/errors.json` +
   `web/src/locales/uk/errors.json`, or add the code to `untranslatedErrorCodes()` in
   `server/protocol_contract.go` with a deliberate reason.
8. **Contract tests** — regenerate shared fixtures when representative shapes change:
   ```bash
   go test ./server ./server/hub -run TestProtocol -update
   ```
   Two packages: the vocabulary and error-code manifests are scanned server-wide from `main`,
   while the representative wire fixtures are built from the protocol DTOs and live with them in
   `hub`. Every test that writes a contract golden is named `TestProtocol*` on purpose — `-run`
   is an unanchored substring match, so a golden whose test sits outside that family would be
   skipped here and go stale without warning.
   CI runs `server/protocol_contract_test.go` and `web/src/game/protocolContract.test.ts`
   against `testdata/protocol_vocab.json`, `testdata/error_codes.json`, and
   `testdata/protocol_fixtures/`.

### Regenerating generated client constants

Lobby numeric bounds are generated separately (issue 24) from the consts in
`server/domain/lifecycle.go`, which are their source of truth:

```bash
go test ./server/domain -run TestLobbyBoundsTSInSync -update
```
