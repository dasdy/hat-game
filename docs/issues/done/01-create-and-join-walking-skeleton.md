# 01 — Create & join a game (walking skeleton)

## What to build

The end-to-end rail the rest of the game rides on. A Go server holds Games in an
in-memory registry (no persistence). A client opens a single WebSocket; the server is the
source of truth, validates commands against the Game's current stage, and syncs state as a
**per-recipient-scoped event stream with a snapshot on (re)connect** and per-Game monotonic
sequence numbers (see ADR 0002). The React + TypeScript frontend is built with Vite and
embedded into the Go binary via `go:embed`, so one process serves both the static assets
and `/ws` (ADR 0001).

The demoable behavior: the first Player creates a Game and becomes the Host, receiving a
short join code and a shareable link. A second browser joins via code or link, confirms a
nickname (prefilled from `localStorage`), and both clients see a live roster that updates
as Players come and go. On first join the server issues a rejoin token, which the client
stores in `localStorage` (the token is *used* in issue 02).

This slice establishes the Game stages enum (Configuration → Submission → Play → Finished)
even though only Configuration is exercised here.

## Acceptance criteria

- [x] Creating a Game returns a unique short join code and a shareable link embedding it; the creator is the Host
- [x] A second client joins via code or link, sets a nickname (prefilled from `localStorage`), and both clients see the live roster
- [x] Client receives a scoped full snapshot on connect, then live events with a monotonic per-Game sequence number; a detected gap triggers a fresh snapshot request
- [x] Server validates every inbound command against the Game's current stage and rejects out-of-stage commands
- [x] The built React app is embedded in and served by the Go binary (single process serves static assets + `/ws`)
- [x] A rejoin token is issued on first join and stored in `localStorage`
- [x] Server unit tests for the Game registry and join; an integration test for WS connect → snapshot → roster event

## Progress

**Complete.** Built on the earlier transport skeleton (the `/ws` rail, per-Game sequence
numbers, reaper push). What this slice added:

- **Create / join over HTTP + WS.** `POST /api/games` returns `{id, joinCode, link}` and the
  creator becomes Host on first join; `GET /api/games?code=` resolves a code→id (404
  `GAME_NOT_FOUND`) (`server/server.go`). Join, roster deltas, and gap recovery flow over
  `/ws`: `join` / `requestSnapshot` commands are parsed and stage-validated in `readPump`
  (`server/ws.go`); the roster + Host model and lock-safe `Join`/`Leave`/`RosterSnapshot`
  live in `server/game.go`.
- **Connection-bound players.** A Player exists while connected; a disconnect broadcasts
  `playerLeft` and passes Host to the next present player. The rejoin token is issued in the
  private `welcome` ack and stored in `localStorage`; it is *honored* in issue 02.
- **Per-recipient scoping seam preserved.** The roster holds no secret state, so snapshots are
  identical to all; the secret rejoin token goes only via the private `welcome`. `broadcast` /
  `RosterSnapshot` remain the seam for the secret Entry later.
- **Client.** Real Splash → Nickname → Lobby flow (`web/src/game/`), reusing the Toybox UI
  primitives; `GameConnection` folds snapshot + deltas, does seq gap detection → `requestSnapshot`
  (`web/src/game/connection.ts`); nickname + per-game rejoin token in `localStorage`
  (`web/src/storage.ts`). The Toybox 11-screen showcase stays in the tree for reference.
- **Tests.** Registry/join/leave unit tests + WS connect→join→roster, disconnect, resnapshot,
  and out-of-stage rejection integration tests (`server/*_test.go`); client folding/gap-detection
  and view tests (`web/src/game/*.test.ts(x)`).

## Blocked by

- None — can start immediately
