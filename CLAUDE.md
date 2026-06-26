# CLAUDE.md

Project memory for Hat (Шляпа) — transient, in-memory multiplayer web game. Read the
canonical docs; this file captures agent-critical constraints only.

- **`CONTEXT.md`** — domain glossary; use exact terms in code and UI. Update when
  sharpening terminology.
- **`docs/adr/`** — load-bearing decisions; read before architectural changes. New ADR
  for hard-to-reverse trade-offs.
- **`README.md`** — player-facing rules and tech overview.
- **`docs/issues/`** — open implementation slices; **`docs/issues/done/`** — completed
  slices (all checkboxes checked).

## Stack (details in ADRs)

Go backend, React/TS/Vite frontend embedded via `go:embed` — single binary, `/ws` sync.
No DB; server restart drops games (ADR 0001). i18n via `web/src/i18n/`; server sends
error **codes**, client translates (ADR 0004). **Online games:** server-owned clock and
per-recipient-scoped event sync (ADR 0002). **Local games:** client-owned timer (ADR
0006). Rejoin token in `localStorage`; ~30s disconnect grace before host transfer.

## Invariants — do not break

- **Secret Entry text never broadcasts** — only in Describer snapshot/events;
  protocol-enforced (ADR 0002).
- **Server owns clock and stage transitions** — clients send intents only.
- **Strict stages:** Configuration → Submission → Play (3 Rounds) → Finished. **Stage**
  ≠ **Round**.

## Non-obvious rules

- **Partial seal:** Hat seals on Start with whatever Entries exist; don't block or drop
  stragglers.
- **Host gates config/lobby only** — rounds auto-advance after scoreboard intermission.
- **No skip; no steal** — timeout returns Entry to Hat.
- **Round boundary:** empty Hat mid-turn ends turn immediately; next Round refills Hat,
  resumes with next team in rotation (pointers carry forward).
- **Held turns:** no describer → turn waits; 5-min no-progress reaper is the backstop
  (auto-skip on idle is not current design).
- **Honor-system rules** — app displays Round rule but doesn't enforce speech/gesture
  (ADR 0003). Rounds: Alias → Charades/drawing → one-word Alias.

## Lifecycle

Pre-play: reach Play within **15 min** or reaped. During Play: **5 min** no-progress
clock (reset by turn/round progress); reaping frees memory and emits `gameEnded`.

## Feature development

One feature at a time:

1. Pick the next open slice in `docs/issues/` (not `done/`).
2. Branch from `main` for that slice only.
3. Implement; check off acceptance criteria in the issue file as they land.
4. Open a PR for review.
5. When the PR merges and every checkbox is checked, move the issue file to
   `docs/issues/done/`.

## Git

- **Never** put a `Co-Authored-By` / "Co-authored" trailer (or any similar co-author attribution) in commit messages. It must never appear in this repository.
