# 82 — Cap on concurrent games

## Context

`Registry.Create` (`server/registry.go:37`) appends a new Game to the in-memory map with no
ceiling on the total number of live Games. The transient, no-DB design (ADR 0001) means every
Game is resident heap; the reaper (`server/reaper.go`) reclaims them (15-min pre-play TTL, 5-min
no-progress TTL), and the per-IP create limiter (issue 47: 10/min, burst 3) throttles how fast one
IP can create — but neither bounds the *steady-state* count of Games alive at once.

## Problem

An attacker rotating IPs (trivial behind any botnet, or simply many clients) can create Games
faster than the reaper reclaims them, since each survives up to 15 min before play. Enough
concurrent Games exhausts host memory on the in-memory server — the same class of DoS that issues
43, 47, and 56 chip at from other angles. The per-IP create limiter does not help here because the
limit is *per IP*, and the reaper is a lifetime backstop, not an admission control.

## Proposed approach

An absolute admission cap in `Registry.Create`: when the live-Game count is at the ceiling, reject
with a stable error code (ADR 0004) rather than appending.

- **Configurable ceiling** via env (e.g. `HAT_MAX_GAMES`) with a sensible default sized to
  realistic host memory; document alongside the other hardening vars in `README.md` and
  `.env.example`.
- **Stable error code** (e.g. `REGISTRY_FULL` / `CAPACITY`) returned by `handleCreateGame`
  (`server/server.go:142`) as HTTP 429 or 503, translated client-side. Add the string to the i18n
  catalog (`web/src/i18n/`).
- Consider an **opportunistic reap-then-retry** at the cap (sweep expired Games before rejecting)
  so a full registry recovers without waiting for the next scheduled sweep — optional, decide.
- Count the same set the reaper manages (all live Games regardless of Stage), guarded by the
  registry lock so the check-and-insert is atomic.

## Implementation notes

- Ceiling is `Registry.maxGames`, defaulting to `defaultMaxGames = 1000` (`server/registry.go`).
  `main` overrides it from `HAT_MAX_GAMES` (`0` disables the cap — an unlimited escape hatch for
  dev modeling); an unparseable value is ignored with a warning so a typo fails safe on the
  default. `NewRegistry` keeps the 1000 default, high enough that dev and any real party never
  reach it.
- `Registry.Create` checks `len(r.games) >= r.maxGames` immediately after taking the write lock and
  returns `commandError{Code: "REGISTRY_FULL"}` (never a panic — honoring issue 51); the check and
  insert share the one lock hold, so admission is atomic.
- `handleCreateGame` maps `REGISTRY_FULL` to **HTTP 503** (capacity — distinct from the per-IP
  `RATE_LIMITED` 429). Client: `REGISTRY_FULL` added to `web/src/api.ts`, `translateApiError.ts`,
  and the EN/UK `errors.json` catalogs.
- **Opportunistic reap-then-retry: out of scope (decided).** At the cap almost every Game is still
  within its 15-min pre-play TTL, so an inline sweep would free little; the 30s scheduled reaper
  plus the returned `REGISTRY_FULL` error already recover capacity, and an inline sweep would
  duplicate the reaper's TTL logic under the registry lock. The 30s worst-case recovery window is
  acceptable for an admission cap.

## Acceptance criteria

- [x] `Registry.Create` rejects with a stable error code when live Games are at the configured cap;
      check-and-insert is atomic under the registry lock
- [x] Ceiling is configurable via env with a documented default; dev/local retains an ergonomic
      (high or effectively-unbounded) default
- [x] `handleCreateGame` maps the rejection to an HTTP status + error code; the client translates it
      (i18n catalog updated)
- [x] Decision recorded on opportunistic reap-then-retry (implement or document as out of scope)
- [x] Tests cover the at-cap rejection path and that reaping frees capacity for a later create
- [x] `README.md` / `.env.example` document the new variable

## Blocked by

- None

## Notes

- Foreshadowed in [47](done/47-security-hardening-public-deployment.md) ("registry size limits for
  memory safety") and complements [43](done/43-finished-game-reaping.md) (lifetime reaping) — this
  is the admission-control counterpart to the reaper's cleanup.
- Sibling to [81](81-ws-per-connection-command-rate-limit.md); together they close the two residual
  exhaustion gaps noted in the deployment review.
- `Registry.Create` previously panicked on failure ([51](done/51-backend-layering-and-robustness.md)
  addressed that); ensure the new rejection is a returned error, not a panic.
