# 81 — Submission Entries lost / desynced across reconnect (Online)

## Context

During **Submission** each Player writes their Entries (issue 04) and can edit or delete their
own not-yet-sealed Entries (issue 70). The author's own Entries are **author-private**: the
server only ever puts them on the wire scoped to the author — in the connect/resnapshot payload
(`MyEntries`, `server/scoping.go:125`) or in the author-scoped `entrySubmitted` / `entryEdited` /
`entryRemoved` deltas. The client keeps them in `GameView.myEntries` and the Submission UI reads
its own list and quota from there (`web/src/game/SubmissionView.tsx`).

This slice is **Online-only**. The Local engine owns its state in client memory / storage and
rehydrates on reload, so it does not go through the WebSocket rejoin path below.

## Problem

Two reported symptoms, one shared root cause:

1. **Refreshing the page during Submission loses your words.** After a reload the list shows zero
   Entries and offers the "add" box, but the server still holds the Player's drafts at quota, so
   new submissions are rejected with `ENTRY_LIMIT`. The words "come back after some server event,
   randomly."

2. **Editing / removing words feels broken** — the list doesn't update instantly, only "after some
   other event," and edit/remove sometimes throws an error. (Reporter flagged this one as
   *needs-repro*; see the secondary factors below.)

## Root cause

**The rejoin flow never re-delivers a player-scoped snapshot after the connection is re-seated.**

- On WebSocket open the server sends a scoped snapshot immediately (`server/hub.go:225`), but the
  connection has **not joined yet**, so `recipientPlayerID()` is empty and `scopeSnapshot` returns
  the base view with **no `MyEntries`** (`server/scoping.go:119-125` early-returns on an empty
  recipient).
- The client then sends `join` with its rejoin token. A single-seat client always takes the
  `join` path, not `reclaimSeats` (`buildReclaimCommand` returns `null` for ≤1 token —
  `web/src/game/gamePersistence.ts:31-44`).
- `handleJoin` reconnects the Player (drafts intact) and broadcasts `playerJoined`, but — unlike
  `handleReclaimSeats` (`server/ws_handlers_lobby.go:250`) and `handleActivatePlayer`
  (`server/ws_handlers_device.go:122`), which both call `sendSnapshot` after (re)seating — it
  **never sends a fresh, now author-scoped snapshot** (`server/ws_handlers_lobby.go:8-48`).
- So the client's only baseline is the pre-join connect snapshot, and `foldSnapshot` sets
  `myEntries: snapshot.myEntries ?? []` → **`[]`** (`web/src/game/foldGameEvent.ts:62`). The
  Submission UI shows zero Entries, `myCount < limit` keeps the add box open, and the server
  rejects new submissions with `ENTRY_LIMIT` (`server/submission.go:42-43`).

**Why gap-detection doesn't rescue it, and why it's "random":** the client resnapshots only when a
sequenced delta arrives ahead of `lastSeq+1` (`web/src/game/connection.ts:509-520`). When the
refreshing client is the last listener to drop, the hub deletes the per-Game sequence counter
(`server/hub.go:254`), so it restarts at 0; the post-join `playerJoined` then arrives at exactly
`seq == expected`, no gap fires, and no resnapshot is requested. The author-scoped `MyEntries` is
delivered **only** if some later event happens to open a sequence gap — hence "comes back randomly
after some server event." Whether that ever happens depends on other connected clients and event
timing, which is why it's intermittent.

## Secondary factors (relevant to symptom 2)

- **Entry mutations are not optimistic.** `submitEntry` / `editEntry` / `removeEntry` are
  fire-and-forget (`web/src/game/connectionCommands.ts:121-150`); the list only changes when the
  server's sequenced echo folds in (`foldEntrySubmitted` / `foldEntryEdited` / `foldEntryRemoved`,
  `web/src/game/foldGameEvent.ts:521-617`). So every add/edit/delete shows a full round-trip of
  latency, and is lost outright if that echo is dropped by the reconnect desync above — matching
  "not instant, updates after some other event."
- **Possible `ENTRY_NOT_FOUND` on edit/remove.** If `myEntries` and the server's drafts diverge
  after a reconnect (e.g. a stale entry id the server no longer has, or vice versa), an edit/remove
  sends an id the server rejects with `ENTRY_NOT_FOUND` (`server/submission.go:71,93`), surfacing
  as an error toast. This is the likely "throws error"; confirm during repro.

## Acceptance criteria

- [x] After a page refresh / reconnect during Submission, the Player's own Entries and quota are
      restored **immediately and deterministically** (not dependent on a later sequence gap) —
      `handleJoin` re-issues a scoped snapshot on reconnect (Part A).
- [x] `handleJoin`'s reconnect path delivers a fresh author-scoped snapshot (or otherwise re-syncs
      `myEntries`) once the seat is re-bound, consistent with `handleReclaimSeats` /
      `handleActivatePlayer` — `if result.Reconnected { h.sendSnapshot(...) }`.
- [x] A Player who is at quota after reconnect sees the "all done" state, not an add box that the
      server rejects with `ENTRY_LIMIT` — restored `myEntries` closes the add box via `canAddMore`.
- [x] Editing and removing one's own Entries reflects in the list promptly and does not throw
      `ENTRY_NOT_FOUND` under normal (non-adversarial) reconnect timing — optimistic mutations
      (Part B) apply instantly; entry-error codes trigger an authoritative resnapshot.
- [x] Author-private invariant preserved: Entry text still only ever reaches its author
      (ADR 0002 / 0012); no Secret Entry text in broadcasts or logs — the rejoin snapshot goes
      through the same per-connection `scopeSnapshot` path; optimism is client-only.
- [x] Works for single-seat and Shared-device (multi-seat) reconnects; the seq-counter-reset case
      (last listener dropped → counter restarts at 0) is covered — single-seat `join` path fixed;
      Shared-device `reclaimSeats` already snapshotted. Regression test dials a sole listener.
- [x] Regression test(s) reproducing the "refresh in Submission → words lost / `ENTRY_LIMIT`" path —
      `TestWSReconnectRestoresSubmissionEntries` (server) + fold/connection optimism tests (client).

## Relationships

- Builds on Submission (issue [04](done/04-submission-phase.md)) and edit/delete own Entries
  (issue [70](done/70-edit-own-entries-during-submission.md)).
- Same reconnect/snapshot machinery as reconnection & host transfer
  (issue [02](done/02-reconnection-and-host-transfer.md)) and connection UX
  (issue [52](done/52-connection-reconnect-ux.md)); Shared-device seating is issue
  [10](done/10-shared-device.md).
- Decide whether making entry mutations optimistic (with reconcile-on-echo) is in scope here or a
  follow-up — the snapshot-on-rejoin fix is the core correctness bug; optimism is a UX improvement.
