# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary users are the owner's own friend group, playing Hat together on game nights.
The primary scene is a remote game on a video call, such as Zoom or Discord. Each Player
is on their own device in an Online game, and speech and faces travel over the call. Hat
supplies only the shared state and the timer.

The secondary scenes are the same room with one phone passed around (a Local game with
Handoff) and the same room with several phones. Design work optimizes for the remote scene
first and must not break the others.

## Product Purpose

Hat runs the party game Hat (Шляпа). Players write Entries into a shared Hat, then Teams
(or individual Players in Free-for-all) take timed Turns describing them across three Rounds
with stricter rules each time: Alias, then Charades or drawing, then one-word Alias.

Success means the group's game nights run smoothly. Nobody keeps score on paper, nobody
argues about the timer, and nobody loses track of whose Turn it is or what the current
Round's rule is.

## Positioning

This is a personal tool, not a market product. What it does that a video call alone cannot:

- a server-owned clock that everyone trusts, so nobody runs a stopwatch;
- an anonymized shared Hat that nobody else can see into;
- author- and Describer-private views, so the secret Entry never shows on anyone else's
  screen;
- automatic rotation and scoring, with a Turn recap where the Describer can correct
  outcomes.

## Operating Context

- Players usually join from a link or a 6-character Join code shared in the call chat,
  often on phones held next to a laptop that is running the call.
- Players watch and listen over the call while they glance at the app. They see the
  Describer's face on video, not on the app.
- Round 2 drawing uses a shared canvas relayed live to all Players.
- A Game is transient. It lives in server memory and is gone after it finishes or is reaped.
  Players have no accounts or history.
- The Local game is the in-person fallback: one device, Handoff between seats, resume from
  local storage, offline after first load.

## Capabilities and Constraints

- Two modes, Online game and Local game, with rules mirrored in a Go engine and a TypeScript
  engine. `CONTEXT.md` is the authoritative glossary. Use its terms (Game, Stage, Round,
  Turn, Entry, Hat, Describer, Guesser, Rotation unit, Handoff, Turn recap) in UI and code.
- Host settings frozen at roster lock: Play format (Teams / Free-for-all), Round 2 mode
  (Charades / Drawing), Penalty mode (Easy / Hard). The Host gates the lobby only.
- The server never enforces speech, gesture, or drawing content. The app shows the Round
  rule and trusts the Players (honor system, ADR 0003).
- The secret Entry text must appear only on the Describer's view. This is a hard invariant
  (ADR 0002, 0012).
- Supports rejoin, multiple tabs (the newest tab wins), and Host transfer after about 30s
  of disconnect.
- Voice and video are out of scope. They happen on the call.

## Brand Commitments

- **Ukrainian is first-class.** `uk` is a co-equal locale with `en`, not a translation
  added afterward. Every string, label, and layout must work in Ukrainian, including longer
  words and Cyrillic glyph coverage. The client owns i18n (ADR 0004).
- **No ads, no accounts, no tracking.** Hat stays free of sign-up and third-party trackers.
  The server-side observability in ADR 0012 is operational logging and falls within this
  rule.
- The current name is "Hat (Шляпа)". The user did not mark it as a binding commitment.

## Evidence on Hand

- Player rules and settings: `README.md`.
- Current screens: `docs/screenshots/` (splash, nickname, lobby, submission, describer,
  guesser, drawing, intermission, handoff, finished). The in-app gallery lives in
  `web/src/screenshots/`.
- An incumbent visual world already exists ("Toybox", `web/src/index.css`,
  `web/src/ui/primitives.tsx`). It is not documented in a DESIGN.md yet.
- No testimonials, usage numbers, or public users exist. Do not invent any.

## Product Principles

1. **The call is the stage; the app is the scoreboard and the clock.** Remote players look at
   faces on the video call. The app has to read at a glance from a phone next to the laptop
   and should never demand attention mid-Turn without a reason.
2. **Everyone always knows where they are.** The Stage, the Round and its rule, whose Turn
   it is, and the time left are always clear, so nobody has to ask "is it me?" on the call.
3. **Secrets stay secret.** Only the Describer's screen shows the Entry. Shared-device
   Handoff makes it obvious who is holding the device.
4. **Trust over enforcement.** The app gives a fair clock and correctable outcomes (Turn
   recap). It does not police the Players.
5. **Two languages, one game.** Ukrainian and English get the same quality.

## Accessibility & Inclusion

- Target: WCAG 2.2 AA as a hard requirement. This covers contrast, visible focus, target
  size, and non-color cues for state such as the timer, Team identity, and Got it versus
  Penalty.
- Respect `prefers-reduced-motion`, especially the timer and celebration animations.
- Layouts must hold up with Ukrainian strings, which often run longer than English.
