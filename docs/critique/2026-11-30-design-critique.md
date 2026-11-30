# Design critique: every game and setup screen (2026-11-30)

Method: dual-agent `/impeccable critique`. Assessment A was the design review. Assessment B was the
`impeccable detect` scans. The two ran in isolation and were merged afterwards.

- **A** looked at all 13 `/screenshots/<id>` fixtures at 390×844 and 1280×800. It also played a
  real Local game on one phone with 4 seats: Lobby, Submission, Handoff, Play, timeout recap, emptied-Hat
  recap, Round carry-over, Round 2 Drawing, then Finished. It played a real Online game with 4 browser
  contexts: Host on desktop and 3 phone guests joining through the `?code=` link, covering awaiting Start,
  the live Turn, a 60 s timeout recap, Reconnecting and Superseded. It switched to Ukrainian mid-game and
  ran one pass with `prefers-reduced-motion`.
- **B** ran `impeccable detect` against `web/src` (221 files) and against 14 URLs at 2 viewports each.
- Not reached live, so code review only: Hard penalty mode in play, Free-for-all play, Kicked, Reaped,
  Host transfer, and the real intermission countdown (the fixture was used).
- Screenshots are in [`2026-11-30-shots/`](2026-11-30-shots/). Severity scale: **P0** blocks the task,
  **P1** major, **P2** minor, **P3** polish.

---

## Summary

**Design health: 23/40 (Acceptable).**

The Toybox language is real and it belongs to this product. Ink outlines, hard offset shadows, the
yellow Entry card and the timer ring would identify Hat from any single screen. The problem is phone
layout, where that identity breaks down. In the primary scene, a friend on a phone in a video call, the
build fails in three ways:

- Submission can't be finished on a phone.
- Fixed chrome sits on top of the play actions.
- The primary action is below the fold on most play screens.

The second theme is colour that does the wrong job. Team identity changes from screen to screen, and the
detector found 82 contrast and size warnings, most of them coming from DESIGN.md's own "dim to 55–60%"
rule.

### Priority issues

| # | Sev | Issue | Command |
|---|---|---|---|
| 1 | **P0** | Submission is unusable on phones and the Local game soft-locks | `/impeccable adapt` |
| 2 | **P1** | Phone play screens collide with fixed chrome and push the primary action below the fold | `/impeccable layout` → `adapt` |
| 3 | **P1** | Team colour isn't stable, and toy colours carry the wrong jobs | `/impeccable colorize` |
| 4 | **P1** | Muted text fails WCAG AA everywhere, because DESIGN.md's dimming rule causes it | `/impeccable audit` → `typeset` |
| 5 | **P1** | Irreversible one-tap exits mid-game (Leave, Kick) | `/impeccable harden` |
| 6 | **P1** | The recap and Turn end give no status or reassurance | `/impeccable clarify` + `animate` |

### Nielsen heuristics

| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of system status | 2 | Non-Describers in recap get no "waiting for Mara" and no auto-confirm countdown. No low-time state on the timer. The info rail says "Nothing guessed yet" next to 2 Got rows. |
| 2 | Match system / real world | 3 | Domain terms are good. Leaks: "Add seat", "Lock & start" (it opens Submission), "Time!" when the Hat emptied, and "Joining game…" shown to the Host who created it. |
| 3 | User control and freedom | 2 | Recap is editable, which is good. Leave during Play has no confirm and deletes the rejoin token. Kick has no confirm. |
| 4 | Consistency and standards | 2 | Team colours swap on Finished. The Round pill is yellow, blue or missing depending on role. Leave is green, yellow or a plain link depending on the screen. |
| 5 | Error prevention | 2 | Phone Submission soft-lock. The info trigger covers Discard. Leave and Kick are one tap. |
| 6 | Recognition over recall | 3 | Turn-length icons are unlabelled. "2·0·2" on Finished is unlabelled. The guessed list is hidden in a drawer. |
| 7 | Flexibility and efficiency | 2 | Enter and Esc work. No keys for Got it or Discard on a desktop Describer. No rematch. |
| 8 | Aesthetic and minimalist design | 3 | Strong overall. Phone Describer stacks 4 pills. The Drawing rule is stated 3 times. The phone lobby is about 1700 px tall. |
| 9 | Error recognition and recovery | 2 | Copy is warm. Red text on cream, yellow or red tint fails contrast everywhere. The fatal error screen is generic. |
| 10 | Help and documentation | 2 | Per-Round hint exists. No how-to-play for a first-timer. Easy vs Hard gets one 12 px line. |
| | **Total** | **23/40** | **Acceptable** |

