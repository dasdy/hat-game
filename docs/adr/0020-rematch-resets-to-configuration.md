# Rematch resets the same Game to Configuration

## Context

The Finished screen ended the night on a lone "Leave". Playing again meant creating a new Game,
sharing a new join code over the call, everyone rejoining, and rebuilding the Teams. The group
almost always wants the same players and Teams again, with new Entries.

## Decision

The Host can send a Finished Game back to Configuration with a `rematch` command, in both
engines.

- **What survives:** the Game ID and join code, every Player seat (rejoin tokens included), the
  Teams with every assignment, the Host, and every lobby setting (Play format, Round 2 mode,
  Penalty mode, per-Round Turn lengths, Entries per Player).
- **What is cleared:** Submissions, the Hat and the sealed pool, Scores and per-Round subtotals,
  the rotation order, every Turn and recap field, and the fun-stats telemetry.
- **Lifecycle:** the Game is a new Game in all but identity, so `CreatedAt` restarts and the
  pre-Play reaper gives it the usual hour. `FinishedAt` clears, so the Finished reaper no longer
  applies. `EventSeq` and `CanvasGen` keep counting up, so no stale frame can pass for a new one.
- **Rules:** Host only, Finished only (`NOT_HOST`, `WRONG_STAGE`). No new error codes.
- **Implementation:** Go rebuilds the `Game` from the fields that survive
  (`Game.ResetForRematch`) rather than zeroing the rest, so a Play field added later is cleared
  by default. TS mirrors it in `rematchState`.

**Online fan-out is a snapshot, not an event.** A rematch changes nearly every field a client
folds. A dedicated event would need a client fold that re-derives the server's reset defaults,
which is a second copy of the reset that could drift. Instead, the hub pushes a fresh scoped
snapshot to every connection under one hub-lock hold (`resnapshotGame`). Clients already adopt
a snapshot wholesale as their new baseline, and the client's seq check drops any older delta
still queued behind it. The local engine rebuilds its view from state, so it emits nothing.

## Consequences

- A Stage can now move backwards, but only Finished → Configuration.
- The protocol gains one command (`rematch`) and no events.
- A Player who left before the rematch still holds a seat, as after any disconnect. The Host
  can remove it in the lobby as usual.
