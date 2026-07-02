# 71 — Randomize rotation order at the start of Play

## Context

The server freezes the round-robin order in `TeamOrder` and rotates Describers within a Team
(CONTEXT.md "Rotation unit", "Describer"). Today that order is deterministic by construction:
Team 1 / Player 1 always goes first. We only need a **stable** order for the whole Game, not a
fixed one — so it can be shuffled once at the start of Play.

## Problem

Always starting with Team 1 → Player 1 is an unearned advantage/disadvantage and feels
arbitrary to repeat groups. There's no reason the first slot should always be the same seat.

## Acceptance criteria

- [ ] At the start of Play (roster lock / Hat seal), the rotation-unit order is shuffled once:
      - **Teams**: randomize Team order **and** the Describer order within each Team
      - **Free-for-all**: randomize Player order
- [ ] The shuffled order is frozen for the whole Game and carries forward across Rounds
      (pointers carry forward — CLAUDE.md "Round boundary")
- [ ] Deterministic for tests: seedable RNG (or inject the shuffle) so `go test` / Vitest can
      assert a known order rather than relying on chance
- [ ] Implemented in **both** engines (Go online + TS local) with parity in *how* order is
      frozen (values differ by seed, mechanism matches)
- [ ] Scores/`TeamTurns` keying by unit ID stays correct under the shuffled order
- [ ] Tests: order is a permutation of all units/members; stable across all three Rounds
- [ ] Docs: note in CONTEXT.md "Rotation unit" (and CLAUDE.md where rotation order is described)
      that the order is stable-but-shuffled at Play start — no longer deterministic
      Team 1 / Player 1 first; consider a short ADR recording the seedable, server-authoritative
      shuffle decision

## Notes

- Purely the initial ordering — no change to round-robin mechanics after start.
- Keep the shuffle server-authoritative for Online games (clients don't pick the order).
