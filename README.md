# Hat (Шляпа)

Transient real-time party game for the web. Teams guess player-authored entries from a
shared hat across three rounds with escalating rules — ephemeral online rooms for the
tabletop game *Hat / Шляпа*.

Voice and video happen elsewhere; Hat provides shared state and the timer.

Screenshots: [`docs/screenshots/`](docs/screenshots/).

## How it plays

Three ways to start from the splash screen:

- **Online game** — host creates a game; others join via 6-character code or link
  (e.g. `HATX7K`). WebSocket sync, server-owned timer, rejoin via token in the browser.
- **Local game** — **Play on this device**: one phone or tablet, client-side engine,
  pass-around **Handoff** between seated players, resume from `localStorage`. Offline shell
  via service worker after first load. See [CONTEXT.md](./CONTEXT.md) and ADR 0006.
- **Shared device** (online) — multiple seated players on one client; **Handoff** at
  submission and before each turn (ADR 0007).

1. **Configuration (lobby).** Host sets play format, round-2 mode, and timers. In **Teams**
   format, players self-pick teams and the host can reassign anyone; start is blocked until
   every team has at least 2 players. In **Free-for-all**, no teams — start needs at least
   2 players seated.
2. **Submission.** The host locks the roster; each player writes N entries (names,
   characters, phrases). A live progress indicator shows who's done. On a shared device or
   local game, pass the phone and tap to activate as each player.
3. **Play — three rounds over the same entries:**
   - **Round 1 — Alias:** describe with words, not the entry itself.
   - **Round 2 — Charades or drawing:** act silently, or draw on a shared canvas (host
     picks the mode in the lobby).
   - **Round 3 — One-word Alias:** alias mode with a single word per clue.
4. **Turns.** Round-robin by team (**Teams**) or by player (**Free-for-all**). One
   **Describer** per turn (role rotates within the team in Teams format) taps **Start**, then
   **Got it** for each correct guess. In Free-for-all the Describer credits one Guesser (+1)
   and receives +2. **Penalty mode** (Host setting, Easy default): **Easy** is a frictionless
   **Discard** (0 Score, Entry returns to the Hat at once, redrawable this Turn); **Hard**
   marks a rule-break (−1 Score; Entry held until the Turn closes, then re-enters unrestricted).
   **No skip, no steal** — on timeout the in-hand Entry becomes an editable `missed` recap row
   rather than returning to the Hat right away. Both Online and Local enter a **Turn recap**
   after each Turn so the Describer can confirm or edit outcomes before play advances; live
   Got it / Hard Penalty during play are provisional until recap confirm.
5. **Round end.** Emptying the Hat mid-Turn on a non-final Round keeps the same Describer with
   leftover time and no scoreboard pause (ADR 0016). A Round that ends by timeout takes a short
   scoreboard, then the next team or player opens the next Round on a full clock. Emptying the
   Hat on the final Round finishes the Game.
6. **Finish.** Highest cumulative score wins; the final scoreboard shows per-round
   subtotals.

## Settings (lobby)

Play format, Round 2 mode, and Penalty mode freeze when the roster locks. The 3-round structure
is fixed.

| Setting                | Range / values      | Default |
| ---------------------- | ------------------- | ------- |
| Play format            | Teams / Free-for-all | Teams  |
| Round 2 mode           | Charades / Drawing  | Drawing |
| Penalty mode           | Easy / Hard         | Easy    |
| Entries per player (N) | 3–10                | 5       |
| Turn length, per Round | 30–120s (15s steps) each | 60s each |
| Team count             | 2–6 (Teams only)    | 2       |

## Tech

Go backend, React/TypeScript frontend (Vite), embedded in one binary via `go:embed` — static
assets and `/ws` in a single process. In-memory state only (no database); server-side timer
for online games. Rejoin via token in `localStorage` with a short grace window. Games are
reaped after 1 hour pre-play, 1 hour without progress during play, or 30 minutes after Finished.

Architecture details: `[docs/adr/](./docs/adr/)`. Domain glossary: `[CONTEXT.md](./CONTEXT.md)`.

```
/server   Go — WebSocket hub, game state, embedded frontend
/web      Vite + React + TypeScript
/docs/adr Architecture decision records
```

## Development

