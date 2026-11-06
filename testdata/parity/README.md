# Cross-engine parity fixtures (issue 86)

Two rule engines implement the same game (ADR 0006): **Go** for Online games
(the rules in `server/domain/`, driven by the command methods in `server/registry/`) and **TypeScript** for
Local games (`web/src/local/engine/`). The logic is mirrored by hand with "keep in sync"
headers, but nothing used to assert the two engines actually *agree*. These fixtures do.

## Layout

- `scripts/<name>.json` — a golden gameplay script: fixed roster, teams/format, settings,
  submitted entries, a pinned rotation permutation, and an ordered command sequence with
  explicit timestamps.
- `expectations/<name>.json` — the single expected outcome for that script, **consumed by
  both suites**. If the engines diverge, whichever side drifted fails against this file.

Both replay suites load the same two files:

- Go: `server/registry/parity_test.go` drives the online engine (`Registry`).
- Vitest: `web/src/local/parity.test.ts` drives the local engine (`dispatch`).

## Determinism seams

The engines are made deterministic through their existing injected seams (no production
behavior changes):

- **Rotation order** (ADR 0015): pinned by `rotationPermutation` (`identity`, `reverse`, or
  `swapFirstTwo`). Go injects `Registry.orderShuffle`; TS passes the `ShuffleFn` into
  `dispatch`. `identity` keeps Team 1 / Player 1 first.
- **Hat draw order**: pinned to submission order. Go injects an identity `Registry.shuffle`;
  the TS suite mocks `engine/util.shuffle` to identity (the TS hat shuffle is otherwise the
  global `Math.random` one — test-only pinning, engine untouched).
- **Clock** (ADR 0002 / 0006): every command carries an absolute `at` timestamp in
  milliseconds. Go advances `Registry.now`; TS passes `now` to `dispatch`. Timestamps are
  offsets from a fixed base (`t0`) chosen per script; the base is irrelevant to outcomes,
  only the deltas matter.

## Script schema

```jsonc
{
  "description": "human-readable summary",
  "playFormat": "teams" | "freeForAll",
  "penaltyMode": "easy" | "hard",
  "round2Mode": "charades" | "drawing",   // optional, default "charades"
  "turnDurationsSec": [60, 60, 60],     // one Turn length per Round (issue 85)
  "players": ["Host", "Bea", "Cy", "Dee"],   // first player is the Host
  "teams": { "Team 1": ["Host", "Bea"], "Team 2": ["Cy", "Dee"] },  // omit for freeForAll
  "entries": [ { "by": "Host", "text": "Marie Curie" }, ... ],
  "rotationPermutation": "identity",
  "commands": [
    { "at": 1000, "do": "startTurn" },
    { "at": 3000, "do": "gotIt", "guesser": "Bea" },   // guesser required in FFA, ignored in teams
    { "at": 5000, "do": "penalty" },
    { "at": 61000, "do": "timeout" },
    { "at": 61001, "do": "gotIt", "expectError": "TURN_NOT_ACTIVE" },
    { "do": "revise", "rows": [ { "entry": "Delta", "outcome": "got", "guesser": "Bea" } ] },
    { "do": "confirmRecap" },
    { "at": 90000, "do": "advanceIntermission" },       // scoreboard pause -> next round
    { "do": "startNextRound" }                          // skip the intermission instead
  ]
}
```

Command `do` verbs (both drivers understand all of them):

| verb | effect |
|------|--------|
| `startTurn` | active describer starts the Turn (deadline = `at` + the current Round's `turnDurationsSec`, or the carried leftover) |
| `gotIt` | credit the in-hand Entry as guessed (`guesser` = nickname, FFA only) |
| `penalty` | Describer discards the in-hand Entry (Easy) / penalizes it (Hard) |
| `timeout` | advance the clock past the deadline so the Turn expires into recap |
| `revise` | apply recap-log revisions (`rows`: `entry` text, `outcome`, optional `guesser`) |
| `confirmRecap` | Describer confirms the recap; rotation/round advances |
| `advanceIntermission` | lapse the scoreboard intermission so the next Round auto-starts |
| `startNextRound` | skip the intermission and start the next Round immediately |

Optional `expectError` on a command asserts that the verb is rejected with that code (used for post-deadline live scoring) and leaves state unchanged.

## Expectation schema

Outcomes are keyed by **logical** identifiers (never engine-minted IDs): units by Team name
(teams) or player nickname (FFA), entries by text, players by nickname.

```jsonc
{
  "stage": "play" | "finished",
  "round": 2,
  "phase": "awaitingStart" | "inProgress" | "recap" | "",
  "describer": "Cy",              // nickname of the current Describer ("" if none/finished)
  "carryRemainingMs": 0,
  "scores": { "Team 1": 3, "Team 2": 1 },
  "roundScores": [ { "Team 1": 2, "Team 2": 0 }, ... ],
  "hat": ["Bravo", "Delta"],       // remaining Hat entry texts, sorted
  "penaltyHold": [],               // Hard-mode held entry texts, sorted
  "callouts": [                    // present only for finished-game scripts
    { "code": "bestDescriber", "subjects": ["Host"], "value": 3, "valueFormat": "count" }
  ]
}
```

`callouts` subjects are nicknames for player-kind callouts and entry text for entry-kind
callouts. Drawing-only callouts (Picasso, Masterpiece) have no TS mirror, so parity scripts
use `round2Mode: "charades"` and never exercise them.

## Regenerating / extending

1. Add a `scripts/<name>.json`.
2. Regenerate the expectation from the online engine (treated as the authority):
   `HAT_PARITY_UPDATE=1 go test ./server/registry -run TestParity`
   This writes `expectations/<name>.json`. Review the diff for correctness before committing.
3. Run both suites to confirm the local engine agrees:
   `go test ./server/registry -run TestParity && (cd web && npx vitest run parity)`.
4. A deliberate scoring change now means editing **one** expectation file, not two suites.

## Out of scope

Online-only concerns are intentionally excluded (ADR 0006): rejoin/reconnect, host transfer,
server reapers, and the recap auto-confirm deadline. Drawing telemetry (Round-2 canvas) is
online-only and not modeled here. Secret Entry text lives only in `testdata/`, never in a
simulated broadcast payload (ADR 0002 / 0012).
