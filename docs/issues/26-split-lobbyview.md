# 26 — Split `LobbyView` into router, sub-components, selection hook

## What to build

`LobbyView` is the largest frontend file (~940 LOC) and does four jobs at once. Break it
into focused pieces so each part is testable and the connection isn't owned by the
"lobby" screen:

1. **Stage routing** — `LobbyView` currently owns `useGame` and early-returns the
   Submission / Play / Finished / error / ended views. Move this routing up a level (into
   `GameApp` or a dedicated `GameRouter`) so the connection lives above the lobby.
2. **Inlined sub-components** — extract `PlayFormatControl`, `TeamColumn`, `PlayerChip`,
   and `DeviceSeatsPanel` into their own files.
3. **Embedded business logic** — the host-vs-self assignment and auto-select-single-player
   rules (`assignToTeam` / `pickPlayer` / `canPickPlayer` / `autoSelectPlayer`) are
   interleaved with JSX and untestable in place. Pull the pick/assign state into a
   `useLobbySelection` hook.
4. **Prop-drilling** — `TeamColumn` currently takes ~18 props threaded two levels down to
   `PlayerChip`. The selection hook (or a small lobby context) should collapse most of
   this.

This is a behavior-preserving refactor: the lobby must look and act identically.

## Acceptance criteria

- [ ] Stage-routing early-returns moved out of `LobbyView` into the level that owns the connection; `LobbyView` renders only the lobby
- [ ] `PlayFormatControl`, `TeamColumn`, `PlayerChip`, `DeviceSeatsPanel` extracted into their own files
- [ ] Pick/assign selection logic lives in a `useLobbySelection` hook with its own unit test
- [ ] `TeamColumn`'s prop surface is materially reduced (no 18-prop signature threaded to `PlayerChip`)
- [ ] Existing `LobbyView.test.tsx` still passes (adjusted for new structure); behavior unchanged for the user
- [ ] No regression in the Submission/Play/Finished transitions

## Blocked by

- 25 — Frontend cleanup: dedup `Centered` wrapper & action mirror

## Notes

- Keep `toybox/ui.tsx` primitives (`Sticker`, `ChunkyButton`, `Pill`, `Stepper`) as the design system — they are real and imported here.
- Characterize behavior with tests first where the extracted logic lacks coverage.
