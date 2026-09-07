# CLAUDE.md

Project memory for Hat (Шляпа) — transient, in-memory party game. Read canonical docs first;
this file captures agent-critical constraints and non-obvious pitfalls only.

- **`CONTEXT.md`** — domain glossary; use exact terms in code and UI.
- **`docs/adr/`** — load-bearing decisions; read before architectural changes.
- **`README.md`** — player rules and dev commands.
- **`docs/issues/`** — open slices; **`docs/issues/done/`** — completed (all checkboxes checked).

## Stack

Go server + React/TS/Vite, single binary (`go:embed`), `/ws` sync. No DB; server restart
drops online games (ADR 0001). i18n via `web/src/i18n/`; server sends error **codes**, client
translates (ADR 0004).

**Two rule engines:** Go for **Online games** (server-owned clock, ADR 0002); TypeScript
**Local game** engine shipped (issues 13–18, ADR 0006). **Turn recap** now runs in both
engines (issue 76); online-only concerns (rejoin, host transfer, server reapers) remain N/A
locally. Domain changes must update _both_ when the behavior applies to both.
`web/src/game/protocol.ts` is the wire contract _and_ the local engine UI API — not
transport-only.

`make dev` (Vite HMR + Go), `make test` (Vitest + `go test`), `make e2e` (`@smoke`).

Toolchain is pinned in `mise.toml` (Go, Node, golangci-lint) and CI installs from that same
file. Run under `mise` — an ambient Go newer than the pinned golangci-lint makes `make check`
panic inside the linter's type checker while `go build`/`go test` stay green. Bump the pins
together; `Dockerfile` and `.pre-commit-config.yaml` carry their own copies of the same versions.

## Invariants — do not break

- **Secret Entry text** — Describer snapshot/events only; never broadcast, never in logs
  (ADR 0002, 0012).
- **Clock & transitions** — online: server owns timer and stage changes, clients send intents;
  local: client engine owns clock (ADR 0006).
- **Stage ≠ Round ≠ Turn** — Configuration → Submission → Play (3 Rounds) → Finished.

## Non-obvious rules

- **Play format** (ADR 0008): **Teams** (default) vs **Free-for-all** — frozen at roster
  lock. Branch scoring, turn rotation, and event recipients on format, not just lobby UI.
  FFA: every non-Describer guesses; **Got it** credits Guesser (+1) and Describer (+2).
- **Shared device** (ADR 0007): one client, multiple seated Players via **Handoff**. Host
  commands are **client-scoped** when the Host seat is on that client; all other commands
  require the **Active Player**.
- **Partial seal:** Hat seals on Start with whatever Entries exist; don't block stragglers.
- **Host gates lobby only** — rounds auto-advance after scoreboard intermission.
- **No skip; no steal** — timeout ends the Turn with no steal, but the final in-hand Entry's
  outcome stays recordable (issue 68, both engines): it becomes an **editable `missed` recap row**,
  not an eager Hat return. Left `missed` it returns to the Hat on recap **confirm** (existing
  restriction preserved); marked **Got it** it scores and stays out. No extra guessing time — the
  server clock still owns Turn end; only outcome recording changes. Confirm recomputes the
  Round/Game boundary from the settled Hat, so crediting the last Entry can end the Round.
- **Penalty mode** (ADR 0014, amends 0009): Host setting frozen at roster lock. **Easy**
  (default) — Describer's **Discard** deducts 0 and returns the Entry to the Hat immediately,
  redrawable this Turn; no hold, no restriction, no recap row (only a discard tally). **Hard** —
  −1 Score, Entry to **Penalty hold** until Turn closes, then re-enters the Hat **unrestricted**
  (ADR 0018 supersedes ADR 0009's cross-Turn `RestrictedFromUnitID`): the hold is turn-scoped, so
  the penalizing unit can redraw the Entry next Turn and nothing persists across Rounds or the
  sealed pool. Both modes in both engines; Penalty is not a recap outcome in Easy.
- **Turn recap** (ADR 0010, both engines): **Turn** ends into recap; Describer confirms or
  edits outcomes before rotation advances. Live Got it / **Penalty** during play are
  provisional until recap confirm. Backstop differs: online auto-confirms on a server recap
  timeout; local has no per-recap deadline (`recapDeadline` `null`, client owns the clock, ADR
  0006) — the no-progress reaper is the only backstop (issue 76).
- **Rotation order** (ADR 0015): shuffled **once at Play start** and frozen for the Game — no
  longer deterministic Team 1 / Player 1 first. Teams: unit order **and** each Team's Describer
  order shuffled; FFA: Player order. Server-authoritative online; the shuffle is an injected seam
  defaulting to identity (deterministic core), so tests pin a known permutation. Stable across
  Rounds (pointers carry forward). Frozen in `TeamOrder` + `MemberOrder` (Go) / `teamOrder` +
  `memberOrder` (TS).
- **Round boundary** (ADR 0016, both engines): emptying the Hat **mid-Turn while the clock runs**
  (recap reason `hatEmpty`) on a non-final Round **carries the leftover time to the _same_ unit** —
  bump the Round, refill the Hat, keep the same Describer awaiting Start, resume with `now + leftover`
  (never a full reset; no intermission). Leftover captured at recap entry (`CarryRemaining` /
  `carryRemainingMs`), consumed by the next Start, surfaced in awaitingStart `TurnWire.carryRemainingMs`
  for the resume splash. A Round that ends by **timeout** (last in-hand Entry credited in recap) has
  no leftover and takes the old intermission → **next** unit, full clock. Final Round empty → Game
  finishes. Hard-mode held Entries aren't in the Hat, so a penalizing unit can't empty it early.
- **Held turns:** no describer → turn waits; 1-hour no-progress reaper is the backstop.
- **Honor-system rules** (ADR 0003) — app shows Round rule; server does not enforce speech,
  gesture, or canvas content. Rounds: Alias → Charades _or drawing_ (Host setting) →
  one-word Alias.
- **Drawing Round 2** (ADR 0005): live strokes relayed _outside_ the sequenced event log;
  server keeps a per-Entry stroke buffer for reconnect only.
- **Multi-tab** (ADR 0011): newest tab wins — duplicate seat reclaim supersedes the old
  socket (`SUPERSEDED`, no auto-reconnect). First-join race deduped via persisted client key.

## Lifecycle

Pre-play: reach Play within **1 hour** or reaped. During Play: **1 hour** no-progress clock
(resets on turn/round progress); reaping emits `gameEnded`. Online: rejoin token in
`localStorage`, ~30s disconnect grace before host transfer.

## Feature development

One slice at a time: pick from `docs/issues/`, branch from `main`, implement, check off
criteria in the issue file, open a PR, move to `docs/issues/done/` in scope of
same PR to mark it as complete if nothing is left to do.

## Git

- **Never** put a `Co-Authored-By` / "Co-authored" trailer (or any similar co-author
  attribution) in commit messages. It must never appear in this repository.
