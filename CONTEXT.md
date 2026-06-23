# Hat (Шляпа)

A transient, in-memory multiplayer web game. Teams take turns guessing player-authored
entries drawn from a shared pool, across three cycles with escalating constraints
(Alias → Charades → one-word).

## Language

**Domain glossary (this section):** canonical English definitions for code and architecture.
Player-facing UI strings live in `web/src/locales/` and are translated per locale (see ADR
0004); translation keys should mirror the terms below.

**Game**:
A single transient play session, identified by a join code, living entirely in server
memory. Progresses through stages: **Configuration** (lobby: join, nicknames, teams,
settings) → **Submission** (roster locked, every Player writes their entries) →
**Play** (the cycles) → **Finished**.
_Avoid_: room, session, match

**Entry**:
A single item authored by a Player during Submission (a name, character, or phrase —
anything). Each Player writes N of them, where N is a Game setting.
_Avoid_: word, card, name, character

**Hat**:
The shared, anonymized pool of all Entries, drawn from during Play. Sealed when the Host
starts Play, containing whatever Entries exist at that moment (a Player may contribute
fewer than N, or zero, if the Host starts early). Refilled with the same Entries at the
start of each new cycle.
_Avoid_: bag, pool, deck

**Cycle**:
One full pass through the Hat under a single rule set. A Game has three Cycles over the
same Entries: 1) Alias (describe with many words), 2) Charades (act it out), 3) one word
only. A Cycle ends when the Hat is empty.
_Avoid_: round, phase, stage

**Turn**:
A single team's timed window (default 60s, configurable) to guess as many Entries as
possible. Teams take Turns in round-robin order. When the timer expires, the in-hand
Entry returns to the Hat (no steal) and the Turn passes to the next team.
_Avoid_: round, go

**Describer**:
The one Player on the active team who conveys Entries to teammates during a Turn,
following the current Cycle's rule. The role rotates through the team across Turns.
The active team's other members are the guessers; other teams watch.
_Avoid_: clue-giver, actor

**Score**:
A Team's running count of correctly guessed Entries (1 point each), accumulated across
all three Cycles. The winner is the Team with the highest cumulative Score; the final
scoreboard also shows each Team's per-Cycle subtotals.
_Avoid_: points, tally

**Host**:
The player who created the Game. The sole authority to change settings, assign teams,
and start/advance play. If the Host leaves, the role passes automatically to another player.
_Avoid_: admin, owner, moderator

**Player**:
A connected participant in a Game, identified by a nickname. Belongs to one Team.
_Avoid_: user, client

**Team**:
A named group of at least two Players that takes turns and accumulates a score.
A Game has two or more Teams. Players self-pick their Team; the Host may reassign anyone.
_Avoid_: group, side
