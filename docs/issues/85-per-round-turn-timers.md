# 85 — Per-Round turn timers (Host-configurable)

## Context

Today a Game has a single **Turn** length — `TurnDuration` (Go, default 60s) / `turnDurationSec`
(wire), a Host lobby setting frozen at roster lock and used for every **Turn** in all three
**Rounds**. The same clock owns Online (server-owned, ADR 0002) and Local (client engine, ADR
0006) play.

One length doesn't fit every **Round**. Round 2 is **Charades or drawing** (ADR 0003/0005) and
needs more time — sketching a word takes longer than saying an alias. Round 3 is one-word Alias,
which plays best as a short **lightning** Turn. Let the Host tune the clock per **Round** instead
of accepting one compromise value.

## Problem

`TurnDuration` is scalar, so the Host can only pick a length that is too short for drawing or too
long for the final Round. There's no way to say "Round 2 gets 90s, Round 3 gets 30s."

## Decision

- **Three independent scalar durations** — one per **Round** (`round1` / `round2` / `round3`).
  Not a base value with overrides; three plain values, each the full clock for its Round.
- **Replace** the single `TurnDuration` / `turnDurationSec` outright. The game-setup screen shows
  **three inputs instead of one**, each the existing turn-length control labeled by Round.
- **No migration.** Don't preserve the old scalar or worry about back-compat for persisted Local
  games or old clients — the wire and Local state carry the three values directly.
- **Defaults:** all three default to the current 60s so behavior is unchanged until the Host tunes
  them; lobby copy advertises the drawing (Round 2) / lightning (Round 3) use case.
- **Bounds & step:** reuse the existing lobby floor/ceiling/step (`lobbyMinTurnDurationSec` 30,
  `lobbyMaxTurnDurationSec` 120, `turnDurationStepSec` 15) for each Round independently.

## What to build (both engines — ADR 0006 parity)

**Go (`server/`):**

- Replace `Game.TurnDuration` with a per-Round representation (e.g. `[3]time.Duration` or three
  fields). The **clock read** at Turn Start must select the current **Round**'s duration
  (`startTurnProgress` / wherever `TurnDuration` is consumed as the deadline offset — note the
  existing carry-remaining seam in `domain.go:265`).
- `GameParams` / config validation (`config.go`): validate each Round value against
  `validateLobbyTurnDuration` bounds and the 15s step.
- `settingsWire` + `UpdateSettings` (WS settings command): accept and broadcast the per-Round
  values; keep them **frozen at roster lock** like the other settings.
- **Round-boundary carry** (ADR 0016): the leftover-time carry on a `hatEmpty` mid-Turn Round bump
  keeps the **same** unit and resumes with `now + leftover` — confirm this still uses the leftover,
  not a fresh Round-2 clock, when the Round changes. A Round that ends by timeout takes the new
  Round's full duration for the next unit. Add a test pinning both paths across a Round with
  **different** per-Round lengths.

**TS (`web/src/local/engine/`):**

- Mirror the per-Round durations in the Local engine state and select by current Round when
  arming the client-owned clock.
- Update refill/round-advance flow (`flow.ts`, `playCommands.ts`) so the resumed/next Turn uses
  the correct Round's length.

**Wire contract (`web/src/game/protocol.ts`):**

- Replace `turnDurationSec` on `GameSettings` / `GameState` with the three per-Round durations.
  This file is the Online wire contract **and** the Local engine UI API — update both usages, plus
  every reader of the old field (tests, fixtures, e2e helpers).

**Lobby UI (`web/`):**

- Host-only controls for three Round durations (reuse the existing turn-length stepper thrice,
  labeled by Round with the Alias / Charades-or-drawing / one-word hints). i18n via
  `web/src/i18n/` for all new copy (ADR 0004); server sends error **codes**, client translates.
- Read-only display for non-Hosts and after roster lock.

## Acceptance criteria

- [ ] Game-setup screen shows **three** Turn-length inputs (one per **Round**) instead of one,
      each within the existing 30–120s bounds on the 15s step
- [ ] Each **Round**'s **Turn** clock uses that Round's configured length in **both** engines
- [ ] Settings frozen at roster lock; non-Hosts and post-lock views are read-only
- [ ] The single `turnDurationSec` field is fully replaced by the three per-Round values — no
      readers of the old scalar remain (server, wire, Local engine, tests, fixtures, e2e)
- [ ] Defaults reproduce today's behavior (all Rounds 60s) unless the Host changes them
- [ ] **Round-boundary carry** (ADR 0016): a `hatEmpty` mid-Turn bump still carries leftover time
      to the **same** unit (not a fresh next-Round clock); a timeout-ended Round hands the **next**
      unit that next Round's full length
- [ ] Server-authoritative online (ADR 0002); client-owned clock local (ADR 0006) — no divergence
- [ ] i18n for all new copy (ADR 0004); errors as codes translated client-side
- [ ] Tests in both engines cover per-Round selection and the Round-boundary carry with differing
      lengths

## Relationships

- Extends [08](done/08-host-configurable-settings.md) (Host-configurable settings) and the
  `TurnDuration` lobby control it introduced.
- Interacts with [ADR 0016](../adr/0016-carry-remaining-time-into-next-round.md) (leftover-time
  carry) — the carry must not be re-armed from the new Round's length. Verify against issue 76's
  recap parity.
- Round semantics from [ADR 0003](../adr/0003-honor-system-rules-charades-only-v1.md) (Alias /
  Charades-or-drawing / one-word Alias) motivate the per-Round tuning.
