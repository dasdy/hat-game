# Hat (Шляпа)

A transient party game. Teams take turns guessing player-authored entries drawn from a
shared pool, across three rounds with escalating constraints: Alias, then Charades or
drawing, then one-word Alias. A Game may run as an **Online game** (server-hosted,
multiplayer) or a **Local game** (client-hosted, single device).

## Language

This section is the domain glossary, the canonical English definitions for code and
architecture. Player-facing UI strings live in `web/src/locales/` and are translated per
locale (see ADR 0004); translation keys should mirror the terms below.

**Game**:
A single transient play session progressing through Stages: Configuration (lobby: join,
nicknames, teams, settings), Submission (roster locked, every Player writes their entries),
Play (three Rounds), Finished. The domain is the same either way; see **Online game** and
**Local game** for where state lives.
_Avoid_: room, session, match

**Online game**:
A Game whose state lives in server memory, identified by a join code, synced to clients
over WebSocket. Supports remote Players and reconnection.
_Avoid_: multiplayer game, networked game

**Local game**:
A Game whose state lives entirely on one client. No join code, no server registry, no
remote Players. All Players are local seats on that device, and **Handoff** and **Active
Player** govern author-private and Describer-private views. Persisted in client storage for
resume until Finished or abandon. Round 2 Drawing is host-configurable on the same device.
_Avoid_: offline game, solo mode, single-player

**Join code**:
A short, human-shareable code (6 characters, ambiguity-free alphabet) that identifies an
Online game so a second Player can join by typing it or following a link that embeds it.
Distinct from the Game's opaque internal id used on the wire (`?game=<id>`). A Local game
has none.
_Avoid_: room code, PIN, game id

**Stage**:
A lifecycle phase of a Game: Configuration, Submission, Play, Finished. Distinct from
**Round** (one Hat pass within Play) and **Turn** (one team's timed window within a Round).
_Avoid_: phase (when meaning lifecycle)

**Rematch**:
The Host's action on a Finished Game that sends it back to Configuration with the same join
code, Players, Teams and settings, and with no Entries, Scores or stats. The group writes fresh
Entries and plays again. The only way a Stage moves backwards (ADR 0020).
_Avoid_: restart, replay, new game (a new Game has a new join code)

**Entry**:
A single item authored by a Player during Submission: a name, a character, a phrase,
anything. Each Player writes N of them, where N is a Game setting.
_Avoid_: word, card, name, character

**Hat**:
The shared, anonymized pool of all Entries, drawn from during Play. Sealed when the Host
starts Play, containing whatever Entries exist at that moment (a Player may contribute
fewer than N, or zero, if the Host starts early). Refilled with the same Entries at the
start of each new Round. In Hard **Penalty mode**, Entries penalized during a Turn sit in
**Penalty hold** outside the Hat until that Turn closes, then re-enter unrestricted and are
reshuffled (ADR 0018). In Easy mode (the default, ADR 0014) a discarded Entry returns to the
Hat at once.
_Avoid_: bag, pool, deck

**Round**:
One full pass through the Hat under a single rule set. A Game has three Rounds over the
same Entries: 1) Alias (describe with words, not the Entry itself), 2) Charades (act it
out) or drawing (skribbl-style shared canvas), 3) one-word Alias (alias mode, a single
word only). A Round ends when the Hat is empty. Rounds occur only during the Play Stage.
When the active **Rotation unit** empties the Hat mid-Turn on a non-final Round, the Round
ends and the same unit keeps describing into the next Round with only the time it had left.
The clock is continuous across the boundary, with no reset to a full Turn (issue 75, ADR
0016). A Round that instead ends by timeout (the last in-hand Entry credited in recap after
the clock expired) has no leftover time and opens a scoreboard intermission for the next
unit, the older behavior. Emptying the Hat on the final Round finishes the Game.
_Avoid_: cycle, phase

**Turn**:
A timed window (default 60s, configurable) to guess as many Entries as possible. In the
**Teams** Play format, each Turn belongs to one Team, and Teams take Turns in round-robin
order. In **Free-for-all**, each Turn belongs to one Player as Describer, and Players take
Turns in round-robin order. The round-robin order is shuffled once at Play start and then
stays stable for the Game (issue 71, ADR 0015). The Describer taps Got it to score an Entry,
or the Penalty / Discard action to set an Entry aside. What that action does depends on the
**Penalty mode** (ADR 0014): Easy, the default, returns the Entry to the Hat with no
deduction, while Hard applies −1 and a **Penalty hold**. When the timer expires the Turn ends
with no steal, but the final in-hand Entry's outcome stays recordable (issue 68). It appears
in the **Turn recap** as an editable `missed` row: left as is, it returns to the Hat on recap
confirm; or the Describer can mark it Got it if the Guessers called it out right as the clock
hit zero. That buys no extra guessing time, because the server clock still owns Turn end.
After the Turn ends, a Turn recap lets the Describer confirm or correct outcomes before the
next Turn starts, in both Online and Local games (ADR 0010). Online auto-confirms a stuck
recap on a server timeout; Local has no per-recap timeout, because the client owns the clock.
_Avoid_: go. Do not call a Turn a "round"; that term is reserved for **Round**.

