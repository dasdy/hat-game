# 03 — Teams & host controls in the lobby

## What to build

Turn the flat roster into Teams during the Configuration stage. The Host sets the number of
Teams (default 2). The lobby shows a column per Team; Players self-pick which Team to join,
and the Host can override — reassign any Player, rename Teams, and add or remove Teams.

Starting the next stage is blocked until every Team has at least 2 Players. Team membership
changes propagate to all clients as scoped events.

The demoable behavior: Players move themselves between Team columns, the Host drags someone
to another Team, and the start control stays disabled with a clear reason until every Team
has ≥ 2 Players.

## Acceptance criteria

- [x] Host can set the Team count (within bounds — full configurability lands in issue 08; default 2 here)
- [x] Players can self-pick a Team; changes appear live for all clients
- [x] Host can reassign any Player, rename a Team, and add/remove Teams
- [x] Advancing past Configuration is blocked until every Team has ≥ 2 Players, with the reason surfaced in the UI
- [x] Only the Host can perform Host-only actions; non-Hosts cannot
- [x] Tests cover Team assignment, the ≥2-per-Team start guard, and Host-only authorization

## Blocked by

- 01 — Create & join a game (walking skeleton)
