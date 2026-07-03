# 66 — Submission "waiting on" lists every pending Player

## Context

During the Submission Stage the UI tells a Player who has finished that the Game is still
waiting on others. Today `web/src/game/SubmissionView.tsx` picks a single Player via
`progress.players.find(...)` and renders `flow.submission.waitingOn` with one `name`. When
several Players still owe Entries, only one name shows, so it looks like the Game is stuck on
one person and gives no sense of how many are outstanding.

## Problem

A Host (or a finished Player deciding whether to Start early) can't see the full set of
Players still writing. The single-name prompt is misleading when 2+ Players are pending.

## Acceptance criteria

- [x] When more than one Player has not finished Submission, the waiting prompt lists **all**
      of their nicknames (a list, not a single name)
- [x] Singular case still reads naturally ("Waiting on Alex") — the list collapses to one name
- [x] The rendering uses the existing per-Player Submission progress signal; no new server data
      needed if `progress.players` already carries per-Player completion
- [x] i18n: message supports both singular and list forms (server sends codes/data, client
      translates — ADR 0004); Ukrainian copy follows the CONTEXT.md register rules
- [x] Works for both Online and Local games (shared Submission UI)

## Notes

- Order the list deterministically (e.g. roster order) so it doesn't jump around on re-render.
- Keep it non-distracting when the list is long — consider "3 Players still writing" with the
  names beneath, but a plain list is acceptable for a first pass.