### What's working

1. **The visual language is coherent and specific to Hat.** The Describer card, the timer ring and the
   Hat-count pill read across a room. The desktop Describer hierarchy is excellent.
2. **The flows match the domain.** Handoff splashes put the secret first. The recap can be corrected,
   including the missed row. The carry-over copy is clear. The Easy-mode Discard hint explains itself in
   place. The reconnect copy is warm.
3. **Inclusion has good foundations.** There is one global focus ring. The Entry-card pulse is
   motion-safe. Got it and Discard pair a glyph with the colour. The Cyrillic fallback matches the
   weights. The FFA-switch confirm is inline, not a modal.

---

## Priority issues in detail

### 1. [P0] Submission is unusable on phones; the Local game soft-locks

`SubmissionView.tsx:58` is `flex items-start gap-9` with no wrap, and the rail at `:74` is
`w-60 flex-none`. At 390 px the rail, which holds progress, **Start anyway** and **Seal hat & start**,
gets pushed off-screen, and the root scroller doesn't scroll horizontally. The Save button on the input
row is clipped too. In a one-phone Local game nobody can start Play.

- Evidence: [local Submission, all Entries in](2026-11-30-shots/local3-08-sub-done-Cy.png) (no
  start control anywhere) and [fixture](2026-11-30-shots/shots-submission-390x844-full.png).
- Fix:
  - Make it `flex-col md:flex-row`.
  - Make the rail full width and put it after the entries.
  - Use `px-4` on phone.
  - Make the Host's start action a sticky bottom bar.

### 2. [P1] Phone play screens collide with fixed chrome

Four separate collisions:

- **Hat-count pill** (`HatCountPill.tsx:16`, fixed). It overlaps the Round pill, the Describer pill, the
  recap eyebrow and the intermission eyebrow. The detector confirmed the occlusion on play-drawing at 390.
- **Game-info trigger** (`GameInfoDrawer.tsx:61`, fixed). It covers Discard on the Describer at first
  paint and covers the intermission footnote. See
  [uk Describer, 390](2026-11-30-shots/uk-play-describer-390.png).
- **Drawing Describer.** Got it sits at y≈1170 of a 1361 px page, so you scroll past a touch canvas to
  score. See [bottom of the Drawing screen](2026-11-30-shots/local7-10-drawing-bottom.png).
- **Language switcher.** It is `absolute` inside the scroller (`GameApp.tsx:191`) and overlaps the lobby
  Code pill on both phone and desktop.

Fix:

- Give play screens a real top bar holding the Hat count, the Round and the language.
- Add a bottom action dock for Got it and Discard, with the info trigger inside the dock instead of
  floating.
- On Drawing at phone width, put the actions directly under the canvas and collapse the palette into a
  popover.

### 3. [P1] Team identity isn't stable; toy colours do the wrong jobs

These break DESIGN.md's One Job rule:

- **Finished** colours by *rank*. `FinishedView.tsx:35` sorts units and `:71` uses `teamColor(index)`
  over the sorted list. So Team 2, red all night, turns blue on the podium. See
  [Finished, desktop](2026-11-30-shots/local8-06-finished-desktop.png).
- **The Running Score card** is always filled red (`RunningScoreCard.tsx:46`), so a red Team's dot
  disappears into it.
- **The Round pill** is blue for Guessers (`GuesserPlayLayout.tsx:35`) and on the Handoff
  (`HandoffSplash.tsx:25`), but yellow for Describers.
- **The Handoff avatar** is always red (`HandoffSplash.tsx:27`).
- **The drawing tool and swatch selection ring** is purple, which is a Team colour.
- **The "Team 2 scored +1" recap chip** is filled red (`TurnRecapView.tsx:329`).
- **The timer** is red, but red means rule-break or penalty.
- **The "my team" score marker** is an underline only, which signals by colour and decoration alone.

Fix:

