# 21 — Frontend coverage tooling

## What to build

The frontend has Vitest tests but **no coverage provider installed**, so
`vitest run --coverage` cannot produce numbers — frontend coverage gaps can only be
guessed at by module-presence mapping. Install `@vitest/coverage-v8` and wire a
`test:coverage` script so coverage is measurable. This is a prefactor that unblocks
honest assessment of the frontend test slices.

## Acceptance criteria

- [x] `@vitest/coverage-v8` added as a dev dependency in `web/package.json`
- [x] `test:coverage` npm script runs `vitest run --coverage` and emits a text summary
- [x] Coverage config (provider, reporters, sensible `include`/`exclude`) added to `vitest.config.ts`
- [x] Running the script produces per-file coverage numbers for `web/src`
- [x] A baseline coverage figure is recorded in the PR description for future reference

## Blocked by

- None — can start immediately

## Notes

- No coverage threshold gate is required by this slice — just make coverage measurable.
- Demo/prototype dirs may be excluded from the report (see issue 30).
- **Baseline (2026-06-26):** Statements 64.06%, Branches 62.51%, Functions 60.56%, Lines 63.84% (74 tests, 10 files; `demos/` and `toybox/` excluded).
