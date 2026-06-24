# Hat (Шляпа)

A transient party game. Teams take turns guessing player-authored entries drawn from a
shared pool, across three rounds with escalating constraints (Alias → Charades or drawing →
one-word Alias). A Game may run as an **Online game** (server-hosted, multiplayer) or a
**Local game** (client-hosted, single device).

## Language

**Domain glossary (this section):** canonical English definitions for code and architecture.
Player-facing UI strings live in `web/src/locales/` and are translated per locale (see ADR
0004); translation keys should mirror the terms below.

**Game**:
A single transient play session progressing through **Stages**: **Configuration** (lobby:
join, nicknames, teams, settings) → **Submission** (roster locked, every Player writes
their entries) → **Play** (three Rounds) → **Finished**. The same domain either way; see
**Online game** and **Local game** for where state lives.
_Avoid_: room, session, match

**Online game**:
A Game whose state lives in server memory, identified by a join code, synced to clients
over WebSocket. Supports remote Players and reconnection.
_Avoid_: multiplayer game, networked game

**Local game**:
A Game whose state lives entirely on one client. No join code, no server registry, no
remote Players. All Players are local seats on that device; **Handoff** and **Active
Player** govern author-private and Describer-private views. Persisted in client storage for
resume until **Finished** or abandon.
_Avoid_: offline game, solo mode, single-player

**Join code**:
A short, human-shareable code (5 characters, ambiguity-free alphabet) that identifies an
**Online game** so a second Player can join by typing it or following a link that embeds it.
Distinct from the Game's opaque internal id used on the wire (`?game=<id>`). A **Local game**
has none.
_Avoid_: room code, PIN, game id

**Stage**:
A lifecycle phase of a Game: Configuration → Submission → Play → Finished. Distinct from
**Round** (one Hat pass within Play) and **Turn** (one team's timed window within a Round).
_Avoid_: phase (when meaning lifecycle)

**Entry**:
A single item authored by a Player during Submission (a name, character, or phrase —
anything). Each Player writes N of them, where N is a Game setting.
_Avoid_: word, card, name, character

**Hat**:
The shared, anonymized pool of all Entries, drawn from during Play. Sealed when the Host
starts Play, containing whatever Entries exist at that moment (a Player may contribute
fewer than N, or zero, if the Host starts early). Refilled with the same Entries at the
start of each new Round.
_Avoid_: bag, pool, deck

**Round**:
One full pass through the Hat under a single rule set. A Game has three Rounds over the
same Entries: 1) Alias (describe with words, not the Entry itself), 2) Charades (act it
out) or drawing (skribbl-style shared canvas), 3) one-word Alias (alias mode, a single
word only). A Round ends when the Hat is empty. Rounds occur only during the Play Stage.
_Avoid_: cycle, phase

**Turn**:
A single team's timed window (default 60s, configurable) to guess as many Entries as
possible. Teams take Turns in round-robin order. When the timer expires, the in-hand
Entry returns to the Hat (no steal) and the Turn passes to the next team.
_Avoid_: go (do not call a Turn a "round" — that term is reserved for **Round**)

**Describer**:
The one Player on the active team who conveys Entries to teammates during a Turn,
following the current Round's rule. The role rotates through the team across Turns.
The active team's other members are the guessers; other teams watch.
_Avoid_: clue-giver, actor

**Score**:
A Team's running count of correctly guessed Entries (1 point each), accumulated across
all three Rounds. The winner is the Team with the highest cumulative Score; the final
scoreboard also shows each Team's per-Round subtotals.
_Avoid_: points, tally

**Host**:
The Player who created the Game. The sole authority to change settings, assign teams,
and start/advance play. In an **Online game**, if the Host disconnects past the grace
window, the role passes automatically to another Player. On a **Shared device** or in a
**Local game**, Host authority is exercised at the client level — Host commands are
accepted regardless of which seated Player is Active.
_Avoid_: admin, owner, moderator

**Player**:
A participant seat in a Game, identified by a nickname. Belongs to one Team. May be
absent (disconnected) or present via a client; several Players may share one client
(see **Handoff**).
_Avoid_: user, client, connection

**Handoff**:
The switch from one seated Player to another as the physical device is passed. Required in
a **Local game** and on a **Shared device** whenever author-private or Describer-private
data exists. Happens only at neutral screens (e.g. the ready splash before a Turn), never
mid-Turn. Not used during **Configuration** of a **Local game** — the Host sets up the
full roster from one screen.
_Avoid_: pass, swap

**Active Player**:
The one Player a device is currently acting as during a **Handoff** sequence. Only the
Active Player's scoped view and commands apply until the next Handoff.
_Avoid_: current user, selected player

**Shared device**:
One client acting for multiple seated Players via Handoff. New seats are added only
during Configuration; after roster lock the device only switches among Players already
seated on it. A Player may be bound to at most one client at a time. Host authority
(see **Host**) is client-scoped when the Host seat is on that client; all other
commands are scoped to the **Active Player**.
_Avoid_: kiosk, hot seat, pass-around mode

**Team**:
A named group of at least two Players that takes turns and accumulates a score.
A Game has two or more Teams. Players self-pick their Team; the Host may reassign anyone.
_Avoid_: group, side