Prerequisites: Make, plus the Go / Node / golangci-lint / govulncheck versions pinned in `mise.toml`.
Optional: [pre-commit](https://pre-commit.com/).

The simplest way to get exactly those versions — the same ones CI installs — is
[mise](https://mise.jdx.dev/):

```bash
mise trust && mise install   # once per clone
```

Installing them by hand works too, but keep the versions in step with `mise.toml`: a Go
toolchain newer than the pinned golangci-lint makes `make check` crash inside the linter's
type checker (it cannot parse stdlib sources from a release it predates) while `go build`
and `go test` stay perfectly green. Bump both together, in `mise.toml`, and CI follows.

```bash
make dev      # Vite on :5173 (HMR) + Go on :8080 — open http://localhost:5173
```

To move the ports, pass `HAT_FE_PORT` (Vite) and `HAT_BE_PORT` (Go; the Vite proxy follows it).
`make dev`, `make run` and `make screenshots` all honor them:

```bash
make dev HAT_BE_PORT=9000 HAT_FE_PORT=3000   # open http://localhost:3000
```

Dev-only prototype routes (Vite dev server, not shipped in production builds):
`/toybox` (design showcase), `/drawing-demo` (drawing UX prototype), and
`/screenshots/:id` (README screenshot gallery — production views with mock fixtures).

A **developer-mode control panel** (issue 78, ADR 0017) also appears in-game under
`import.meta.env.DEV` with fast-forward shortcuts — Skip Timer, Jump to Round, Jump to Finished,
Fill with gibberish — for reaching late-game states without hand-playing. It works out of the box
for Local games; for Online games the server must be started with `HAT_DEV_MODE` set (see the env
table below), otherwise the dev commands are rejected. Never enable `HAT_DEV_MODE` in production.

```bash
make screenshots   # regenerate docs/screenshots/ — see docs/screenshots/README.md
```

```bash
make test     # build frontend, run Vitest + go test
make e2e-setup   # install Playwright browsers (once)
make e2e         # @smoke Playwright suite (builds binary first)
make e2e-full    # @full Playwright matrix (builds binary first)
make test-coverage  # same, with frontend threshold gates + Go cover summary
make audit    # npm audit (prod tree) + govulncheck (CI gate)
make build    # produce bin/hat
make run      # build and start on :8080 (HAT_BE_PORT overrides)
make fmt      # golangci-lint fmt + Prettier
make lint     # golangci-lint, ESLint, TypeScript
make check    # lint + format check (CI gate)
```

`make` on its own lists every target. The `prod-*` targets deploy through Podman Quadlet and
systemd user units, whose unit files live outside the repo in `~/.config/containers/systemd/`:

```bash
make prod-deploy   # build localhost/hat-game:latest, then restart onto it
make prod-up       # start the pod and both containers
make prod-down     # stop them
make prod-status   # unit state; prod-logs follows the journal, prod-shell opens sh in the app
```

`server/static/` is build output only (gitignored). Go commands that compile the server
(`make lint`, `make dev`, bare `go test ./server/...`) need a frontend build first — use
`make build-web` or rely on `ensure-static` (run automatically by `make dev`, `make lint`,
and `make test`). CI runs `make test-coverage`, which builds the embed before Go tests — match
that locally with `make test-coverage` (or `make test` for a faster loop without thresholds).

**Coverage:** `make test-coverage` is the one command. It runs Vitest with v8 coverage
(baseline thresholds in `web/vitest.config.ts`; `dev/` and `screenshots/` excluded as
non-production), writes `web/coverage/coverage-summary.json` for per-file diffs, writes
Go's `coverage.out` at the repo root, and prints a Go statement total. CI uploads the
json-summary artifact after that target. For a local HTML view of the Go profile, run
`go tool cover -html=coverage.out` (do not commit the HTML).

Pre-commit: `pip install pre-commit && pre-commit install`, then `cd web && npm ci` before
the first commit. Hooks run formatters and linters; re-stage if they auto-fix files.

## Production deployment

Hat ships as a single container with optional [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) (`docker-compose.yml`). The container publishes no ports: the tunnel is the only entry point (for direct local access, `make dev` binds the backend to localhost itself). TLS and WAF are expected at the edge; the app adds transport hardening for public exposure.

```bash
cp .env.example .env   # set TUNNEL_TOKEN and optional hardening vars
docker compose up -d --build
```

| Variable | Dev default | Production recommendation |
| -------- | ----------- | ------------------------ |
| `HAT_ALLOWED_ORIGINS` | *(empty — allow all)* | Your public origin, e.g. `https://hat.example.com` |
| `HAT_TRUST_PROXY` | `false` | `true` behind Cloudflare Tunnel or nginx |
| `HAT_MAX_GAMES` | `1000` | Max concurrent live Games (admission cap for memory safety). Lower to match host memory; `0` disables the cap |
| `HAT_DEV_MODE` | *(unset)* | **Leave unset.** When set, the server honors developer-mode fast-forward commands (Skip Timer, Jump to Round/Finished, Fill gibberish); a normal deployment must keep it unset so those commands are rejected (ADR 0017) |

When `HAT_TRUST_PROXY` is set, client IP comes from `Cf-Connecting-Ip` (Cloudflare) or the
**rightmost** `X-Forwarded-For` hop. Configure nginx to **append** the connecting client
(`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`) — do not pass through a
client-supplied XFF alone, or per-IP limits can be bypassed.

**In-app limits** (per IP): game create (10/min, burst 3), join-code resolve (30/min, burst 10), WebSocket connect (20/min, burst 5). Repeated failed resolves for the same code trigger escalating lockouts. Excess requests return HTTP 429 with code `RATE_LIMITED`. Each open WebSocket also has a per-connection command bucket (20/s, burst 40) that exempts high-cadence drawing strokes; a sustained flood drops commands and then closes that one socket. Independently, a concurrent-Game admission cap (`HAT_MAX_GAMES`) bounds steady-state memory: at the ceiling, create returns HTTP 503 with code `REGISTRY_FULL`.

**Join codes** are 6 characters from a 32-symbol alphabet (~1 billion combinations). Longer codes trade usability for brute-force resistance; rate limits and backoff are the primary guard.

**Without a reverse proxy**, consider adding edge rate rules (Cloudflare, nginx `limit_req`) in addition to the in-app limits. Pin the `cloudflared` image digest in production (see comment in `docker-compose.yml`).
