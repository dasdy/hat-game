# 30 — Remove unwired `toybox/` & `/drawing-demo` prototypes

> **Scope note:** Dev-only routing at `/toybox` and `/drawing-demo` (Vite `import.meta.env.DEV`
> gate, excluded from production bundles) supersedes the "remove prototypes" goal below for
> route access. Remaining open work is relocating or trimming dead source if desired.

## What to build

Roughly 1,900 LOC of non-production code lives in the production source tree:

- **`toybox/screens.tsx`** (~1,113 LOC, the single largest source file) — 11 static
  design-export screens with mock data, no server wiring — plus **`toybox/ToyboxApp.tsx`**
  that renders them. Neither is reachable from `App.tsx` (dead/reference-only). Several
  screens depict mechanics the live flow does not implement.
- **`demos/` drawing prototype** — reachable only at `/drawing-demo`, used for Round 2 UX
  iteration (issue 11).

Remove this non-production code from `web/src` so the source tree reflects the shipping
app. **Keep `toybox/ui.tsx`** — those primitives (`Sticker`, `ChunkyButton`, `Pill`,
`Stepper`) are the real design system imported by the game views; relocate them out of
`toybox/` if the directory is deleted.

## Acceptance criteria

- [ ] `toybox/screens.tsx` and `toybox/ToyboxApp.tsx` removed from `web/src`
- [ ] The `/drawing-demo` route and `demos/` prototype removed (or moved out of the production source tree)
- [ ] `toybox/ui.tsx` primitives preserved and still imported by the game views (relocated if needed)
- [ ] No dangling imports, dead routes, or broken references; `tsc -b` and `vite build` succeed
- [ ] `npm test` and the Playwright smoke test pass
- [ ] Any retained reference material is moved out of `src/` (e.g. into docs) rather than left unwired

## Blocked by

- None — can start immediately

## Notes

- Confirmed in audit: `ToyboxApp` and the drawing demo are the only consumers of this code, and `App.tsx` wires neither into the production flow.
- If the design screens are still wanted as reference, relocate rather than delete — but they should not sit in the production source tree.
