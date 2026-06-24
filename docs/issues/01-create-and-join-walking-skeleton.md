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

- [ ] Creating a Game returns a unique short join code and a shareable link embedding it; the creator is the Host
- [ ] A second client joins via code or link, sets a nickname (prefilled from `localStorage`), and both clients see the live roster
- [ ] Client receives a scoped full snapshot on connect, then live events with a monotonic per-Game sequence number; a detected gap triggers a fresh snapshot request
- [ ] Server validates every inbound command against the Game's current stage and rejects out-of-stage commands
- [x] The built React app is embedded in and served by the Go binary (single process serves static assets + `/ws`)
- [ ] A rejoin token is issued on first join and stored in `localStorage`
- [ ] Server unit tests for the Game registry and join; an integration test for WS connect → snapshot → roster event

## Progress

A WebSocket **transport skeleton** landed ahead of this slice (while finishing ADR 0001's
lifecycle layer). It delivers the rail, not the domain, so most criteria above remain open:

- Done: single process serves static assets + `/ws`; `/ws?game=<id>` sends a snapshot on
  connect then a live event stream with a per-Game monotonic sequence number (`server/ws.go`);
  registry unit tests and a WS connect→snapshot integration test exist (`server/ws_test.go`).
- Partial: the snapshot/events are not yet *per-recipient scoped* (only a seam exists in
  `Hub.broadcast` / `sendSnapshot`). Client gap detection and `requestSnapshot` on a
  sequence gap are implemented (`web/src/game/connection.ts`).
- Not started: create returns no shareable link and no Host; join/nickname/roster; inbound
  command + stage validation; rejoin token. A **provisional** `POST /api/games` stands in
  for ws-based create and must be replaced by this slice.

## Blocked by

- None — can start immediately
