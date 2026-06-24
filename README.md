# Hat (Шляпа)

A transient, real-time multiplayer party game for the web. Teams take turns guessing
player-authored entries drawn from a shared "hat", across three rounds with escalating
constraints. Think skribbl.io-style ephemeral rooms, but for the tabletop game *Hat / Шляпа*.

Voice/video happen elsewhere (any call app you like) — Hat just provides the shared game
state and the timer.

## How a game plays out

1. **Create & join.** The first player creates a game and becomes the **host**. Others
   join via a short code (e.g. `HATX7`) or a shareable link. Nicknames are remembered in
   the browser.
2. **Lobby (Configuration).** Players self-pick teams from the host-defined columns; the
   host can reassign anyone, rename/add/remove teams, and set the game options. Start is
   blocked until every team has at least 2 players.
3. **Submission.** The host locks the roster, and every player writes their N entries
   (any names, characters, or phrases). A live progress indicator shows who's done.
4. **Play — three rounds over the same entries:**
   - **Round 1 — Alias:** describe the entry with words (but not the entry itself).
   - **Round 2 — Charades or drawing:** act it out with no talking, or draw it on a
     shared canvas with no words.
   - **Round 3 — One-word Alias:** alias mode again, but only a single word per clue.
5. **Turns.** Teams take turns in round-robin order. Each turn, one **describer** (the
   role rotates within the team) taps **Start** to begin the timer, then **Got it** for
   each entry the team guesses — each is worth 1 point. There is **no skip**: when the
   timer runs out, the in-hand entry goes back to the hat (no last-word steal).
6. **Round end.** When the hat empties, the turn ends immediately (leftover time is lost)
   and the next round auto-starts after a short scoreboard, refilling the hat and resuming
   with the next team in rotation.
7. **Finish.** After round 3, the team with the highest cumulative score wins; the final
   scoreboard also shows per-round subtotals.

## Settings (host-configurable, in the lobby)

| Setting           | Range      | Default |
| ----------------- | ---------- | ------- |
| Entries per player (N) | 3–10  | 5       |
| Turn length       | 30–120s (15s steps) | 60s |
| Team count        | 2–6        | 2       |

The 3-round structure is fixed. Hat size = N × number of players.

## Tech overview

- **Backend:** Go. Game state lives entirely in server memory (no database). Clients talk
  to the server over a single WebSocket.
- **Frontend:** React + TypeScript, built with Vite and embedded into the Go binary
  (`go:embed`). One process serves both the static assets and `/ws` — a single deployable
  binary, no separate web server or CORS.
- **State sync:** the server is the source of truth and streams per-recipient-scoped
  domain events to clients, with a full snapshot on (re)connect. The current entry is only
  ever sent to the describer.
- **Timer:** server-authoritative — the server holds the deadline; clients just render the
  countdown.
- **Reconnection:** a rejoin token (stored in `localStorage`) lets a dropped player
  reclaim their seat within a short grace window.
- **Lifecycle / memory caps:** a game must reach Play within 15 minutes of creation or it
  is reaped; during Play, a game with no progress for 5 minutes is reaped.

Scaling is explicitly a non-goal for now — games are short-lived and disposable, and the
expected load is modest.

## Project layout (planned)

```
/server   Go: WebSocket hub, game state machine, embedded frontend
/web      Vite + React + TypeScript frontend
/docs/adr Architecture decision records
CONTEXT.md  Domain glossary (the ubiquitous language)
```

## Development

Prerequisites: Go 1.26+, Node 22+, Make. Optional: [pre-commit](https://pre-commit.com/) for
git hooks.

```bash
make dev      # Vite on :5173 (HMR) + Go API on :8080 — open http://localhost:5173
make test     # build frontend, run Vitest + go test
make build    # produce bin/hat (embedded React app)
make run      # build and start on :8080
make fmt      # apply golangci-lint fmt + Prettier
make lint     # golangci-lint, ESLint, and TypeScript typecheck
make check    # lint + format check (CI gate)
```

### Pre-commit hooks

```bash
pip install pre-commit   # or: brew install pre-commit
pre-commit install
cd web && npm ci         # required before first commit
```

Hooks run on every commit: `golangci-lint fmt`, `golangci-lint`, Prettier (with Tailwind class
sorting), ESLint, and `tsc`. Formatters auto-fix; re-stage and commit again if they change
files.

## Status

Application scaffold is in place (`server/`, `web/`, CI). Game logic is not implemented
yet — see [`docs/issues/`](./docs/issues/) for the implementation slices. Domain language
and architecture decisions live in [`CONTEXT.md`](./CONTEXT.md) and
[`docs/adr/`](./docs/adr).
