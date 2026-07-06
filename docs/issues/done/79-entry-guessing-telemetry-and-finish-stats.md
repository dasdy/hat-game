# 79 — Per-Entry guessing telemetry and fun stats on the Finished screen

## Context

The Finished screen currently shows Scores and per-Round subtotals, but the Game generates a
lot of texture along the way — some Entries get guessed instantly, others bounce around the
Hat for three Rounds. None of that is captured. If the engines recorded, per Entry, how long
and how many draws it took to guess, the Finished screen could show fun end-of-game stats:
fastest and slowest guess, Entries that took the longest on average, the Entry that was
re-drawn most, Entries never guessed by the end of a Round, and so on.

This is a lightweight, honor-system-adjacent bit of fun — it does not affect scoring or the
rules. It only needs the engines to keep a per-Entry timing/attempt tally and expose an
aggregate at the Finished Stage. The Finished-screen stats/awards surface and dev-mode demo
that these callouts render into are built first in [80](80-finished-screen-stats-surface-and-player-awards.md);
this slice contributes Entry-timing widgets into that surface.

## Problem

Neither the Go (Online) nor the TypeScript (Local) engine records anything about *how* an
Entry was guessed — only the resulting Score. There is nowhere to hang "this word took 45s
across two draws" or "nobody got this in Round 2." The data is thrown away as each Turn
advances.

## Design notes / constraints

- **What we measure.** For each Entry, per draw: the interval it spent **in-hand** (from being
  drawn to the Describer marking **Got it** / **Penalty**, or the Turn timer expiring and
  returning it to the Hat — there is *no* skip or dismiss action, CLAUDE.md). Aggregate per
  Entry across draws: total time-to-guess, number of draws (attempts) before it was guessed,
  and whether it was still unguessed when each Round's Hat emptied.
- **Same Entry recurs.** Each Entry passes through the Hat in all three Rounds and may be
  re-drawn several times within a Round (returned on timeout, or re-entered from **Penalty
  hold** after the Turn closes). Decide and document whether stats are per-(Entry, Round) or
  per-Entry cumulative — likely surface both (e.g. "longest average across Rounds" vs "single
  slowest guess"). The Penalty hold interval (Entry sitting out until the Turn closes) is *not*
  in-hand time and must not be counted.
- **Clock owner measures.** Online: the **server owns the clock** (ADR 0002) — timing must be
  computed server-side from its authoritative timestamps, never from client wall-clocks. Local:
  the **client engine owns the clock** (ADR 0006) — it measures. Do not try to unify on a
  client timer for Online games.
- **Turn recap makes outcomes provisional.** Online, live **Got it** / **Penalty** are
  provisional until the Describer confirms the **Turn recap** (ADR 0010); an Entry can be
  flipped success↔missed↔penalty during recap. The telemetry that reaches the Finished screen
  must reflect the **confirmed** recap outcomes, not the live provisional ones. (Implementation
  note: since issue 76 the Local engine also runs the Turn recap, so the fold happens at the
  confirm seam in **both** engines — reading the final post-revision log is what makes a recap
  correction update the tallies for free.)
- **Secrecy (ADR 0002, 0012).** Timing/attempt counters may be tracked mid-game, but Entry
  **text** stays Describer-private / Secret Entry until the normal reveal. Stats keyed to Entry
  text are only assembled and shown at the **Finished** Stage, when the Game is over and all
  Entries are effectively revealed. Never broadcast per-Entry text mid-game and never log it.
- **Anonymity of authorship.** The Hat is anonymized; stats should be about Entries and the
  Play, not "whose word was hardest" unless we deliberately decide that's desirable. Default to
  not attributing Entries to their authors.

## Acceptance criteria

- [x] Both engines record, per Entry, the in-hand time and draw count needed to guess it, plus
      whether it was unguessed at each Round's end — measured by the clock owner (server for
      Online, client for Local)
- [x] Penalty hold time and inter-draw time in the Hat are excluded; only in-hand intervals
      count toward time-to-guess
- [x] Online telemetry reflects **confirmed Turn-recap outcomes**, not live provisional ones;
      a recap correction updates the tallies accordingly
- [x] An aggregate stats payload is available at the **Finished** Stage and is consistent
      between Online and Local games where the data applies; it feeds into the stats payload /
      surface established by [80](80-finished-screen-stats-surface-and-player-awards.md)
- [x] Entry-timing widgets render into the [80](80-finished-screen-stats-surface-and-player-awards.md)
      Finished-screen stats surface — candidates to choose from: fastest guess, slowest guess,
      Entry with the highest average time-to-guess across Rounds, most re-drawn Entry (most
      attempts), Entries never guessed in a given Round. Keep it playful and uncluttered; final
      stat set is a design call within this slice
- [x] The [80](80-finished-screen-stats-surface-and-player-awards.md) dev-mode demo is extended
      to include representative Entry-timing stats so the widgets can be previewed without
      playing a full Game
- [x] No Secret Entry text is broadcast or logged before the normal reveal; per-Entry stats are
      only surfaced at Finished (ADR 0002, 0012)
- [x] Counters stay correct across Penalty hold re-entry, Round refill, and empty-Hat
      mid-Turn Turn ends (CLAUDE.md round-boundary rule)
- [x] Server restart dropping the Game is acceptable (ADR 0001) — no persistence required
- [x] i18n: all stat labels are error/UI **codes** or translation keys, not hardcoded strings
      (ADR 0004); Ukrainian terms follow the CONTEXT.md glossary

## Relationships

- **Depends on [80](80-finished-screen-stats-surface-and-player-awards.md)** — that slice builds
  the Finished-screen stats/awards surface, the typed stats payload, and the dev-mode demo; this
  slice adds Entry-timing widgets into them. Do [80](80-finished-screen-stats-surface-and-player-awards.md)
  first.
- Complements the live in-Turn info work: guessed-Entry list [73](73-show-guessed-entries-during-round.md)
  and Play-state surfacing [74](74-surface-more-play-state-info.md) already reason about which
  Entries have been revealed and Hat counts — the same bookkeeping likely feeds this.
- Depends on the wire contract / local engine API in `web/src/game/protocol.ts`; the Finished
  stats payload is a new addition to that shared contract.
