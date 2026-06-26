# 10 — Shared device (one phone, multiple Players)

## What to build

Support the pass-around-phone pattern from the physical game: one browser holds multiple
Player seats and **Handoffs** between them at neutral screens. A **Player** is a roster
seat; a **client** is the live WebSocket — decoupled, not 1:1 (see `CONTEXT.md`:
**Shared device**, **Active Player**, **Handoff**).

During **Configuration**, a seated client can `addPlayer` to seat additional Players on
the same WebSocket (explicit "someone else on this phone?" flow). After roster lock, no
new seats — the device only switches among Players already on it.

At Handoff-safe points the client sends `activatePlayer`; the server scopes snapshots and
events to the **Active Player** (Describer secret Entry, author-private Submission
entries, etc.). Play Handoffs require an explicit tap on the ready splash before secrets
flow — the phone must actually change hands.

**Host hybrid scoping:** when the Host seat is on a shared device, Host commands are
accepted at the **client** level (executed as the Host Player) regardless of Active
Player — so whoever holds the phone can start Play without Handoff back to the Host
first. All non-Host commands remain Active-Player-scoped.

On disconnect, every Player seated on that client is marked disconnected (each gets the
grace window from issue 02). Reconnect via `reclaimSeats` with all stored rejoin tokens;
bind valid tokens and report failures for invalid ones. A Player may be bound to at most
one client at a time.

Shared-device grouping is invisible to other clients — the roster looks unchanged.

The demoable behavior: two Players join from one phone in the lobby, pick Teams via
Handoff, write Entries by passing the phone, and take describing Turns with the ready
splash tap — while a third Player on their own phone sees a normal roster.

## Acceptance criteria

### Multi-seat connection

- [x] `join` seats the first Player on a client; a second `join` on the same connection is rejected
- [x] `addPlayer { nickname }` seats another Player on the same connection during Configuration only; each seat receives a private welcome with its own rejoin token
- [x] After roster lock, `addPlayer` is rejected; the client may only `activatePlayer` among seats already on it
- [x] A Player may be bound to at most one client; reclaiming a seat on a new client drops the old binding

### Handoff & scoping

- [x] `activatePlayer { playerId }` switches the Active Player; rejected when `playerId` is not seated on this client or the Game is not at a Handoff-safe point (mid-Turn rejected)
- [x] Snapshots and live events are scoped to the Active Player (per ADR 0002)
- [x] Ready splash before a Turn requires an explicit tap to `activatePlayer` before Describer-scoped data is delivered
- [x] Submission and Configuration Handoffs use the same explicit-tap pattern where author-private data exists

### Host on shared device

- [x] When the Host seat is on a client, Host commands are accepted from that client regardless of Active Player and are executed as the Host Player
- [x] Non-Host commands from a shared device are rejected unless issued while the correct Player is Active (e.g. a non-Active seated Player cannot `startTurn`)

### Disconnect & reconnect

- [x] Dropping a shared device's WebSocket marks every Player seated on that client disconnected (each enters the grace window independently)
- [x] `reclaimSeats { rejoinTokens, activePlayerId? }` re-binds valid seats to the client; invalid tokens are reported without blocking valid ones from binding
- [x] Client persists a per-game map of `playerId → rejoinToken` plus last `activePlayerId`

### Client UX

- [x] Configuration lobby offers "add player on this device" after the first seat
- [x] Handoff screen (ready splash) shows who should take the phone and requires a tap to confirm
- [x] No roster indicator that multiple Players share a device (invisible to others)

### Tests

- [x] `addPlayer` seats multiple Players on one connection; post-lock `addPlayer` rejected
- [x] `activatePlayer` scoping: Describer secret visible only after activation on ready splash
- [x] Host command accepted from shared device while a non-Host Player is Active
- [x] Disconnect marks all seated Players disconnected; `reclaimSeats` partial success binds valid tokens and reports failures
- [x] `activatePlayer` rejected mid-Turn

## Blocked by

- 01 — Create & join a game (walking skeleton)
- 02 — Reconnection & host transfer (rejoin tokens, grace window, disconnect hold)

## Notes

- Refines issue 03's "only the Host can perform Host-only actions" for shared devices:
  Host authority follows the client when the Host seat is on it (ADR 0007).
- **Handoff UX sequencing:** land `addPlayer`, `activatePlayer`, and `reclaimSeats` wire
  protocol here, but **do not** build Handoff screens in this slice — reuse the ready splash
  introduced in issue 05 (Play) and issue 04 (Submission). Building Handoff UI here risks
  duplicate screens that 05/15 consolidate later.
- Play Handoff UI depends on the ready splash from issue 05; Submission Handoff depends
  on issue 04. Core multi-seat wire protocol and lobby flow can land before those slices.
