# 21 — Frontend coverage tooling

## What to build

The frontend has Vitest tests but **no coverage provider installed**, so
`vitest run --coverage` cannot produce numbers — frontend coverage gaps can only be
guessed at by module-presence mapping. Install `@vitest/coverage-v8` and wire a
`test:coverage` script so coverage is measurable. This is a prefactor that unblocks
honest assessment of the frontend test slices.

## Acceptance criteria

- [ ] `@vitest/coverage-v8` added as a dev dependency in `web/package.json`
- [ ] `test:coverage` npm script runs `vitest run --coverage` and emits a text summary
- [ ] Coverage config (provider, reporters, sensible `include`/`exclude`) added to `vitest.config.ts`
- [ ] Running the script produces per-file coverage numbers for `web/src`
- [ ] A baseline coverage figure is recorded in the PR description for future reference

## Blocked by

- None — can start immediately

## Notes

- No coverage threshold gate is required by this slice — just make coverage measurable.
- Demo/prototype dirs may be excluded from the report (see issue 30).
