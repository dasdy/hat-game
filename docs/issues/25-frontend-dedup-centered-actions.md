# 25 — Frontend cleanup: dedup `Centered` wrapper & action mirror

## What to build

Two small, mechanical duplications in the frontend that add line-count and maintenance
drag. Resolving them first makes the larger `LobbyView` split (issue 26) cleaner.

1. **`Centered` wrapper** is defined verbatim three times (in `LobbyView`, `PlayView`,
   and `FinishedView`). Extract a single shared layout component and import it.
2. **Command action mirror** — `GameConnection`'s command-sender methods are mirrored
   1:1 by the `GameActions` object built in `useGame`, roughly 50 lines of mechanical
   duplication. Have `useGame` expose the connection's bound methods (or generate the
   actions from the connection) so the action surface is defined once.

## Acceptance criteria

- [ ] A single shared centered-layout component replaces the three duplicate `Centered` definitions; all three call sites use it with no visual change
- [ ] The `GameActions` surface is derived from `GameConnection` rather than re-listed by hand; adding a new command requires touching one place, not two
- [ ] `npm test` passes; no behavior change for any view

## Blocked by

- None — can start immediately

## Notes

- Behavior-preserving refactor; green test suite before/after is the acceptance bar.
