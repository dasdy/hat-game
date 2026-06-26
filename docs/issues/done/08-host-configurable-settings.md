# 08 — Host-configurable settings

## What to build

Make the Game's knobs Host-configurable in the lobby, replacing the hardcoded defaults that
earlier slices ran on. Settings are set during Configuration and frozen when the roster
locks (issue 04).

| Setting             | Range                | Default |
| ------------------- | -------------------- | ------- |
| Entries per player (N) | 3–10              | 5       |
| Turn length         | 30–120s (15s steps)  | 60      |
| Team count          | 2–6                  | 2       |

The 3-Round structure is fixed and not configurable. **Round 2 mode** (Charades vs
Drawing) is added in issue 11. Settings changes propagate to all clients as scoped events
and are validated server-side against the bounds. Submission
(issue 04) reads N, and the play loop (issue 05) reads the Turn length, picking up the
configured values instead of defaults.

The demoable behavior: the Host raises N to 8 and Turn length to 90s; Submission then asks
each Player for 8 Entries and Turns run for 90 seconds.

## Acceptance criteria

- [x] Host can set N, Turn length, and Team count in the lobby within the stated bounds; defaults match the table
- [x] Out-of-bounds values are rejected server-side
- [x] Settings are frozen when the roster locks and cannot change during Submission or Play
- [x] Submission honors the configured N and the play loop honors the configured Turn length
- [x] Settings changes propagate live to all clients
- [x] Tests cover bounds validation, freeze-on-lock, and that downstream stages consume the configured values

## Blocked by

- 03 — Teams & host controls in the lobby
