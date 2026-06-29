# 50 — Relocate design-system primitives out of `toybox/`

## Context

Issue [30](30-remove-unwired-prototypes.md) removes unwired `toybox/screens.tsx` and
`/drawing-demo` prototypes. It explicitly **keeps** `toybox/ui.tsx` — `Sticker`,
`ChunkyButton`, `Pill`, `Stepper` — because production views import them today. Several
issues ([26](26-split-lobbyview.md), [37](37-penalty-fail-entry.md),
[38](38-turn-recap-scoreboard-ux.md)) reference `toybox/ui` as the design system.

## Problem

Production code importing from a `toybox/` path implies experimental/non-shipping code.
Review flagged this as technical debt: the real design system lives under a misleading
directory name, and issue 30 alone does not fix the import path.

## Proposed approach

After or alongside issue 30:

1. Move `toybox/ui.tsx` (and any co-located styles) to a neutral path, e.g.
   `web/src/ui/primitives.tsx` or `web/src/components/ui/`.
2. Update all production imports (`LobbyView`, `PlayView`, `SubmissionView`, etc.).
3. Leave `toybox/` empty or removed once screens and demo are gone.
4. Optionally add a short comment in the new module that these are the shipped Hat primitives.

No visual redesign — path and naming cleanup only.

## Acceptance criteria

- [x] No production import from `web/src/toybox/` (except dev-only routes if any remain)
- [x] `Sticker`, `ChunkyButton`, `Pill`, `Stepper` available from the new module path (`web/src/ui/primitives.tsx`)
- [x] `tsc -b`, `vite build`, and `npm test` pass
- [x] Issue 30 acceptance criteria still satisfiable (prototypes removed, primitives preserved)
- [x] Vitest coverage `include`/`exclude` updated if paths change ([45](45-ci-and-test-infrastructure.md))

## Blocked by

- 30 — Remove unwired prototypes (can land in same PR if coordinated)

## Notes

- Complementary to issue 30; either issue can own the move if merged together.
- Bar-chart / recap **reference** screens in `toybox/screens.tsx` should be mined for issue 38 before deletion.
- **Done (2026-06-29):** Landed with issue 30 in one PR.