- Give each Team its colour by roster index and use it everywhere: avatar, pill, ring and score.
- Make score cards paper with Team-coloured chips.
- Keep the Round pill yellow everywhere.
- Add a text marker such as "now playing".

### 4. [P1] Muted text fails WCAG AA across every screen

Detector: 59 low-contrast **warnings** and 45 advisories (4.4–4.48:1, just under AA), plus
14 tiny-text warnings. DESIGN.md:219, :355 and :373 tell components to dim secondary text to 55–60%
opacity, which lands at 3.2–3.9:1. This is a conflict between the design rule and AA, not a detector
error.

| Where | Ratio | Source |
|---|---|---|
| "Describe this" label on yellow | 3.5:1 | `PlayEntryCard.tsx:20` |
| Info-drawer `h3` headings | 3.3:1 | `GameInfoPanel` |
| Handoff subtitle and name line | 3.3–3.8:1 | `HandoffSplash.tsx` |
| Play helper text `max-w-[540px]` / `max-w-md` | 3.8:1 | play layouts |
| Lobby `text-sm` labels, segmented inactive labels (50%) | 3.3–3.8:1 | `LobbyHostSettings.tsx` etc. |
| Intermission subtitles | 3.2–3.8:1 | `IntermissionBoard.tsx` |
| Finished stat columns | 3.8–3.9:1 | `FinishedView.tsx` |
| **Submission row index (40%)** | **2.5:1** | `SubmissionEntries.tsx:112` |
| **Red outline text (Penalty/Discard) on white** | **3.1:1** | DESIGN.md:183 spec |
| **Join code, red on white** | ~3.05:1 | lobby header |
| **Error text, red on cream** | ~2.8:1 | `SplashView.tsx:166`, `GameRouter.tsx:130` |
| **Join code / "Couldn't send", red on yellow banner** | ~2.1:1 | `ConnectionBanner.tsx:33,46` |
| **Local error, red on red/10** | fail | `LocalGameRouter.tsx:90` |
| Finished stat blurbs, **11 px** at 55% | tiny + low | `StatCallouts.tsx:93` |
| Language switcher, neutral-500 on cream | 4.4:1 | `LanguageSwitcher.tsx` |

Fix:

- Replace opacity dimming with a solid `ink-muted` token that reaches at least 4.5:1 on cream, paper and
  yellow.
- Add a darker `red-text` token for red text, and keep toy-red for borders and shadows.
- Set an 13–14 px floor on body text.
- Update DESIGN.md's rule to match.

### 5. [P1] Irreversible one-tap exits mid-game

- **Online Leave** calls `leaveOnlineGame` (`GameApp.tsx:88`). That clears the credentials and strips the
  URL with no confirm. After roster lock that player is out for the night. On phone the link sits right
  beside the floating Game-info pill.
- **Kick** is one tap on a 26 px target with no confirm (`PlayerChip.tsx:180`).
- **Splash "Abandon and return"** is a *green* button and "Keep current game" is yellow
  (`SplashView.tsx:78–110`), so the destructive choice wears the colour for advancing.
- **The FFA-switch confirm** uses a large green "Switch" for a destructive clear, while Cancel is a tiny
  link.

Fix: add an inline confirm for Leave during Submission and Play and for Kick, using the same pattern as
the FFA callout. Give destructive confirms a red outline (Red Outline rule), and make Keep or Cancel the
green primary.

### 6. [P1] The recap and Turn end give no status or reassurance

- **Non-Describers** see a lock panel about 300 px tall with no "Waiting for {Describer} to confirm…".
  `recapDeadline` is never rendered, so the online auto-confirm comes without warning.
- **The headline** says "Time!" even when the Hat emptied (`flow.recap.time`). The recap reason should
  drive the copy, for example "Hat empty — Round 1 done!".
- **The missed row** isn't labelled "missed", although the locale key exists and is unused.
- **The Confirm button** is yellow (`TurnRecapView.tsx:134`), but every other advancing action is green.
  It also says nothing about the effect.
- **The info rail** shows "Nothing guessed yet" beside 2 Got rows. See
  [recap, desktop](2026-11-30-shots/local5-02-recap-desktop.png).
- **The timer** (`TimerDial.tsx`) has no low-time state, no end cue, no `role="timer"` and no live
  region. Timeout just swaps the screen.

Fix:

- Drive the headline from the recap reason.
- Show the confirm countdown to everyone, plus a waiting line for non-Describers.
- Make the button a green "Confirm +N for Team 2 ▶".
- Give the last 10 s a treatment that isn't colour alone: a motion-safe pulse or a weight and size step.

---

## Per-screen inventory

### Splash

[phone](2026-11-30-shots/shots-splash-390x844-full.png)

- **P2**: Two equal green primaries ("+ Create game", "Play on this device"), and no line explaining
  Online vs one phone. Make one primary and give each mode a one-line explainer.
- **P2**: The join-code placeholder "HATX7K" is bold, tracked and grey, so it reads as a pre-filled code
  (`SplashView.tsx:148–150`). Use something like "6-letter code" in a lighter weight.
- **P2**: Error line is red on cream at about 2.8:1 (`SplashView.tsx:166`).
- **P3**: Language switcher:
  - about 20 px tall
  - neutral-500, which isn't a palette colour
  - aria-label "Language" is untranslated (`LanguageSwitcher.tsx:14`)
  - Ukrainian is labelled "UA" (that's the country code; the language code is "UK")
- **P3**: The stale `tagline` key reads "A transient multiplayer party game."

### Splash, resume

[phone](2026-11-30-shots/shots-splash-resume-390x844-full.png)

- **P2**: "Start over" is yellow. Its confirm "Abandon and return" is green and "Keep current game" is
  yellow, so the destructive path gets the advance colour.
- **P3**: The resume card shows nothing about the saved game (stage, players). There is no way to Create
  or Join without abandoning it.
- **P3**: Straggler word "device." wraps alone at both widths (detector).

### Nickname

[Host](2026-11-30-shots/online-host-01-nickname.png)

- **P2**: The Host who just created the game is told "Joining game 3YNF4R" (`NicknameView.tsx:37`).
- **P3**: No visible label; there is an aria-label only. The 24-char `maxLength` isn't applied to Local
  guests, who accept 40+ characters.

### Create / join by link

- **P3**: `?code=` correctly skips the Splash, but there's no confirmation of what you're joining (for
  example "Mara's game · 3 players"). A failed resolve shows only red error text.

### Local setup (the Lobby in Local mode)

[add guest](2026-11-30-shots/local1-01-add-guest-open.png) · [FFA confirm](2026-11-30-shots/local2-05-ffa-confirm.png)

- **P1**: The Host is never asked for a name and appears as "Host HOST 👑". Every guest row also says
  "(you)", which means nothing on a shared device.
- **P2**: The add-guest placeholder says "your nickname", but it's the guest's name.
- **P2**: One action has three names: "+ guest", then "Add seat", and "Add player" elsewhere.
- **P2**: The idle hint ("Tap a player, then tap another team…") doesn't tell a one-phone Host to add
  everyone first.
- **P2**: The FFA confirm uses a big green "Switch" for a destructive clear, with a tiny Cancel link.
- **P3**: "1 in the lobby" wraps into a 3-line column under the language switcher on phone.

### Lobby (Online)

[phone](2026-11-30-shots/shots-lobby-390x844-full.png) · [Host alone](2026-11-30-shots/online-host-02-lobby-empty.png) · [uk phone](2026-11-30-shots/uk-lobby-390.png)

- **P1, phone**: Lock & start is at the bottom of a page about 1700 px tall. The header packs the title,
  a wrapping hint (6 lines in English, 9 in Ukrainian) and a giant Copy-invite button into two columns.
  Make the header full width with Code and Copy on one row, collapse the settings, and add a sticky start
  bar.
- **P2**: Empty lobby with the Host alone: no "Share this code in the call chat" empty state. Copy invite
  is a white secondary button even though it's the only useful action. The hint tells the Host to move
  players who don't exist.
- **P2**: Turn-length chips are unlabelled emoji (🗣️ ✏️ ⚡). The Round 2 icon changes between 🎭 and ✏️.
  "Edit" opens 3 sliders with 7 stops each.
- **P2**: "Lock & start ▶" opens Submission, not Play. Rename it to "Lock teams & write words ▶".
- **P2**: Join code is red on white at about 3.05:1.
- **P2**: Language switcher overlaps the Code pill.
- **P2**: Default "Team 1/Team 2" stay English in Ukrainian. The fixture also shows "Reds" coloured blue.
- **P3**: Bench buttons use the dashed putty style that DESIGN.md reserves for empty and drop slots. Kick
  is 26 px with no confirm. Segmented inactive labels are at 50% opacity.
- **Cognitive load**: The phone lobby has 5 settings, Shuffle, Bench, Add team and + guest in one scroll,
  which fails the chunking check.

### Submission

[phone fixture](2026-11-30-shots/shots-submission-390x844-full.png) · [Local, done](2026-11-30-shots/local3-08-sub-done-Cy.png)

- **P0**: Phone overflow (Priority issue 1).
- **P2**: After the last Entry the app jumps straight to the next Handoff. The writer never sees the "all
  in" state and can't fix a typo. Add "I'm done, pass it on ▶".
- **P2**: The Host's "Start anyway" is a white secondary in the rail. "Lock & start" followed by "Seal hat
  & start" puts two start moments in a row.
- **P3**:
  - The "11 chars" counters are at 40% opacity.
  - The index number sits at the end of the row and is 2.5:1.
  - Edit and remove are 26 px at 50% opacity.
  - "Nudge the host" copy shows on a Local device where the same person can seal.
  - In Ukrainian, ▶ wraps alone on "Почати все одно ▶".
  - Straggler "starts." at 390.
  - DESIGN.md says submitted rows get a yellow shadow, but the code uses green. Reconcile one or the
    other.

### Awaiting Start

[Local](2026-11-30-shots/local4-03-awaiting-start.png)

- **P2**: On a shared device "Start my turn" is tapped twice: once on the Handoff (`PlayView.tsx:191`) and
  again here (`AwaitingStartPanel.tsx:81`). Make the Handoff button "I'm {name} ▶".
- **P2**: Waiting players see only "Waiting for Mara to start Team 2's turn…". There's no "get ready"
  prompt and no Team colour.
- **P3**: The red Running Score card dominates the screen.

### Play: Describer (Alias / Charades)

[phone fixture](2026-11-30-shots/shots-play-describer-390x844-full.png) · [Local after actions](2026-11-30-shots/local4-06-describer-after-actions.png)

- **P1**: A long Entry overflows the card and the viewport ("…ifragilisticexpia…" is clipped).
  `PlayEntryCard.tsx:16,27` combines `px-[70px]` with 56 px text and no wrap rule. Fix it with
  `overflow-wrap:anywhere` and `hyphens:auto`, a size step-down for long text, and less padding on phone.
- **P1**: The Hat pill overlaps the Round pill, and the info pill covers Discard (Priority issue 2).
- **P2**: On phone, "✓ Got it!" wraps to 3 lines, so the action pair is uneven.
- **P2**: Four status pills stack above the timer (4 rows in Ukrainian) and push the actions below the
  fold.
- **P2**: The timer is red, which is the rule-break colour.
- **P2**: Leave sits directly under the actions with no confirm.
- **P3**: No desktop keyboard shortcuts for Got it and Discard. Straggler "itself" at 390.

### Play: Guesser and watcher

[Online watcher](2026-11-30-shots/online-cy-02-play-live.png)

- **P2**: The Round pill is blue (the Team 1 colour) while the Describer's is yellow.
- **P2**: The "+0 this turn" pill is green for the other Team's watchers too, so it isn't clear whose
  score it is.
- **P2**: Guessers can't see what has been guessed this Turn without opening the drawer.
- **P3**: Watchers get no Running Score. The 280 px ring dominates and has no low-time cue.

### Play: Drawing (Round 2)

[Local phone](2026-11-30-shots/local7-03-r2-drawing.png) · [bottom](2026-11-30-shots/local7-10-drawing-bottom.png)

- **P1**: Got it is about 1.4 screens down on phone, below a touch canvas.
- **P2**:
  - The long Describer-name pill collides with the Hat pill and the language switcher.
  - There's no Round pill on this layout.
  - "Draw — no letters or numbers" appears 3 times: pill, hint and footnote.
- **P2**:
  - The purple selection ring on tools and swatches reuses a Team colour.
  - Swatch aria-labels read hex values ("Use the #1a1a2e pen").
  - There are 17 swatches plus 5 tools, which is more than 4 choices at once.
- **P2**: The Penalty/Discard red outline text is 3.1:1 (detector).
- **P3**:
  - On desktop the info rail renders inline under Leave and gets cut off at the viewport.
  - The 45° stripe background (`DrawingBoard.tsx:92`) is intentional (detector advisory).

### Turn recap: Describer

[timeout](2026-11-30-shots/local5-01-recap-timeout.png) · [Hat emptied](2026-11-30-shots/local6-04-hat-emptied-desktop.png)

- **P1**: See Priority issue 6.
- **P2**:
  - Outcome chips use 12 px text on targets about 26 px tall. In FFA the credit chips are about 20 px
    (`TurnRecapView.tsx:278,297`).
  - An emptied Hat gives an 18-row list with no "all Got" summary.
  - The Hat pill overlaps the headline when scrolled.
- **P2**: "1 words go back in the hat" has no plural handling in either locale.
- **P3**:
  - The Penalty glyph is ⚑ in play but ↩ in recap (`TurnRecapView.tsx:183`), and ↩ also means Discard
    and missed.
  - −1 in red text on a red tint fails contrast.
  - "YOUR WORDS · SET EACH RESULT" is uppercased in the strings instead of with CSS.
  - The Hat count excludes returning Entries, so "6 in hat" sits next to "1 words go back".

### Turn recap: non-Describer

[Online guest](2026-11-30-shots/online-bo-08-recap.png)

- **P1**: No waiting status and no deadline.
- **P2**:
  - The "Team 2 scored +1" chip is filled red.
  - The Hat pill overlaps the Round eyebrow.
  - The 🔒 panel spends about 300 px saying nothing actionable.
- **P3**: In Ukrainian, "Лише Mara бачив" is masculine whatever the player's gender.

### Intermission

[phone fixture](2026-11-30-shots/shots-intermission-390x844-full.png)

- **P2**: "Start now" lets any player skip the countdown for everyone, with no attribution and no confirm.
- **P2**: The Hat pill shows a stale "3 in hat" while the card says all Entries return. It also overlaps
  "Round 1 of 3 complete".
- **P2**:
  - The info pill covers the footnote.
  - "Next round starting" is said twice.
  - The heading wraps to 2 lines on phone.
- **P3**: The bars show this Round only, with no cumulative total and no "who's ahead".

### Round carry-over (ADR 0016)

[Local](2026-11-30-shots/local7-01-carry-over.png)

- **P2**: The button still says "Start my turn". "Resume — 57 s ▶" would make the leftover time felt.
- **P2**: The recap that leads here says "Time!", so the "Round 1 done" moment goes uncelebrated.
- **P3**: The Ukrainian carry heading says "твій час" (your time) on watchers' screens too.

### Handoff (Submission and Play)

[Submission handoff](2026-11-30-shots/local3-03-handoff-2.png)

- **P2**: The avatar is always red and the context pill always blue. Neither carries the Team, so the
  screen doesn't show whose Team takes the device.
- **P2**: A long name wraps to 4 lines in the heading and 4 in the button.
- **P2**: Double "Start my turn" (see Awaiting Start).
- **P2**: Subtitle and name lines are 3.3–3.8:1 (detector).
- **P3**: The Game-info pill is reachable on the Handoff, which adds noise at the moment the device
  changes hands.

### Game-info drawer and rail

[drawer](2026-11-30-shots/local4-08-info-drawer.png)

- **P2**: "Guessed this turn" is stale or contradictory during recap and intermission.
- **P2**: The `h3` section headings are 3.3:1 (detector).
- **P3**:
  - The Turn-length chips are unlabelled.
  - The trigger uses the ℹ️ emoji.
  - The fixture doesn't open the drawer at phone width, so `play-info` doesn't cover it.
  - Focus handling is correct: Close gets focus and Esc closes the drawer.

### Finished

[Local phone](2026-11-30-shots/local8-05-finished.png) · [desktop](2026-11-30-shots/local8-06-finished-desktop.png)

- **P1**: Colours by rank (Priority issue 3).
- **P2**:
  - "Reds wins!": the `{{team}} wins!` template breaks with plural Team names.
  - The per-Round "2·0·2" is unlabelled.
  - The trophy appears 3 times.
- **P2**: The night ends on a lone yellow "Leave", with no rematch and no "same players again". The peak
  moment ends on an exit.
- **P2**: Seven stat cards stack into a column about 1400 px tall on phone. The blurbs are 11 px at 55%
  opacity (`StatCallouts.tsx:93`), which fails both size and contrast.
- **P3**:
  - "(free-for-all only)" stats show in a Teams game.
  - "Butterfingers" shames Easy-mode discards that cost nothing.
  - "Fastest guess" joins four words with "&".
  - The stats grid is the least Toybox-specific screen in the app.

### Errors and connection states

[Reconnecting](2026-11-30-shots/online-cy-04-offline.png) · [Superseded](2026-11-30-shots/online-di-04-superseded.png)

- **P2, Reconnecting banner**:
  - Red on yellow at about 2.1:1 (`ConnectionBanner.tsx:33,46`).
  - The spinner isn't motion-guarded (`:23`). It's the only unguarded loop in the app.
  - It pushes the whole screen down about 200 px on phone.
- **P2, fatal error**: Red bold text on cream at about 2.8:1 (`GameRouter.tsx:130`). There's no Toybox
  card and no explanation of what was lost.
- **P2**: Leave is green on Ended (`GameRouter.tsx:156`) but yellow on Error, Superseded and Kicked.
- **P3, Superseded**: Clear, but it doesn't say the other tab gets closed out.
- **P3, Local error alert**: Red on a red/10 tint fails contrast (`LocalGameRouter.tsx:90`).
- **Code review only**: Kicked, Reaped/`gameEnded`, Host transfer, and Local `flow.local.idleEnded`. These
  system screens fall out of the Toybox language: bare centred text plus buttons.

### Hard penalty mode and Free-for-all (code review)

- **Hard**: Penalty is ⚑ in play and ↩ in recap. The hint "costs a point; returns when your turn ends" is
  adequate, but the Easy/Hard difference is a single 12 px line in the lobby.
- **FFA**:
  - The Describer gets a 2-column grid of player-name buttons, all green and all the size of Got it. With
    6 or more players it becomes a wall of green and Discard drops below it.
  - Player colours cycle after 6, so players end up with duplicate identities.

### Ukrainian locale (cross-screen)

- **P2, plurals**: `_few`/`_many` forms are missing ("2 штрафів", "{{count}} гравець(ів)", "слів
  повертається у шляпу: 1").
- **P2, register**: Formal "Торкніться" and "Вас вилучено" sit beside informal "ти" everywhere else.
- **P2, terminology**:
  - "Шляпа" and "Капелюха" appear in the same UI (`penaltyModeEasyHint`).
  - Discard is "Пропустити" and missed is "пропущено". They collide in the recap and contradict the "no
    skip" rule.
  - `ruleDrawingHint` is ungrammatical ("літер і цифр не було").
- **P2, layout**:
  - 9-line lobby hint.
  - 4-row pill stack on the Describer.
  - The Confirm button wraps to 2 lines.
  - Server-side default Team names stay English.
- **P3**: The Fredoka/Nunito pairing shows in mixed strings ("Mara, кинь свої 5 слів").

### Reduced motion

- Play screens are clean: the Entry-card pulse is motion-safe and the typing dots are guarded.
- The drawer uses `motion-reduce:transition-none`.
- The **ConnectionBanner spinner** is unguarded (P2, above).

---

## Detector results (Assessment B)

- **CLI** `detect --json web/src` (221 files): 0 findings. A rerun with `--no-config` also gave 0.
- **URL scans**: 14 URLs × 2 viewports = 28 scans, **245 findings**: 82 warnings and 163 advisories.
  - Exit 0 (advisories only): splash, nickname, splash-resume and `/`.
  - Exit 2: every other fixture.

| Rule | Severity | Count | Verdict |
|---|---|---|---|
| hard-offset-shadow | advisory | 111 | **Intentional** (Toybox elevation ladder). Exception: the 4 px green/yellow shadows on Submission and the 5 px ink shadows on Finished/Intermission aren't in DESIGN.md's ladder. Reconcile. |
| low-contrast | warning | 59 | **Real.** See Priority issue 4. |
| low-contrast | advisory | 45 | Real but near-miss (4.4–4.48:1). |
| tiny-text | warning | 14 | **Real**: `StatCallouts.tsx:93` at 11 px. |
| text-occlusion | warning | 9 | 8 are a **false positive** (the TimerDial number sits inside the SVG ring by design). 1 is **real**: the Hat pill covers content on play-drawing at 390. |
| straggler | advisory | 5 | Real copy-wrap nits. |
| repeating-stripes-gradient | advisory | 2 | Intentional drawing-board texture. |

Other false positives:

- The stroke-traffic overlay contrast finding: `StrokeTrafficOverlay.tsx` is dev-only.
- The gallery chrome around the LanguageSwitcher.

The browser overlay was **not run**. The Chrome extension wasn't connected, so no live overlay is
available.

**Where the two assessments agree.** Both independently found the contrast problems (red on cream and
yellow, 55% dimming, 11 px blurbs) and the Hat-pill occlusion on phone.

**What only the review found.** The detector didn't flag any of the layout failures: the Submission
soft-lock, actions below the fold, or the info pill covering Discard. It also can't see colour-job,
copy, flow or i18n problems.

---

## Cognitive load and emotional journey

**Cognitive load** is moderate, with 3 checklist failures:

- **Chunking**: the phone lobby.
- **Minimal choices**: the lobby settings, the Turn-length sliders, the 17-swatch palette, the FFA
  "who guessed" grid, and recap chips × N rows.
- **Working memory**: the Turn-length icons and the "2·0·2" breakdown.

**Emotional journey**:

| Moment | Feel | Why |
|---|---|---|
| Splash | Confident | |
| Lobby | Valley | Long on phone, with generic guidance |
| Lock & start | Weak reassurance | Sounds final but opens Submission; a second start follows |
| Submission (phone) | Deepest valley | The way forward is invisible |
| Turn | High energy | |
| Timeout | Abrupt | No warning, no end cue |
| Recap confirm | Under-reassured | It settles the score, but the yellow button shows no summary and no deadline |
| Recap, watchers | Empty | Nothing to do and no status |
| Finished (peak) | Peak, then flat | The podium recolours the Teams, and the night ends on "Leave" |

## Persona red flags

- **First-timer.** Never told what Hat is or how a Turn works. "Lock & start", "Add seat" and "Seal hat"
  go unexplained. The Turn-length icons are meaningless.
- **One-handed phone user.**
  - Submission soft-lock.
  - Describer actions under 4 pills.
  - Drawing's Got it 1.4 screens down.
  - Leave and Discard next to floating pills.
  - A 20 px language target in the corner.
- **Accessibility user.**
  - Dimmed 11–14 px text fails 4.5:1.
  - Red on cream and red on yellow fail.
  - The timer has no `role="timer"` or live region.
  - "My Team" is marked by an underline only.
  - 20–26 px targets for chips and Kick.
  - Swatches are announced as hex.
- **A friend joining from a Discord link mid-call.**
  - The link lands well.
  - Their phone lobby is mostly a Code and Copy header they don't need, plus Host settings they can't
    change.
  - During the recap they stare at a lock with no idea who they're waiting for.
  - One stray "Leave" ends their night.
- **The person holding the shared phone (Local).**
  - Named "Host" without being asked, and everyone is "(you)".
  - Can't start after Entries.
  - Taps "Start my turn" twice.
  - Avatar colours don't show whose Team takes the device.
  - Finished recolours the Teams they've watched all night.

## Minor observations

- DESIGN.md frontmatter has `button-primary.textColor: paper`. That contradicts the code (ink) and
  DESIGN.md's own "never white on toy colour" rule.
- Fredoka loads from Google Fonts. That conflicts with "no tracking" and with Local being "offline after
  first load". Self-host it like the Cyrillic face.
- The `tagline` and `submissionPlaceholder` locale keys hold stale copy.

## Questions to consider

1. If the call is the stage, why does the Guesser's phone show a 280 px timer and nothing else? It could
   show a live "words landed this Turn" ticker.
2. Should "Lock & start" and "Seal hat & start" be one moment, with the seal automatic once the last
   writer finishes?
3. Should only the Describer judge the recap? Remotely, everyone heard the guesses. Anyone could flag a
   row, and the Describer confirms.
4. Should Team colour be the strongest identity in the app, ahead of role colour?
5. Should the last screen invite a rematch with the same roster and fresh Entries, instead of ending the
   best moment of the night on "Leave"?