**Rotation unit**:
The entity that owns a Turn slot in round-robin order during Play. In **Teams**, each
rotation unit is a Team, identified by Team ID. In **Free-for-all**, each rotation unit is a
Player, identified by Player ID. Server code stores the order in `TeamOrder` and keys
`Scores` and `TeamTurns` by unit ID, legacy field names from before Free-for-all (ADR 0008);
new code and docs should say "rotation unit" when the format may be either Teams or
Free-for-all. The order is shuffled once at Play start and then frozen for the whole Game
(issue 71, ADR 0015). It is stable but shuffled, no longer deterministic Team 1 / Player 1
first.
_Avoid_: active team (when the format may be Free-for-all)

**Describer**:
The one Player who conveys Entries during a Turn, following the current Round's rule.
In the **Teams** Play format, the Describer is on the active Team. The role rotates through
that Team across Turns in a per-Team order that is shuffled once at Play start and frozen
for the Game (issue 71, ADR 0015), so it is no longer the first-joined seat first; the active
Team's other members guess and other Teams watch. In **Free-for-all**, the active Player is
the Describer and every other Player guesses. On Got it there, the Describer credits one
**Guesser** who guessed correctly and receives +2 Score. Teams needs no such credit, because
the whole active Team scores.
_Avoid_: clue-giver, actor

**Guesser**:
A Player who tries to identify the current Entry during a Turn. In **Teams**, only
non-Describer members of the active Team are Guessers, and other Teams watch. In
**Free-for-all**, every non-Describer is a Guesser. In Free-for-all only, the Describer
credits one Guesser on Got it, and the credited Guesser receives +1 Score.
_Avoid_: watcher (in Free-for-all there are no watchers)

**Score**:
The running count of correctly guessed Entries, accumulated across all three Rounds,
minus **Penalty** deductions. In the **Teams** Play format, each Team has a Score: +1 per
guessed Entry to the active Team, −1 per Penalty. The winner is the Team with the highest
cumulative Score, with per-Round subtotals per Team. In **Free-for-all**, each Player has a
Score. On Got it the active Describer names which Guesser was correct, the Describer receives
+2, and the credited Guesser receives +1, so three points are awarded per Entry; the
Describer bonus keeps two-Player games from ending in a perpetual tie. On Penalty the active
Describer receives −1. The winner is the Player with the highest cumulative Score, with
per-Round subtotals per Player. Ties are shown as co-winners.
_Avoid_: points, tally

**Host**:
The Player who created the Game. The sole authority to change settings, assign teams,
and start or advance play. In an Online game, if the Host disconnects past the **Grace
window**, the role passes automatically to another Player. On a **Shared device** or in a
**Local game**, Host authority is exercised at the client level: Host commands are
accepted regardless of which seated Player is Active.
_Avoid_: admin, owner, moderator

**Player**:
A participant seat in a Game, identified by a nickname. In the **Teams** Play format,
belongs to one Team. In **Free-for-all**, has no Team. May be absent (disconnected)
or present via a client; several Players may share one client (see **Handoff**).
_Avoid_: user, client, connection

**Rejoin token**:
A secret credential bound to one Player seat in an Online game. Presenting it restores that
same seat after a disconnect or refresh, in any Stage. It is distinct from the **Join code**,
which names the Game, and from the **Client key**, which dedupes a browser before a token
exists.
_Avoid_: session token, auth token, cookie

**Client key**:
A per-browser identifier for one Online game, minted before the first join. When no **Rejoin
token** matches, a join that presents the same Client key reclaims the seat that browser
already created rather than minting a duplicate.
_Avoid_: device id, browser id, fingerprint

**Grace window**:
The short interval after an Online seat disconnects during which the seat is held and the
Host role is not yet transferred. A Host who reconnects inside it keeps the role. After it
lapses, the role passes to another connected Player.
_Avoid_: reconnect timeout, disconnect delay, host timeout

**Handoff**:
The switch from one seated Player to another as the physical device is passed. Required in
a **Local game** and on a **Shared device** whenever author-private or Describer-private
data exists. Happens only at neutral screens, such as the ready splash before a Turn, and
never mid-Turn. Not used during Configuration of a Local game, where the Host sets up the
full roster from one screen.
_Avoid_: pass, swap

