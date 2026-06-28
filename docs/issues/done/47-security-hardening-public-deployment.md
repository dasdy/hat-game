# 47 — Security hardening for public deployment

## Context

Hat is designed as a transient in-memory game (ADR 0001) but may be exposed on the public
internet. Today `CheckOrigin` is permissive, there is no rate limiting on HTTP or WebSocket
endpoints, and join codes are short enough to brute-force with unthrottled attempts. Game
creation is similarly unrestricted.

## Problem

A public instance is vulnerable to cross-site WebSocket abuse, join-code scanning, resource
exhaustion via rapid game creation, and connection floods. These are acceptable for local dev
but thin for production hosting without a reverse proxy doing the work manually.

## Proposed approach

1. **Origin policy** — configurable allowed origins for WebSocket (and REST if applicable);
   strict default for production, permissive for dev.
2. **Rate limits** — per-IP limits on join attempts, game create, and WS connect (token
   bucket or sliding window); return standard error codes clients can translate.
3. **Join-code hardening** — backoff or lockout after repeated failed joins; optional longer
   codes or increased alphabet (product decision — document trade-off).
4. Document deployment expectations when not using a reverse proxy (Cloudflare, nginx rate
   limits, etc.).

Keep honor-system gameplay rules unchanged; this is transport/edge hardening only.

## Acceptance criteria

- [x] WebSocket `CheckOrigin` rejects disallowed origins in production configuration
- [x] Rate limiting on game create and join endpoints; excess requests receive a documented error code
- [x] Repeated failed join attempts for the same code/IP are throttled
- [x] Dev/local mode retains ergonomic defaults (document env flags)
- [x] Tests cover origin rejection and rate-limit paths (unit or integration)
- [x] README or deploy doc lists recommended production settings

## Blocked by

- None — can start immediately

## Notes

- Complements [43](43-finished-game-reaping.md) and registry size limits for memory safety.
- `Registry.Create()` panicking on failure is addressed in [51](51-backend-layering-and-robustness.md).
