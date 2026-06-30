# 65 — Style & consistency cleanup

## Context

Low-severity consistency items collected during the codebase review. Grouped so they can be done
opportunistically rather than scattered across other slices.

## Problem

- **Server validation duplication:** nickname, entry, and team-name validation all repeat the
  trim + rune-length pattern (`server/config.go`, `server/join.go`, `server/submission.go`).
  Extract a shared `validateMaxLenText(text, maxLen, code)` helper.
- **Cross-engine scoring not single-sourced:** Teams (+1) and FFA (+2 describer / +1 guesser) are
  encoded twice (`server/play.go` ~220-236 and the local scoring path). Document the numbers/rules
  as one source of truth so the two engines can't drift.
- **Double `GameView` export:** exported from both `web/src/game/connection.ts` and
  `web/src/game/gameView.ts`; consumers import the re-export indirection. Pick one.
- **i18n key composition inconsistency:** some sites build keys with template literals
  (`` `${ruleKey}Hint` ``), others concatenate — standardize one pattern.
- **Local intentional-divergence comments:** local engine functions that differ from the online
  engine (no recap, etc.) lack `// ADR 0006:` comments marking the divergence as intentional.

## Acceptance criteria

- [ ] Shared `validateMaxLenText` helper used by the three server validation sites
- [ ] Cross-engine scoring rules documented as a single source of truth (shared constants or a
      referenced spec note)
- [ ] `GameView` exported from one module; the duplicate removed
- [ ] i18n key composition standardized
- [ ] Local-engine intentional divergences carry ADR-referencing comments

## Blocked by

- None

## Notes

- All cosmetic/maintainability; no behavior change. Coordinate the scoring item with
  [59](59-decompose-local-engine.md).
