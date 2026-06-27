# 24 — Single source of truth for lobby bounds & roster rules

## What to build

The lobby configuration bounds and roster-readiness rule are duplicated across the
client and server, creating drift risk: if a bound changes on one side, the two
disagree until both are updated by hand.

- **Bound constants** are hard-coded in both the client lobby and the server config:
  min/max entries per player, turn-duration min/max/step, and min/max teams.
- **Roster-readiness** (`lobbyStartBlockReason` on the client) reimplements the server's
  `canLockRoster` check ("≥2 per team, no unassigned players, FFA ≥2 players") to give
  instant localized feedback. The server stays authoritative; the client copy exists only
  for UX, but it must not silently diverge.

Establish one authoritative source for the numeric bounds and make the client derive from
it (e.g. server emits the bounds in a snapshot/config payload, or a shared generated
constants module), so the two cannot drift. Keep the client roster-readiness check as a
UX affordance but ensure it is validated against the server rule (shared fixture or a test
that asserts agreement).

## Acceptance criteria

- [x] Lobby bound constants have a single authoritative definition; the client no longer hard-codes its own copies
- [x] Changing a bound in one place propagates to both client and server (verified by test or by construction)
- [x] Client roster-readiness reasons remain localized and instant, but a test asserts they agree with the server's accept/reject decision for representative rosters
- [x] Existing lobby behavior (stepper limits, start-block messaging) is unchanged for the user

## Blocked by

- None — can start immediately

## Notes

- This is the lowest-effort drift fix; prefer the simplest mechanism that removes the second source of truth.
- The `protocol.ts` wire-type mirror is a separate, larger drift surface and is out of scope here.
