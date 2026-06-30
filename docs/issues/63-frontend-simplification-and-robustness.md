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

- [ ] PlayView prop churn reduced (context or memoized derived values)
- [ ] Hot derived state in LobbyView/PlayView memoized
- [ ] Shared unit/score-construction helper used by IntermissionBoard and FinishedView
- [ ] LobbyRoster uses `teamColors.ts` instead of its local array
- [ ] Optimistic `activatePlayer` has a timeout/fallback revert
- [ ] SubmissionView enforces the entry-length cap client-side
- [ ] ErrorBoundary offers a softer recovery path before a full reload (or documents why reload is
      the only safe option)

## Blocked by

- None

## Notes

- Builds on the LobbyView/PlayView decomposition work
  ([48](done/48-lobbyview-playview-decomposition.md)). Items are independent; land incrementally.
