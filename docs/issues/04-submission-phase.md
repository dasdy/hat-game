# 04 — Submission phase

## What to build

The phase that fills the Hat. The Host locks the roster, moving the Game from Configuration
to Submission: no new joins, Teams and settings frozen. Each Player writes their N Entries
(default 5; configurability lands in issue 08), and all clients see a live progress
indicator (e.g. "3/4 players done").

The Host starts Play at any time. Sealing the Hat uses **partial seal** (see ADR 0001 /
CONTEXT): the Hat is sealed with whatever Entries exist at that moment — a Player may have
submitted fewer than N, or zero, and still plays. No straggler is dropped and no incomplete
submission blocks the start.

The demoable behavior: roster locks, players type their Entries, progress climbs, the Host
starts early, and the Hat is sealed containing exactly the Entries submitted so far.

## Acceptance criteria

- [ ] Host locks the roster → Game enters Submission; new joins are refused and Teams/settings are frozen
- [ ] Each Player can write up to N Entries; entries are private to their author until sealed
- [ ] A live progress indicator shows how many Players have completed submission
- [ ] Host can start Play at any time; the Hat seals with whatever Entries exist (partial seal — players with fewer than N, or zero, remain in the game)
- [ ] Sealed Entries are anonymized in the Hat (no authorship leaked during Play)
- [ ] Tests cover the roster lock, partial-seal sealing, and Hat contents matching submitted Entries

## Blocked by

- 03 — Teams & host controls in the lobby
