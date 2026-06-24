# CLAUDE.md

Project memory for Hat (Шляпа) — a transient, in-memory multiplayer web game. This file is
guidance for working in the repo; it does not duplicate the docs below — read them.

- **`CONTEXT.md`** — the domain glossary / ubiquitous language. Use these exact terms
  (Game, Host, Player, Team, Entry, Hat, Round, Turn, Describer, Score) in code and UI.
  When you sharpen or add a domain term, update `CONTEXT.md` in the same change.
- **`docs/adr/`** — the load-bearing decisions and _why_. Read before changing
  architecture; add a new ADR (next sequential number) when you make another hard-to-
  reverse, surprising, real-trade-off decision.
- **`README.md`** — player-facing rules and tech overview.

## Architecture (see ADRs for rationale)

- **Backend:** Go. All game state is in-memory, process-local, transient — **no database,
  no persistence** (ADR 0001). A server restart drops in-flight games; that's accepted.
- **Frontend:** React + TypeScript + Vite, built to static assets and embedded in the Go
  binary via `go:embed`. One process serves static assets + `/ws`. Single binary, no CORS.
  All user-facing UI strings go through **i18next** (`web/src/i18n/`); keys align with
  `CONTEXT.md` domain terms. Supported locales: English and Ukrainian (ADR 0004). The
  server sends stable error **codes**, not localized prose — the client translates them.
- **Sync:** server is source of truth; it validates every client command against the
  current stage and emits **per-recipient-scoped domain events**; clients fold them into
  local state. (Re)connecting clients get a scoped full snapshot, then the live stream;
  per-game monotonic sequence numbers drive gap detection (ADR 0002).
- **Timer:** server-authoritative. Server holds the deadline timestamp; clients only
  render the countdown. Correctness is judged by the server clock.
- **Reconnection:** rejoin token in `localStorage`; dropped seat held through a ~30s grace
  window. Host role auto-transfers only after grace expires.

## Invariants — do not break

- **Secret entry text never broadcasts.** The current Entry exists only in the Describer's
  snapshot and in Describer-targeted events. Guessers/watchers receive events with the
  Entry omitted. This is enforced at the protocol level, not filtered at the edge (ADR 0002).
- **Server owns the clock and all stage transitions.** Clients send intents, never assert
  state or timer outcomes.
- **Stages are strict:** Configuration → Submission → Play (3 Rounds) → Finished. Validate
  every command against the current stage. **Stage** (lifecycle) ≠ **Round** (Hat pass within Play).

## Non-obvious rules (easy to get wrong)

- **Partial seal:** the Hat seals with whatever Entries exist when the Host starts Play. A
  player may have submitted fewer than N, or zero, and still plays. Do not force-drop
  stragglers or block on incomplete submissions.
- **Rounds auto-advance** after a short scoreboard intermission — the Host does _not_ gate
  pacing. Host authority is config/lobby/team assignment only.
- **No skip; no steal.** A turn has no skip button. On timeout the in-hand Entry returns
  to the Hat — there is no last-word steal.
- **Round boundary:** when the Hat empties mid-turn the turn ends immediately (leftover
  time discarded). The next Round refills the Hat and resumes with the **next** team in
  rotation, carrying team + describer pointers forward (fairness evens out over 3 Rounds).
- **Held turns:** if the active team has no available describer (disconnected past grace,
  or present but never taps Start), the turn simply waits. The 5-min no-progress reaper is
  the only backstop. (If this proves painful, the agreed fallback is an auto-skip on the
  turn-start idle window — but that is not currently the design.)
- **Rules are honor-system.** The app shows the active Round's rule but enforces nothing
  about speech or gesture (voice is out-of-app). The three Rounds are Alias → Charades or
  drawing → one-word Alias (ADR 0003).

## Lifecycle / memory caps

- Pre-play: a Game must reach Play within **15 minutes** of creation (covers Configuration
  - Submission) or it is reaped.
- During Play: a **5-minute** no-progress clock, reset by any progress event (turn started,
  Entry guessed, turn ended, round advanced). Fires only on a held or empty game. Reaping
  frees memory and pushes "game ended" to connected clients.

## Settings (host-configurable, lobby)

Entries per player N: 3–10 (default 5) · Turn length: 30–120s in 15s steps (default 60) ·
Team count: 2–6 (default 2). The 3-round structure is fixed.

## Status

Application scaffold is in place (`server/`, `web/`, CI). Frontend i18n infrastructure
supports English and Ukrainian (ADR 0004). The in-memory registry, both lifecycle reapers,
and a `/ws` transport **skeleton** exist: connecting to `/ws?game=<id>` yields a scoped
snapshot then a live event stream with per-Game sequence numbers, and reaping a Game pushes
a `gameEnded` event (`Reaper.OnReap` → `Hub.GameEnded`). The domain commands themselves
(create/join/roster, gameplay) are **not** built yet — a provisional `POST /api/games`
stands in for ws-based create until issue 01. Game logic is otherwise not implemented — see
[`docs/issues/`](./docs/issues/) for the implementation slices. Domain language
and architecture decisions live in [`CONTEXT.md`](./CONTEXT.md) and
[`docs/adr/`](./docs/adr).

## Git

- **Never** put a `Co-Authored-By` / "Co-authored" trailer (or any similar co-author attribution) in commit messages. It must never appear in this repository.
