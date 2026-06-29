# 48 — `LobbyView` & `PlayView` decomposition (follow-up)

## Context

Issue [26](done/26-split-lobbyview.md) split stage routing, extracted lobby sub-components,
and introduced `useLobbySelection`. `LobbyView` has since grown back to ~1,000+ LOC.
`PlayView` (~700+ LOC) combines Teams and FFA layouts, Drawing controls, intermission,
**Finished**, and duplicated score/role panels. Issues [37](done/37-penalty-fail-entry.md) and
[38](done/38-turn-recap-scoreboard-ux.md) landed **Penalty**, **Turn recap**, and bar-chart
scoreboards here.

## Problem

Mega-components slow review, encourage copy-paste UI (duplicate score strips and role panels
between Teams/FFA/Drawing), and block focused tests. Penalty button and turn recap are
missing in production **Play** partly because there is no clean insertion point — toybox
prototypes show the target UX ([30](30-remove-unwired-prototypes.md)).

## Proposed approach

**LobbyView follow-up**

- Verify stage routing still lives above lobby (issue 26); extract any regrown routing.
- Split remaining sections: host settings panel, roster list, start/footer actions.
- Keep `useLobbySelection` as the logic owner.

**PlayView decomposition**

- Extract `TeamsPlayLayout`, `FFAPlayLayout`, `DrawingDescriberControls`, `IntermissionBoard`,
  `FinishedBoard` (or align naming with issue 38 bar-chart components).
- Unify duplicated score/role chrome into shared subcomponents.
- Reserve extension points for Penalty (37) and `TurnRecapView` (38) without further LOC
  growth in a single file.

Behavior-preserving refactors only in this slice; feature work stays in 37/38.

## Acceptance criteria

- [x] `LobbyView.tsx` under ~400 LOC; extracted files own distinct UI sections
- [x] `PlayView.tsx` under ~350 LOC; round-mode layouts live in dedicated modules
- [x] Duplicated score/role UI consolidated into shared components used by Teams and FFA paths
- [x] Existing `LobbyView.test.tsx` and `PlayView.test.tsx` pass; add tests for extracted pieces where logic warrants
- [x] Clear import sites for issue 37 Penalty button and issue 38 recap view (stubs ok)
- [x] No user-visible behavior change in manual smoke test

## Blocked by

- 26 — Split `LobbyView` (complete; this is follow-up)

## Notes

- Coordinate with [39](done/39-play-state-refactor.md) for `turn.phase` routing.
- Toybox reference screens: capture patterns before issue 30 deletes `toybox/screens.tsx`.
- **FinishedBoard:** satisfied by existing `FinishedView.tsx` (router-owned); not duplicated into PlayView.
