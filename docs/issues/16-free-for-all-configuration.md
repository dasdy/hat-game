# 16 — Free-for-all: Configuration & lobby

## What to build

Add **Play format** as a Host-configurable lobby setting: **Teams** (default) or
**Free-for-all** (ADR 0008). The Host may switch until roster lock; switching shows a
confirmation when it would discard incompatible state (e.g. clearing team assignments when
moving **Teams → Free-for-all**, or clearing the flat roster's implicit "no teams" state when
moving **Free-for-all → Teams** with Players already seated).

When **Free-for-all** is selected, hide all Team UI — team columns, reassignment controls,
and the team-count setting from issue 08. The lobby is a flat roster. Advancing past
Configuration is blocked until at least two Players are seated, with the reason surfaced in
the UI. **Teams** keeps the existing ≥ two Players per Team guard from issue 03.

Play format propagates to all clients as scoped events and is frozen when the roster locks
(issue 04), alongside other settings. Applies to **Online games**, **Local games** (issue 14),
and **Shared device** Configuration (issue 10) — FFA lobby on a shared device skips
team-picking Handoffs.

The demoable behavior: Host toggles Free-for-all, team columns vanish, a third Player joins,
start unlocks at two Players; Host switches back to Teams after confirmation and assigns
Teams fresh.

## Acceptance criteria

- [x] Host can select Play format (**Teams** | **Free-for-all**); default is **Teams**
- [x] Switching format before roster lock shows confirmation when incompatible state would be discarded
- [x] Play format is frozen when the roster locks
- [x] **Free-for-all**: team UI and team-count setting hidden; start blocked until ≥ 2 Players with reason in UI
- [x] **Teams**: existing team assignment and ≥ 2 per Team start guard unchanged
- [x] Play format changes propagate live to all clients
- [ ] **Local game**: Host sets Play format from the single Configuration screen (issue 14)
- [x] **Shared device**: FFA Configuration needs no team-picking Handoffs
- [x] Only the Host can change Play format
- [x] Tests cover format toggle, confirmation, freeze-on-lock, FFA start guard, and Teams regression

## Blocked by

- 03 — Teams & host controls in the lobby
- 08 — Host-configurable settings

## Notes

- **Local game** acceptance criterion deferred to issue 14 (local engine not yet implemented).
  Protocol and server domain include `playFormat` so issue 14 can wire the local lobby without
  rework.
