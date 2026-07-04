# 70 — Edit your own Entries during Submission

## Context

During the Submission Stage each Player writes N Entries. Once written, an Entry can't be
changed — but people make typos, change their minds, or duplicate something. The Hat isn't
sealed until the Host starts Play (partial seal, CLAUDE.md), so there's a clear window in which
edits are safe.

## Problem

No way to fix an Entry after entering it. A typo'd Entry stays in the Hat for the whole Game
(and shows to whoever draws it), with no recourse short of the author being present as
Describer.

## Acceptance criteria

- [x] A Player can edit and/or delete their own not-yet-sealed Entries at any time until the
      Submission Stage ends (Host starts Play / roster→play transition)
- [x] Editing respects the author-private invariant — a Player edits only their own Entries;
      Secret Entry text is never broadcast or logged (ADR 0002, 0012)
- [x] Per-Player Submission progress / "all submitted" signal stays correct after edits
      (an edit doesn't falsely mark a Player done or not-done)
- [x] After Play starts, Entries are immutable (Hat sealed) — no edit path
- [x] Works in both Online (server-owned Entry store) and Local games
- [x] Tests: edit updates the Entry; delete removes it; edits blocked once sealed; progress
      recomputed correctly

## Notes

- On a **Shared device** / Local game, edits are scoped to the **Active Player** (ADR 0007) —
  only the seated author may edit their Entries, via the normal Handoff flow.
- Consider whether editing a submitted Entry should re-open that Player's "done" state or keep
  them counted as submitted; keep it low-friction.

## Implementation

Mirrors the existing append-only `submitEntry` / `entrySubmitted` path end-to-end in both engines,
addressing Entries by their stable `EntryWire.id`:

- **Commands / events:** `editEntry {id, text}` → `entryEdited {playerId, count, done, entry}`;
  `removeEntry {id}` → `entryRemoved {playerId, id, count, done}`. Wire vocab in
  `web/src/game/protocol.ts` (mirrored in `server/protocol.go`).
- **Online (Go):** `Registry.EditEntry` / `RemoveEntry` in `server/submission.go` (guarded by
  `guardSubmission`); WS handlers in `server/ws_handlers_play.go`. `entryEdited` carries the
  author-private `entry` and is stripped for non-authors by the existing `scopeEventPayload`
  gate; `entryRemoved` carries only the opaque id.
- **Local (TS):** `handleEditEntry` / `handleRemoveEntry` in `web/src/local/engine/lobbyCommands.ts`,
  scoped to `state.activePlayerId`.
- **Client / UI:** actions + fold in `gameActions.ts` / `connectionCommands.ts` / `foldGameEvent.ts`;
  inline pencil-edit + `×`-delete controls on the entry rows in `SubmissionView.tsx`.
- **Progress** (`done` / "all submitted") is derived from the Entry count in both engines, so an
  edit keeps the author counted and a delete below quota re-opens `done` automatically. After
  `startPlay` both commands return `WRONG_STAGE` (Hat sealed, immutable).
- Verified end-to-end in a local FFA game (edit fixes text, delete reopens the draft, edits scoped
  to the active seat) plus unit/integration coverage across both engines.
