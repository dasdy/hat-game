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

- [x] Shared `validateMaxLenText` helper used by the three server validation sites
- [x] Cross-engine scoring rules documented as a single source of truth (shared constants or a
      referenced spec note)
- [x] `GameView` exported from one module; the duplicate removed
- [x] i18n key composition standardized
- [x] Local-engine intentional divergences carry ADR-referencing comments

## Blocked by

- None

## Notes

- All cosmetic/maintainability; no behavior change. Coordinate the scoring item with
  [59](59-decompose-local-engine.md).
- Resolution:
  - `validateMaxLenText(text, maxLen, code)` lives in `server/domain.go`; `validateNickname`,
    `validateTeamName`, and `SubmitEntry` now delegate to it. The three error codes are named
    `*Code` constants (`nicknameInvalidCode`, `teamNameInvalidCode`, `entryInvalidCode`) so the
    protocol-contract scanner still detects them once the literals moved into a call argument.
  - Scoring is single-sourced in `web/src/local/engine/scoring.ts` (`SCORING` consts, from
    issue 59); `server/play.go` `creditEntry` now carries a reciprocal cross-reference comment.
  - `GameView` is exported only from `web/src/game/gameView.ts`; the `connection.ts` re-export is
    gone and all consumers import from `./gameView`.
  - Rule-hint keys are composed via `ruleHintKey(ruleKey)` in `play/playUtils.ts` (one
    template-literal site) instead of inline `` `${ruleKey}Hint` `` at three call sites.
  - Local-engine ADR 0006 divergence comments were already added in issue 59
    (`flow.ts`, `playCommands.ts`, `types.ts`, `view.ts`); verified present.
