# Rotation order is shuffled once at Play start, server-authoritative and seedable

The Turn-rotation order is **shuffled once when Play begins** and then frozen for the whole Game,
rather than always opening with **Team 1 / Player 1**. Before this, the round-robin order was
deterministic by construction: `TeamOrder` took Teams (or Players in **Free-for-all**) in roster
order, and within a **Team** the **Describer** role rotated through members in roster order — so
the first-created seat always described first. The order only needs to be *stable* for a Game, not
*fixed*, so we randomize it at the **Submission → Play** transition (issue 71).

Two axes are shuffled:

- **Teams**: the **Rotation unit** order (`TeamOrder`) **and** each Team's Describer order (a new
  frozen per-Team member order).
- **Free-for-all**: the Player order (`TeamOrder`). The unit *is* the Describer, so one shuffle
  covers both axes.

The shuffle is **server-authoritative** for Online games (ADR 0002): clients never choose the
order; they only ever see the current unit/Describer on the wire (`TurnWire`), never the full
ordering, so no protocol change was needed. `Scores`, `TeamTurns`, and `RoundScores` are keyed by
**unit ID** (never by position), so shuffling changes only the Turn *sequence*, not any scoring —
the order carries forward across Rounds exactly as before (pointers carry forward, CLAUDE.md
"Round boundary").

## Deterministic core, randomness at the edge

The shuffle is **injectable and defaults to a no-op (identity)** in each engine core, so the engine
is deterministic (Team 1 / Player 1 first) unless a shuffle is supplied. The single production
entry point injects the real shuffle; tests inject a known permutation and assert it. This keeps
every existing order-dependent test stable with **no churn**, avoids flaky tests, and gives the two
engines matching mechanism (values differ by seed):

- **Go**: `Registry.orderShuffle func(n int, swap func(i, j int))` defaults to identity in
  `NewRegistry`; `main` wires `rand.Shuffle`. Tests use `withOrderShuffle(reverseShuffle)`.
- **TS**: `dispatch`/`handleStartPlay` take a `ShuffleFn` defaulting to identity;
  `LocalEngineTransport` injects the real `shuffle`. Tests pass a reverse shuffle.

## Consequences

- Go: new `Registry.orderShuffle` seam (`server/registry.go`, wired in `server/main.go`); `StartPlay`
  shuffles `TeamOrder` and builds the frozen `Game.MemberOrder` (`server/play.go`, `server/domain.go`);
  `readyNextDescriber` reads `MemberOrder`. Tests in `server/play_rotation_test.go`.
- TS: new `LocalEngineState.memberOrder` (`web/src/local/engine/types.ts`), reset in
  `emptyPlayFields` and persisted via `PersistedLocalGameV2` (`web/src/local/localGameStorage.ts`,
  `engine/persistence.ts`) so a mid-Play reload keeps the frozen order; `handleStartPlay` shuffles
  `teamOrder` and builds `memberOrder`; `readyNextDescriber` reads it. Tests in
  `web/src/local/localEngine.test.ts`.
- No wire/protocol change (`web/src/game/protocol.ts` unchanged). The only visible side effect is
  that the scoreboard's winner *listing* order now follows the shuffled `TeamOrder` (still
  deterministic per Game).
- CONTEXT.md ("Rotation unit", "Describer", "Turn") and CLAUDE.md note the order is
  stable-but-shuffled at Play start — no longer deterministic Team 1 / Player 1 first.

We rejected keeping the fixed Team-1-first order (an unearned, arbitrary advantage for repeat
groups) and letting clients choose the order (breaks server authority for Online games, ADR 0002).
We also rejected reshuffling per Round: the order must be stable so pointers can carry forward
across Rounds; only the initial ordering is randomized.