**Active Player**:
The one Player a device is currently acting as during a **Handoff** sequence. Only the
Active Player's scoped view and commands apply until the next Handoff.
_Avoid_: current user, selected player

**Shared device**:
One client acting for multiple seated Players via **Handoff**. New seats are added only
during Configuration; after roster lock the device only switches among Players already
seated on it. A Player may be bound to at most one client at a time. Host authority
(see **Host**) is client-scoped when the Host seat is on that client, and all other
commands are scoped to the **Active Player**.
_Avoid_: kiosk, hot seat, pass-around mode

**Play format**:
How Players are grouped and scored during Play. The Host picks during Configuration, in an
Online game or a Local game, and the choice freezes when the roster locks. The Host may
switch freely until lock, with confirmation when the change would discard incompatible state
such as team assignments. **Teams**, the default: Players belong to Teams of at least two,
only the active Team's non-Describer members guess, and other Teams watch. **Free-for-all**:
each Player competes individually, and every non-Describer guesses during a Turn.
_Avoid_: game mode, ruleset

**Team**:
A named group of at least two Players that takes turns and accumulates a score.
Applies only in the **Teams** Play format. A Game has two or more Teams. Players
self-pick their Team; the Host may reassign anyone, one at a time or in bulk from
the **Bench**.
_Avoid_: group, side

**Bench**:
The pool of Players with no Team, shown above the Team columns during Configuration in the
**Teams** Play format. A Player leaves the Bench by self-picking a Team or by the Host assigning
one; the roster cannot lock while anyone is still on it. The Host has two bulk controls over the
whole roster: **Shuffle players** deals every Player — Benched or already seated — round-robin
onto shuffled Teams, and clearing the assignments returns everyone to the Bench. In
**Free-for-all** the same box holds the flat roster instead and no Player is Benched.
_Avoid_: waiting room, unassigned list, sidelines

**Free-for-all**:
A **Play format** where each Player competes individually, with no Team assignment in the
lobby. Turns still rotate one Describer at a time, and every other Player is a guesser,
including during Drawing Rounds, where all non-Describers shout verbal guesses at the shared
canvas. A Game may start with as few as two Players.
_Avoid_: solo mode, every-player-for-themselves, battle royale

**Penalty**:
A Describer marks the in-hand Entry as a rule-break during an active Turn. What follows
depends on the Game's **Penalty mode** (ADR 0014, amends 0009), a Host setting frozen at
roster lock. In Easy, the default, it is a frictionless Discard: 0 Score, and the Entry
returns to the Hat at once, redrawable this Turn, with no **Penalty hold**. In Hard, the
active scoring unit loses 1 Score and the Entry moves to Penalty hold outside the Hat until
the Turn closes, then re-enters the Hat unrestricted (ADR 0009, ADR 0018). Honor-system only
(ADR 0003): the Describer decides, and the app does not detect violations.
_Avoid_: fail, foul, skip

**Penalty mode**:
A Host setting (ADR 0014) fixing what a **Penalty** does, frozen at roster lock. Easy, the
default, applies no deduction and no hold: the Entry goes straight back into the Hat,
redrawable this Turn, and the button reads Discard. Hard applies the ADR 0009 rules, −1 and a
**Penalty hold**, with the Entry returning unrestricted (ADR 0018).
_Avoid_: penalty setting, difficulty

**Penalty hold** (Hard penalty mode only):
Entries removed from the Hat after a **Penalty** during a Turn in Hard mode. Not drawable
while held. When the Turn closes, held Entries merge back into the Hat and are reshuffled.
Easy mode has no Penalty hold, because a discarded Entry is already back in the Hat.
_Avoid_: penalty pile, sideline

**Turn recap** (both Online and Local games):
The post-Turn review phase after the clock expires or the Hat empties mid-Turn. The
Describer sees every Entry from that Turn, including the final in-hand Entry at timeout,
which appears as an editable **missed** row (issue 68). The Describer may correct outcomes
(success, Penalty, **No Points**, missed) and, in Free-for-all, the credited Guesser, before
confirming and passing play to the next Turn. **missed** is only ever auto-assigned to the
timed-out Entry, never a correction the Describer picks. Other Players see the aggregate turn
score only, because Entry text stays Describer-private (ADR 0010, ADR 0002). Online
auto-confirms a stuck recap on a server timeout; Local has no per-recap deadline, because the
client owns the clock (ADR 0006).
_Avoid_: turn summary, debrief

**No Points** (the `neutral` outcome, issue 67):
A recap correction meaning an Entry had no result: 0 Score, 0 Penalty, and the Entry
re-enters the Hat. The Describer's clean undo for a misclicked Got it or Penalty, reversing
the award or the −1. It is the deliberate twin of _missed_, but chosen in recap rather than
auto-assigned at timeout (ADR 0010). `missed` is never a revision target, while success,
Penalty, and No Points are interchangeable.
_Avoid_: neutral (player-facing), skip, void, no result

