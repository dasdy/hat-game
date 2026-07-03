# 63 — Frontend simplification & robustness nits

## Context

The frontend review found no critical bugs (ADR 0002/0010/0011 correctly followed) but a set of
small simplifications and robustness improvements worth a cleanup slice.

## Problem

- **Prop-drilling in PlayView:** `web/src/game/PlayView.tsx` computes ~15 derived props and threads
  them through 3 layout layers (Describer/Guesser/Drawing). A context or memoization would cut churn.
- **Unmemoized derived state:** `web/src/game/LobbyView.tsx:40-62` recomputes `pickedPlayer`,
  `canStart`, etc. every render; `PlayView.tsx` repeats `players.find` for the same player.
- **Duplicated unit/score construction:** `web/src/game/play/IntermissionBoard.tsx` and
  `web/src/game/FinishedView.tsx` independently build the units array — extract a shared helper.
- **Duplicate team colors:** `web/src/game/LobbyRoster.tsx:8-15` hardcodes colors that already
  exist in `web/src/game/teamColors.ts`.
- **Optimistic activate has no timeout fallback:** `web/src/game/connectionCommands.ts` ~228-241
  reverts only on an error event; a network stall can orphan the optimistic `youId`.
- **Submission input lacks `maxLength`:** `web/src/game/SubmissionView.tsx` lets users type past
  the server entry limit, then submit fails silently — mirror the server cap client-side.
- **ErrorBoundary only hard-reloads:** `web/src/ErrorBoundary.tsx` recovers via
  `window.location.reload()`, dropping WS/game state on transient render errors.

## Acceptance criteria

- [x] PlayView prop churn reduced (context or memoized derived values)
- [x] Hot derived state in LobbyView/PlayView memoized
- [x] Shared unit/score-construction helper used by IntermissionBoard and FinishedView
- [x] LobbyRoster uses `teamColors.ts` instead of its local array
- [x] Optimistic `activatePlayer` has a timeout/fallback revert
- [x] SubmissionView enforces the entry-length cap client-side
- [x] ErrorBoundary offers a softer recovery path before a full reload (or documents why reload is
      the only safe option)

## Decisions

- **Memoization over context:** PlayView now memoizes a `playersById` lookup (replacing repeated
  `players.find` scans across role branches); LobbyView memoizes a `playersByTeam` grouping. Kept
  the explicit prop flow — a context was heavier and riskier for the same win.
- **Shared units:** extracted `scoreUnits(view)` (identity only — id, name, member chips); both
  boards apply their own colors/scores since the intermission colors by roster order and the
  finished board by rank.
- **Entry cap:** exposed the server `maxEntryLen` (100) to the client via the generated
  `lobbyBounds.ts` (new `MAX_ENTRY_LEN`) so the `maxLength` can't drift from the server cap.
- **ErrorBoundary:** added a "Try again" that clears the boundary state (re-renders the subtree,
  preserving the live WebSocket/game state on a transient render error) with reload as the fallback.

## Blocked by

- None

## Notes

- Builds on the LobbyView/PlayView decomposition work
  ([48](48-lobbyview-playview-decomposition.md)). Items are independent; land incrementally.
