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
- [ ] The built React app is embedded in and served by the Go binary (single process serves static assets + `/ws`)
- [ ] A rejoin token is issued on first join and stored in `localStorage`
- [ ] Server unit tests for the Game registry and join; an integration test for WS connect → snapshot → roster event

## Blocked by

- None — can start immediately
