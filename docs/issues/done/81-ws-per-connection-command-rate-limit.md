# 81 — WebSocket per-connection command rate limit

## Context

Inbound WS frames are read in `readPump` (`server/hub.go:415-421`) and dispatched to
`handleCommand` (`server/ws_handlers.go:45`) in a tight loop with no per-message throttle. The
existing transport hardening (issue 47) rate-limits WebSocket *connect* (`AllowWSConnect`,
20/min/IP in `server/ratelimit.go`) and caps single-frame size (`SetReadLimit(maxMessageSize)`,
issue 56), but neither bounds how fast an *already-open* socket can send commands. The only
per-message flood guard is the per-Game stroke **point** token bucket (`server/strokes.go:17-21`,
issue 12), which covers drawing points and nothing else.

## Problem

Once past the handshake, a malicious or buggy client can stream commands as fast as it can write
bytes. Each one takes the per-Game lock, decodes JSON, and runs guard checks before (usually)
being rejected. The result is single-Game CPU/lock contention that degrades play for that Game's
Players, plus warn-log spam (`server/ws_handlers.go` logs rejected commands). It is not a
host-level threat — container hardening and the reaper bound the blast radius — but it is a cheap
nuisance the connect limiter does not cover.

## Proposed approach

A per-connection token bucket applied in `readPump` immediately before `handleCommand`.

**Sizing nuance — strokes share this path.** Stroke commands flow through `handleCommand` too.
The existing 120/s limit is on stroke *points*, but one stroke *message* batches many points, so
stroke-message cadence during drawing is realistically ~30–60/s (roughly one per animation frame).
A naive tight limit would break the drawing Round. Two viable designs:

1. **Exempt strokes, cap the rest** (preferred): non-stroke commands are genuinely low-rate (a few
   per second — Got it, Penalty, Handoff, settings), so a tight bucket (e.g. 20/s, burst 40) on
   non-stroke commands gives real protection with zero risk to drawing, which keeps its own
   point-bucket.
2. **One high ceiling for all commands** set well above stroke-message cadence (e.g. 100/s, burst
   200). Simpler but looser, and couples the limit to future stroke batching behavior.

On breach, **drop or close — do not error-reply** (a reply invites amplification). Prefer a strike
counter that closes the socket after N breaches over per-message rejects, and rate-limit the
associated warn log so log spam is not itself the cost.

## Acceptance criteria

- [x] A per-connection command rate limit is enforced in `readPump` before `handleCommand`
- [x] Normal play (including a full drawing Round at realistic stroke cadence) is never throttled
- [x] Limits are named constants with documented reasoning; stroke handling (exempt vs. high
      ceiling) is decided and commented
- [x] Breach behavior drops/closes rather than error-replying; breach logging is rate-limited
- [x] A server test drives an over-rate command stream and asserts throttling without a panic and
      without leaking the seat (seat released as on any disconnect)

## Implementation notes

- **Design 1 chosen (exempt strokes).** `readPump` peeks the command type; the six `stroke*`
  commands (`isStrokeCommand`, colocated with `commandHandlers` in `server/ws_handlers.go`) bypass
  the bucket and keep their own per-Game point bucket, so a drawing Round is never throttled. All
  other commands draw from a per-connection token bucket (`commandRatePerSec = 20`,
  `commandBurst = 40`) held on `wsConn` and touched only by that connection's `readPump` goroutine
  (no lock).
- **Breach = drop, then close on strikes.** A dropped command never gets an error reply (avoids
  amplification); each drop counts a strike, and after `commandStrikeLimit = 10` the read loop
  returns, running the normal seat-release/unregister teardown. Breach warn logs are rate-limited
  to one per `commandWarnInterval` (1s) per connection.
- **`enqueue` made panic-safe (latent bug surfaced by the flood test).** A flood overflows the
  16-slot send buffer, which closes the channel; a later `enqueue` (a concurrent broadcast, or the
  disconnect broadcast in the socket's own teardown) then sent on a closed channel and panicked —
  and the repanic inside the teardown defer crashed the process. `wsConn` now guards send/close
  with `sendMu` + a `closed` flag (replacing `closeOnce`), so `enqueue` no-ops once closed. This is
  what makes "throttling without a panic" hold.

## Blocked by

- None

## Notes

- Sibling to [47](done/47-security-hardening-public-deployment.md) (transport/edge hardening) and
  the same hardening pass as [56](done/56-ws-read-size-limit.md) and
  [57](done/57-readpump-panic-recovery.md).
- Complements [82](82-concurrent-game-cap.md) (registry-level exhaustion guard); this issue is the
  per-connection counterpart.
- Online-only concern — the local engine has no WS transport.
