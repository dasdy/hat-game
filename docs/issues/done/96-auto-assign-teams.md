# 96 — Auto-assign Players to Teams: Bench reset + fair shuffle

## Context

In Teams format (ADR [0008](../adr/0008-free-for-all-play-format.md)) every Player reaches a
Team one at a time: a Player self-picks (`pickTeam`), or the Host drags/taps a chip
(`assignTeam`). Both funnel into `Registry.PickTeam` (`server/config.go:154`) online and
`assignTeamInternal` (`web/src/local/engine/lobbyCommands.ts`) locally, each emitting a single
`playerTeamChanged`. Players without a Team sit on the **Bench** (`web/src/game/LobbyBench.tsx`),
whose hint teaches only the manual gesture: "— drag a name onto a team (or tap a name, then tap a
team)".

## Problem

Seating a full party is pure manual labour. At the roster ceiling (6 Teams) a Host performs one
drag per Player, on a phone, while everyone waits — and the common case isn't a considered
placement at all, it's "just split us up fairly". There is no way to clear a roster and start
over either: the only bulk clear that exists is a side effect of switching to Free-for-all
(`SetPlayFormat`, `server/config.go:280`), which also changes the format.

## Proposal

Two Host-only, Configuration-only, Teams-only commands, server-authoritative online (ADR
[0002](../adr/0002-event-log-state-sync.md)) and mirrored in the Local engine (ADR
[0006](../adr/0006-local-game-client-engine.md)):

- **`resetAssignments`** — every Player's Team assignment cleared; everyone returns to the Bench.
- **`shuffleAssignments`** — re-rolls **all** Players (not just the Bench) onto Teams: shuffle the
  Team list, shuffle the Player list, deal round-robin `players[i] → teams[i % len(teams)]`.

Team sizes land at `floor(|P|/|T|)` or `ceil(|P|/|T|)` — spread ≤ 1. Shuffling the *Team* list as
well as the Player list is load-bearing: it makes the `|P| mod |T|` oversized Teams uniformly
random instead of always the ones earliest in roster order.

Randomness reuses the existing seam from ADR
[0015](../adr/0015-seedable-rotation-order-shuffle.md) — `Registry.orderShuffle`
(`server/registry.go:39`) and the `ShuffleFn` already threaded into `dispatch`
(`web/src/local/engine/dispatch.ts:55`). Both default to identity, so the engine core stays
deterministic and tests pin a known permutation. **Do not add a second randomness seam.**

Neither command validates startability. A deal that leaves a Team under `minPlayersPerTeam`
(`server/config.go:14`) — 3 Players across 2 Teams, say — is allowed; `canLockRoster`
(`server/config.go:126`) and `lobbyStartBlockReason` already own that rule and already surface it
on the blocked Start button. Duplicating it here would fork one rule across two engines for no
gain.

## Acceptance criteria

- [x] Go: `Registry.ResetAssignments` / `Registry.ShuffleAssignments` in `server/config.go`,
      guarded by `guardConfiguration` + `guardTeamsFormat`, returning the changed Player IDs;
      handlers in `server/ws_handlers_lobby.go` behind `requireHost`, registered in
      `server/ws_handlers.go`; command structs in `server/protocol.go`.
- [x] TS engine: `handleResetAssignments` / `handleShuffleAssignments` in
      `web/src/local/engine/lobbyCommands.ts`, wired through `dispatch.ts` (taking the existing
      `ShuffleFn`), with the same stage/format guards.
- [x] Wire: each command fans out one `playerTeamChanged` **per Player whose Team actually
      changed** — the `setPlayFormatResult.ClearedPlayerIDs` pattern
      (`server/ws_handlers_lobby.go:175`). No new event type, no `foldGameEvent` branch, no new
      error codes (`WRONG_STAGE`, `NOT_TEAMS_FORMAT`, host check all exist), no snapshot change.
      Reset on an all-unassigned roster emits nothing.
- [x] Local engine emits the whole batch under a **single** bumped `seq`, matching
      `handleSetPlayFormat`, so it folds and persists atomically.
- [x] Client: `protocol.ts` Command union, `connectionCommands.ts`, `gameActions.ts`.
- [x] UI: both buttons in the Bench header's right-hand slot (`LobbyBench.tsx:56`), rendered only
      when `!isFFA && hostControls`. The Bench box always renders (it falls back to
      `flow.lobby.allSeated`), so both stay reachable after a Shuffle empties it.
- [x] "Everyone to the Bench" (reset) asks for confirmation when ≥1 Player is assigned, reusing
      the inline `pendingFormat` confirm pattern in `LobbyView.tsx`. "Shuffle players" does
      **not** confirm — it is meant to be re-pressed until the Teams look fun.
- [x] Either command lands → `selection.clearPicked()`, as the Free-for-all switch already does
      (`LobbyView.tsx:127`); a shuffle must not leave a held tap-to-move selection pointing at a
      Player who has since moved.
- [x] i18n: `en` + `uk` keys for both button labels and the reset confirm.
- [x] Shared golden vector: one JSON table of `(playerCount, teamCount) → expected Team
      membership under identity shuffle`, read by **both** a Go test and a Vitest test, covering
      4/2, 5/2, 3/4, 7/3, and 0 Players. This is the cross-engine proof that Go and TS deal
      identically (round-robin, not contiguous chunks) — the parity harness in `testdata/parity/`
      is Play-stage only and cannot host it.
- [x] Go handler tests for host-gating and both guards, following `ws_host_authz_test.go` /
      `ws_settings_test.go`.
- [x] One `@full` e2e in `web/e2e/full/teams.spec.ts` on the **local** path: bench → Shuffle →
      assert exact chip placement. Deterministic because `LocalEngineTransport.ts:30` injects
      `identityShuffle` under `navigator.webdriver`.
- [x] CONTEXT.md gains **Bench** as the named pool of Players with no Team.

## Blocked by

- None.

## Notes

Decisions taken, with the rejected alternative recorded because it is the more obvious reading:

- **Shuffle re-rolls everyone**, rather than only filling the Bench. Fill-the-gaps needs a
  different, size-aware algorithm (deal onto the smallest Team each step) and still cannot repair
  a pre-existing 5-vs-1 imbalance. Cost: "keep my hand-placed pairs, randomize the rest" is
  unsupported.
- **Only Reset confirms.** Shuffle destroys hand-built rosters just as thoroughly, but it
  immediately replaces what it destroyed with something usable, while Reset leaves a blank board —
  the destruction is the whole outcome there.
- **No ADR.** Server authority is ADR 0002, the identity-defaulted shuffle seam is ADR 0015,
  Teams-only is ADR 0008; a new ADR would only restate them.
- Online: Shuffle yanks Players who deliberately self-picked, with no notice beyond their chip
  moving. Accepted — the whole roster visibly rearranges at once, so it reads as intentional.
- Online e2e is deliberately skipped: the server has no webdriver escape hatch, so it would face
  real `rand.Shuffle` and could assert only the size invariant, for much more orchestration. The
  online command path is covered by the Go handler tests above.
