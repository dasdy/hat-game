# 78 — Developer mode for faster game modeling

## Context

Exercising the full game by hand is slow: you must type real Entries for every Player, wait out
each Turn's timer, and play through a whole Round to reach the next state worth testing. This
makes it painful to reproduce late-game states, Round boundaries, and scoring edge cases during
development.

Add an opt-in **developer mode** with a few shortcut controls that fast-forward game state.
These are debugging affordances only — never available to real players.

## Requirements

A developer control surface (hidden by default) exposing:

1. **Skip Timer** — force the current Turn to end immediately, exactly as if the clock ran out.
   Reuses the normal timeout path (in-hand Entry returns to the Hat, Turn ends into recap online
   / advances locally — CLAUDE.md, ADR 0010), not a bespoke transition.
2. **Jump to Round** — discard the current Round's in-progress state and transition to the start
   of the next Round: **scores carry forward**, but the Hat is **re-filled from scratch** (all
   Entries back in the Hat, pointers/rotation reset to Round-start per CLAUDE.md's Round-boundary
   rules). In-hand / Penalty-hold state is cleared.
3. **Fill with gibberish** — during **Submission**, populate the Entry pool with random generated
   words so you don't have to type real Entries to reach Play. Fills up to the configured
   `entriesPerPlayer` for seated Players (decide in design: fill only missing Entries vs. all).

## Gating (critical)

- [x] Off by default; **never** reachable in a production build / by real players. Prefer a
      build-time flag (e.g. `import.meta.env.DEV`) and/or an explicit runtime toggle, not just a
      hidden URL
- [x] No new attack surface in production: the server dev commands (Skip Timer, Jump to Round)
      must be rejected unless the server was started with an explicit dev flag/env var — a
      normal deployment must not honor them even if a client sends them

## Acceptance criteria

- [x] Skip Timer ends the current Turn through the existing timeout logic (Online: server owns
      the clock and drives the transition, ADR 0002/0006; Local: client engine). No divergence
      from a real timer expiry — same events, same Entry-return behavior
- [x] Jump to Round lands at the next Round's start with scores intact and a freshly refilled
      Hat; current-Round progress (guessed Entries this Round, in-hand, Penalty hold) is
      discarded cleanly. Behaves sanely from any Round, and is a no-op / disabled past the final
      Round (game would be Finished)
- [x] Fill with gibberish only works in the Submission stage; generated Entries flow through the
      normal submission path so the seal-on-Start behavior is unchanged (partial seal still works)
- [x] Secret-Entry invariant preserved (ADR 0002, 0012): dev mode never reveals real Entry text
      to non-Describers or logs it. Gibberish Entries are fake, so no leak concern
- [x] Works in both engines where applicable, or the issue states explicitly which actions are
      Online-only vs. Local-only and why
- [x] Dev controls are visually unmistakable (clearly "debug", not styled as normal UI) to avoid
      confusion in screenshots/demos
- [x] Docs: add a short ADR for developer mode recording the gating/security boundary — server
      dev commands rejected unless started with an explicit dev flag/env (no new production attack
      surface; relates to ADR 0002/0012), and the client surface build/flag-gated so real players
      can never reach it

## Notes / open questions

- Whether the dev surface is a floating panel, a keyboard shortcut, or a `?dev` gate — design's
  call; keep it out of the normal Play/Config layouts.
- Gibberish source: a small built-in word list vs. random strings. A themed word list makes
  hand-testing more legible; random strings are zero-maintenance.
- Consider whether Jump to Round should also support "jump to Finished" for testing the end
  screen (could be a fourth control or a follow-up).

## Resolution (implemented)

- **Scope:** both engines. Online dev commands are gated behind `HAT_DEV_MODE`; Local mirrors them
  in the client engine. See ADR 0017.
- **Dev surface:** a floating, deliberately garish `⚙ Dev` panel (`web/src/dev/DevPanel.tsx`),
  mounted only under `import.meta.env.DEV`, collapsible, with per-stage-enabled buttons.
- **Gibberish:** small built-in themed word list per engine (`server/devwords.go`,
  `web/src/local/engine/devWords.ts`); fills **only missing** Entries per Player.
- **Fourth control:** Jump to Finished included (Play stage only) for end-screen testing.
- **Dev commands kept out of the canonical `ClientCommandType` vocabulary** (separate
  `DevCommandType`) so the Go↔TS protocol-contract parity check still holds; `DEV_AT_FINAL_ROUND`
  is an intentionally-untranslated code.
