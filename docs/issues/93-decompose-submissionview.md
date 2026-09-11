# 93 — Decompose SubmissionView (and finish the PlayView body)

## Context

Stage views were deliberately decomposed in earlier slices: LobbyView in
[26](done/26-split-lobbyview.md) / [48](done/48-lobbyview-playview-decomposition.md) (now 204 lines
delegating to `LobbyBench`, `LobbyRoster`, `LobbyHostSettings`, and siblings) and PlayView in
[48](done/48-lobbyview-playview-decomposition.md) (a `game/play/` subtree of 20 small
components).

## Problem

`web/src/game/SubmissionView.tsx` (380 lines) is the remaining monolith stage view: one default
component spanning L21-338 (~318 lines) that handles entry drafting, edit-own-entries
([70](done/70-edit-own-entries-during-submission.md)), per-player progress and waiting-on-all
([66](done/66-submission-waiting-on-all-players.md)), shared-device handoff targeting, and host
start gating in a single render body. Its test (`SubmissionView.test.tsx`, 453 lines) mirrors
that.

Secondary: `PlayView.tsx` was split at the top (`PlayView` / `PlayWithInlineInfo`) but the real
body, `PlayViewBody` (L91-290, ~200 lines), still concentrates the role, format, and phase branching
that issue 48 pushed the leaves of into `game/play/`.

`TurnRecapView.tsx` (342 lines) is borderline but already internally structured
(`RecapWordRow`, `EveryoneRecapPanel`). Include it only if touching it is cheap.

## Acceptance criteria

- [x] `SubmissionView.tsx` becomes a thin stage component delegating to focused children
      (suggested cut: entry draft form and list with edit flow, submission progress panel, handoff
      prompt, host start controls), mirroring the `LobbyView` / `game/play/` structure and naming.
      Done: flat `Submission*` siblings (`SubmissionEntries`, `SubmissionProgress`,
      `SubmissionHostControls`) plus the handoff early-return kept in the thin orchestrator
      (already delegating to the shared `HandoffSplash`).
- [x] All children consume `GameView` + `GameActions` only (both engines and the toybox reuse
      these views via `LocalGameRouter.tsx` and `dev/toybox/screens.tsx`, so no engine- or
      transport-specific props may appear). Children take `GameView` and/or narrow scalars plus `on*`
      callbacks wrapping `GameActions`, LobbyView-style. The `SubmissionViewProps` surface is
      unchanged so both consumers keep working untouched.
- [ ] `PlayViewBody`'s branching is reduced by extracting the remaining phase and role sections into
      `game/play/` components alongside their siblings. **Deferred**: separate, larger chunk in a
      different file (duplicated handoff logic plus 8 branch arms). Out of scope for this slice.
- [x] `SubmissionView.test.tsx` is split along the new component lines. Behavior unchanged (same
      testids and i18n keys). E2e `@smoke` and submission-touching specs pass unmodified. Split into
      `SubmissionEntries.test.tsx`, `SubmissionProgress.test.tsx`, `SubmissionHostControls.test.tsx`,
      and a thin `SubmissionView.test.tsx` (header, composition, handoff).
- [x] Secret Entry text handling is unchanged: entry text stays scoped to the owning
      seat and Describer exactly as today (ADR [0002](../adr/0002-event-log-state-sync.md)). Entry text
      still flows only through `view.myEntries`. No new props widen its scope.

## Blocked by

- None.

## Notes

- Keep i18n keys stable (`web/src/i18n/locales/*`). This is a structural split, not a UX change.
  Screenshots in the gallery (`web/src/screenshots/`) should not need refreshing.