## Ukrainian glossary (українська)

Canonical Ukrainian for player-facing terms, governing `web/src/locales/uk/`. One word per
concept across all strings, production and toybox alike. The English terms above are the
source of truth; this section maps each to its Ukrainian rendering and lists the variants to
avoid. Pin terms here before translating new copy so the language never drifts.

**Register:** address a single Player informally with **ти**, for party-game warmth («Твій
хід», «Кидай слова в шляпу», «Малюй»). Address the whole group with plural **ви**
(«Відгадуйте за команду»). The plural-ви form is also the default for any text not aimed at
one named Player. Never mix registers within a single screen's address to one Player.

**Alias → «Еліас»**: the game's name and its Round 1 / Round 3 mode. Transcribe the brand
one way, always.
_Уникати_: Алаяс, Елайас, Аліас, Alias.

**Round → «Раунд»**: a naturalized borrowing, kept for familiarity. We are pragmatic about
settled anglicisms.
_Уникати_: Коло, Тур, Цикл.

**Turn → «хід»**: one Player's or Team's timed window.
_Уникати_: раунд (reserved for **Раунд**), підхід, спроба.

**Entry → «слово»**: the player-authored item, even when it is a phrase or name, kept
friendly to match «Кидайте слова в шляпу». Accepts mild imprecision for warmth.
_Уникати_: запис, картка, фант, елемент.

**Hat → «Шляпа»**: the game title and the shared pool of Entries.
_Уникати_: капелюх, мішок, банк.

**Host → «Організатор»**: the Player with lobby authority (settings, teams, start).
_Уникати_: Хост, Ведучий (that is the **Describer**), Господар, Адмін.

**Describer → «Ведучий»**: the per-Turn clue-giver. Distinct from the **Організатор**.
_Уникати_: Описувач, Пояснювач, Ведучий гри (ambiguous with Host).

**Guesser → «Відгадувач»** (noun); imperative «Відгадуй» / «Відгадуйте». The Player or
Players trying to identify the Entry.
_Уникати_: вгадувач, угадувач.

**Mode labels** are a parallel set of nouns. Round 1 → «Еліас»; Round 3 → «Еліас одним
словом»; Round 2 Charades → «Шаради»; Round 2 Drawing → «Малюнок», the noun, matching
Еліас and Шаради. The verb stays «Малюй» / «Малюйте».
_Уникати_: Малювання (as the mode label), Скрібл, Scribble.

**Got it → «Вгадано!»**: impersonal, so the shared button dodges the ти/ви split.
_Уникати_: Вгадали, Вгадав.

**Score → «рахунок»**: the running total. A single point is a **«бал»** («+1 бал», «Бали
не втрачено»).
_Уникати_: очки, лік.

**Penalty → «Штраф»**: the Describer-marked rule-break, and its Hard-mode button («⚑ Штраф
−1»). The **Штраф** noun stays reserved for Hard mode; the Easy action is **Пропустити**,
below.
_Уникати_: Фол, Порушення (as a noun), Пропуск.

**Discard → «Пропустити»** (the Easy penalty-mode action, ADR 0014): set an Entry aside
frictionlessly, for 0 Score, straight back into the Hat, redrawable this хід. The button reads
«Пропустити»; the running tally and recap read «пропущено». Distinct from **Штраф** (Hard
mode) and from the avoided noun **Пропуск**.
_Уникати_: Скинути, Викинути, Пропуск (as a noun).

**Penalty mode → «Штрафи»** (lobby setting, ADR 0014): Easy → «Легкий», Hard → «Жорсткий».
_Уникати_: складність, режим штрафів.

**No Points → «Нічого»** (the `neutral` recap outcome): the Entry had no result, for 0 Score
and 0 Penalty, back in the Hat.
_Уникати_: Нейтрально, Пусто, Скасувати.

**Rematch → «Реванш»**: the Host's play-again action on the Finished screen.
_Уникати_: Рестарт, Ще раз, Нова гра.

**Team → «Команда»**.
_Уникати_: група, сторона.

**Free-for-all → «Кожен за себе»**: the Play format with no Teams.
_Уникати_: соло, батл-рояль, кожен сам за себе.

**Play format → «Формат гри»**.
_Уникати_: режим гри, режим.

**Handoff → «Передача»** (пристрою): passing the device between seated Players.
_Уникати_: передавання, свап.

**Turn recap → «Підсумок ходу»**: the post-Turn review.
_Уникати_: підсумок раунду, дебрифінг.
