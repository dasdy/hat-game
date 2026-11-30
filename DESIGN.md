---
name: Hat (Шляпа)
description: A chunky, sticker-bright party game table for friends on a video call.
colors:
  ink: "#1a1a2e"
  ink-muted: "#55556a"
  cream: "#fff6e0"
  paper: "#ffffff"
  toy-green: "#2ec27e"
  toy-yellow: "#ffd23f"
  toy-red: "#ff5a5f"
  toy-blue: "#3d8bff"
  toy-purple: "#9b6dff"
  toy-orange: "#ff9f43"
  toy-cyan: "#00b8d4"
  putty: "#b9b09a"
  picked-tint: "#e8f2ff"
  peach-tint: "#fff8ef"
  danger-tint: "#ffe8e8"
  danger-ink: "#a8231f"
  slate: "#9aa0b0"
typography:
  display:
    fontFamily: "Fredoka, 'Hat Cyrillic', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "3.5rem"
    fontWeight: 700
    lineHeight: 1
  headline:
    fontFamily: "Fredoka, 'Hat Cyrillic', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.1
  title:
    fontFamily: "Fredoka, 'Hat Cyrillic', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "Fredoka, 'Hat Cyrillic', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: 1.55
  label:
    fontFamily: "Fredoka, 'Hat Cyrillic', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  tag: "8px"
  inset: "10px"
  control: "12px"
  row: "14px"
  button: "20px"
  card: "22px"
  hero: "28px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "20px"
  xl: "32px"
  page: "56px"
components:
  button-primary:
    backgroundColor: "{colors.toy-green}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.button}"
    padding: "16px 32px"
  button-secondary:
    backgroundColor: "{colors.toy-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.button}"
    padding: "16px 32px"
  button-plain:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.button}"
    padding: "16px 32px"
  button-danger-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.danger-ink}"
    typography: "{typography.title}"
    rounded: "{rounded.button}"
    padding: "16px 32px"
  sticker-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "20px"
  entry-card:
    backgroundColor: "{colors.toy-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    rounded: "{rounded.hero}"
    padding: "36px 70px"
  pill:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "8px 20px"
  text-input:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
  segmented-option-active:
    backgroundColor: "{colors.toy-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.inset}"
    height: "44px"
  stepper-button:
    backgroundColor: "{colors.toy-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    size: "40px"
  player-row:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.row}"
    padding: "10px 14px"
  player-row-picked:
    backgroundColor: "{colors.picked-tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.row}"
    padding: "10px 14px"
---

# Design System: Hat (Шляпа)

## Overview

**Creative North Star: "The Toybox"**

Hat looks like a box of chunky plastic game pieces tipped out onto a cream tabletop. Each
surface is a physical piece with a thick ink outline, a flat saturated fill, and a hard
offset shadow that lifts it off the table like a die-cut sticker. Nothing is translucent
and nothing is blurred. Depth comes from the offset shadow alone. A piece is either on the
table or it is not.

The system is built for a remote game night. A friend group sits on a video call, and each
screen has to read at a glance while people talk over each other. Type is round, heavy, and
large. The entry card is the biggest thing on the Describer's screen. The timer dial sits
right above it. Status lives in pills along the top edge. The density is low and the
hierarchy is blunt: the one thing you need now is huge, and everything else steps back to
Muted Ink, a solid grey-violet that still clears AA.

Personality comes from color and from how the pieces are built, not from decoration. Five
toy colors carry meaning: green is go and Got it, yellow is the active choice and the
secret Entry, red is the danger side of a Penalty or Discard, and blue and purple, with
orange and cyan, mark Team identity. The cream table is the only background a game screen
uses.

**Key Characteristics:**
- Thick ink outlines on every interactive piece (3px on small controls, 4–6px on cards and
  primary buttons).
- Hard offset shadows with no blur, sized by the piece's border (3px for pills, 4px for
  small pieces, 6px for cards, 7px for the Got it pair, 9px for a screen's one focal card).
- One rounded display face, Fredoka, set bold almost everywhere.
- Flat toy-color fills that carry game meaning. Gradients are only an ambient warm wash on
  the play table.
- Generous radii (10–28px) and full pills, so no piece has a sharp corner.
- Dashed putty outlines mark an empty slot: the bench, Add a team, or an add-guest action.

## Colors

The palette is an ink-and-cream base with toy-bright primaries, and each primary has one
game job.

### Primary
- **Go Green** (toy-green): the primary action fill. Used for Lock & start, Got it, Resume,
  and the "guessed this turn" chips. It is also the stroke of every Timer Dial, for every
  role: the running clock is the game moving forward. A green piece moves the game forward.

### Secondary
- **Hat Yellow** (toy-yellow): the selected state and the secret. It fills the active
  segmented option, stepper buttons, the Host tag, the info-drawer trigger, the Round pill
  (yellow on every screen and for every role), and the Describer's entry card. It is also the secondary button fill.

### Tertiary
- **Rule-Break Red** (toy-red): Penalty, Discard, the join code, and the connection spinner.
  It is not a timer color or a card fill. On a button it appears as an outline (red border,
  red shadow, Danger Ink label on white) rather than a fill, so it never competes with Got it.
  Toy-red is never a text color: it measures 3.0:1 on Paper and 2.1:1 on yellow. Red words use
  Danger Ink.

### Team Colors
Team identity cycles through a fixed six-step list: **Team Blue** (toy-blue), **Rule-Break
Red** (toy-red), **Go Green** (toy-green), **Toy Purple** (toy-purple), **Tangerine**
(toy-orange), and **Pool Cyan** (toy-cyan). A unit's color is always picked by its **roster
index** (Team order in Teams, Player order in Free-for-all), never by rank or by who is
playing, so a Team keeps one color all Game: roster column and header, the changeover table,
the Describer pill, score chips, the recap score chip, and the Finished podium and table.
Score cards are Paper with a Team-colored chip per row, so no chip sinks into a fill of its own
color. Team colors never mark tool selection; the drawing swatch ring is ink. Blue doubles as the "picked to move" signal in the
lobby, together with **Picked Tint** (picked-tint) and a soft 2px halo.

### Neutral
- **Ink** (ink): primary text, every outline, and every default shadow. Ink at 50% opacity
  is the drawer scrim, and ink at 12% is the timer track. Those are surfaces, not text.
- **Muted Ink** (ink-muted): all secondary text: help lines, subtitles, kickers, stat labels,
  table headers, inactive segment labels, row indexes, placeholders, and quiet links. It is a
  solid color, never ink at an opacity, and measures 6.7:1 on cream, 7.3:1 on Paper, and 5.0:1
  on Hat Yellow. It fails on Team fills (2.1–3.6:1), so text on a Team color stays full ink.
- **Table Cream** (cream): the page background, and the fill for inputs, recap rows, and
  footers inside white cards. A cream input reads as "write here" against a white card.
- **Paper** (paper): card, row, and pill fill.
- **Putty** (putty): dashed outlines for empty and droppable slots.
- **Peach Tint** (peach-tint) with a Tangerine 3px border: inline explainer callouts in the
  lobby, such as play-format help.
- **Danger Ink** (danger-ink): every red word. That covers the red-outline button label, error
  and alert lines, the join code, the Penalty score in the recap, and the kick ×. It measures
  7.2:1 on Paper, 6.7:1 on cream, 6.1:1 on Danger Tint, and 5.0:1 on Hat Yellow. Toy-red keeps
  the red border, fill, and shadow beside it.
- **Danger Tint** (danger-tint): the fill of the round kick button.
- **Slate** (slate): the neutral recap badge for a missed Entry.

### Named Rules
**The One Job Rule.** Each toy color means one thing on a game screen. Green advances, yellow
is selected or secret, and red is a rule break. Do not reuse them as decoration.

**The Red Outline Rule.** Destructive and penalty actions are red outlines on white and are
never red fills. Got it is the only filled action next to them. The outline and shadow are
toy-red; the label is Danger Ink.

## Typography

**Display Font:** Fredoka, with Nunito's Cyrillic as `Hat Cyrillic` (then system-ui, -apple-system, Segoe UI)
**Body Font:** Fredoka (same stack)

**Character:** Fredoka is one rounded, friendly sans used at every level. Hierarchy comes
from size, weight (500–700), and two text colors: Ink for what you act on and Muted Ink for
everything that supports it. It never comes from a second family or from text opacity.

### Hierarchy
- **Display** (700, 56–60px, line-height 1): the Splash title and the secret Entry on the
  Describer's card. The Entry wraps with `break-words`.
- **Headline** (700, 36–42px): screen titles such as Lobby, Pick a nickname, and the
  intermission heading.
- **Title** (700, 20–30px): button labels and the timer and stepper values. Numbers use
  `tabular-nums`.
- **Body** (500–600, 16–18px): prompts, player names, and help text. Help text is Muted Ink
  with a maximum width of about 540px.
- **Label** (600, 13–14px): field labels, tags, badges, stat blurbs, and offline marks. Section
  headers in the info panel are uppercase with wide tracking.

### Named Rules
**The Two Inks Rule.** Secondary text is Muted Ink, a solid token. Never dim text with
`opacity-*` or `text-ink/NN`. Translucent ink blends with whatever sits behind it, and at
55–60% it lands at 3.2–3.9:1, which fails AA on every surface in the game. Opacity still
fades a whole piece for a state (disabled 40%, offline 45%, pending 50%), never a text role.

**The 13px Floor.** No text renders below 13px (`text-[13px]`). Tailwind's `text-xs` (12px) and
anything smaller are off the scale. That includes badges, tags, stat blurbs, and axis ticks.
Labels sit at 13–14px, and everything a Player reads while the clock runs is 16px or more.

**The Bold Default Rule.** Weight 700 is the resting weight for anything you can tap or need
to read across a room. Weight 500 is reserved for supporting sentences.

**The Cyrillic Bridge.** Fredoka ships no Cyrillic, so Ukrainian renders in `Hat Cyrillic`:
Nunito's Cyrillic subset, self-hosted in `web/src/assets/fonts/` and scoped by
`unicode-range` so it never touches Latin. Nunito draws lighter than Fredoka, so each CSS
weight loads the Nunito instance one step heavier (400 → 500 … 700 → 800). Ukrainian strings
still run longer than English; test every new screen in `uk`.

## Layout

Game screens center a single column on the cream table with a 56px page gutter (`p-14`) and
20–32px gaps between pieces. Spacing follows Tailwind's 4px scale. Inside cards and rows the
working steps are 8, 12, and 20px.

The lobby is the wide exception. Team columns flex-wrap at a 240px basis with a minimum
height of 232px. The bench sits above them and the Host settings card spans the full width
below.

During Play the status pills run in a row along the top. The Hat count pill is fixed at the
top center (`z-30`) in every Play sub-state. On wide screens the game info panel is a right
rail separated by a 5px ink rule. Below `lg` it becomes a slide-in drawer (`min(88%, 380px)`)
opened by a fixed yellow pill in the bottom right. Compact layouts swap the side-by-side
action buttons for a two-column grid and shrink the entry card to `text-2xl`.

## Elevation & Depth

Depth is a single device: a hard ink offset shadow with zero blur, down and to the right.
There are no soft shadows, no tonal layering, and no blur anywhere, except a translucent ink
scrim behind the drawer. The offset distance encodes importance.

### Shadow Vocabulary
The step follows the piece's border, so the two ladders read as one:

| Step | Shadow | Border | Pieces |
|---|---|---|---|
| Press | `2px 2px 0` | any | the pressed state of a pressable piece (The Press Rule) |
| Tag lift | `3px 3px 0` | 2–3px | small floating pills, the compact info trigger, the invite copy button, the changeover pills, inline confirms |
| Piece lift | `4px 4px 0` | 4px | the drawer trigger at rest, small ChunkyButtons, the drawing-tools popover, the Finished table, inline pieces |
| Card lift | `6px 6px 0` | 5px | Sticker cards, Team columns, score columns, avatars, and default ChunkyButtons (red: `6px 6px 0 #ff5a5f`) |
| Action lift | `7px 7px 0` | 6px | the Got it (ink) and Penalty or Discard (`#ff5a5f`) pair |
| Hero lift | `9px 9px 0` | 5–6px | a screen's one focal card: the secret entry card and the Turn changeover card |

Shadows are ink (`#1a1a2e`) unless the outline is colored. Submitted Entries use the colored
Piece-lift variants: `4px 4px 0 #2ec27e` marks an Entry you saved, and `4px 4px 0 #ffd23f`
marks the row where you write the next one. No other step exists. A piece that seems to want 5px or 8px takes the step its
border names.

### Named Rules
**The Structural Sticker Rule.** Every primary surface carries an offset shadow, because the
shadow is what makes it a piece. Pick the step from the piece's border, not by taste. A colored
outline takes a shadow in the same color (Red Outline: red shadow).

**The Press Rule.** A pressable piece sinks into its shadow: on press it translates toward
the shadow and the shadow shrinks to 2px. The drawer trigger moves 2px and the invite copy
button 1px, with the transition dropped under reduced motion. Hover adds no lift, so no
shadow ever leaves the ladder. Give new pressable pieces the same press.

## Shapes

Every corner is rounded. The radius grows with the piece: 8px tags, 10px inset fields and
segment options, 12px controls and inputs, 14px player rows, 20px buttons, 22px cards, 28px
for the entry card, and full pills for status, Hat count, and avatars. A nested shape uses a
smaller radius than its container, so the 22px card holds 14px rows.

Border weight follows the same ladder: 2px on tags and badges, 3px on controls, rows, and
inputs, 4px on pills, 5px on cards and default buttons, and 6px on the Got it and Penalty pair
and the entry card. Empty or droppable slots use the same radius with a dashed putty border
and a white wash (40–45% opacity).

## Components

### Buttons (ChunkyButton)
Chunky and tactile, readable across a video call.
- **Shape:** 20px radius, 5px border, 16px × 32px padding, bold 20px label.
- **Primary (green):** Go Green fill, ink label (never white: 2.3:1), ink border, card lift.
- **Secondary (yellow):** Hat Yellow fill, ink label.
- **Plain (white):** Paper fill, ink label, for neutral choices.
- **Danger outline:** Paper fill, toy-red border, Danger Ink label, toy-red 6px shadow.
- **Got it / Penalty pair:** 24px radius, 6px border, 7px shadow. Got it is green and filled,
  and Penalty or Discard is the red outline.
- **Disabled:** 40% opacity on the whole button with a not-allowed cursor. This is a state
  fade, which WCAG exempts, not a text color.

### Pills
- **Style:** full radius, 4px ink border, bold 16–18px label, 8px × 20px padding.
- **Use:** the Round banner (yellow), the Describer pill (the describing unit's Team color),
  the discard tally (ink fill),
  this-turn score (green), and the Hat count (white with tag lift).

### Cards / Containers (Sticker)
- **Corner Style:** 22px.
- **Background:** Paper on the cream table. Footers inside a card use cream with a 5px ink
  top rule.
- **Shadow Strategy:** card lift (6px ink).
- **Border:** 5px ink.
- **Internal Padding:** 20px.

### Inputs / Fields
- **Style:** cream fill, 3px ink border, 12px radius, centered bold 24px text. The join code
  is uppercase with 0.3em tracking.
- **Focus:** every control shares one ring, set globally in `index.css`: a 3px ink outline
  3px off the piece, so it reads as a second ring around the piece's own ink border. Buttons
  show it on keyboard focus (`:focus-visible`); text fields show it on any focus. A
  borderless field inside a bordered row moves the ring to the row with `focus-within`.
- **Inline rename:** a white 10px-radius field inside a blue-bordered row.

### Segmented Control
A single 3px ink pill on white, 44px tall, with labels that never wrap. The active option
fills Hat Yellow. Inactive option labels are Muted Ink and turn Ink on hover. In read-only
mode it is plain text in the same two inks.

### Stepper
Two 40px yellow squares (12px radius, 3px border) holding − and +, around a bold 30px
`tabular-nums` value. Used for Entries each and Turn length.

### Player Row / Chip
A white 14px-radius row with a 3px ink border and a semibold name (bold for you). Trailing
tags: Host (yellow), Moving (blue fill), Selected (blue outline), and you (Muted Ink). A
round 26px kick button uses a Danger Tint fill, an ink border, and a Danger Ink ×. A disconnected
player drops to 45% opacity. A picked row turns blue: blue border, Picked Tint fill, and a 2px
blue halo.

### Team Column
A Team-colored card (22px radius, 5px ink border, card lift) with an ink bold name, a count
badge, and stacked player rows. The Add-a-team slot is the dashed putty version of the same
card.

### Secret Entry Card (signature)
The largest piece in the app. It has a Hat Yellow fill, a 6px ink border, a 28px radius, and
hero lift. A small tracked "Describe this" label in Muted Ink (5.0:1 on the yellow) sits
above the Entry in 56px bold. The card breathes on a slow 3s `tbpulse` (scale 1 → 1.04), held still under reduced
motion. Only the Describer's
screen ever renders it.

### Timer Dial (signature)
An SVG ring, stroke 9/100 with a round cap, over an ink track at 12% opacity. The ring
starts at 12 o'clock and the seconds sit centered in bold `tabular-nums` at 30% of the dial
size. The stroke is Go Green for every role; the low-time state is a paper disc and a bigger
numeral, never a color change.

## Do's and Don'ts

### Do:
- **Do** give every new interactive piece an ink border from the ladder (2/3/4/5/6px) and an
  offset shadow from the Shadow Vocabulary.
- **Do** keep the cream table (`cream`) as the background of every game screen and Paper as
  the fill of every piece placed on it.
- **Do** put the one thing the current Player must act on at display or headline size, and
  set the rest in Muted Ink.
- **Do** use putty dashed outlines for empty, droppable, or add slots.
- **Do** wrap new looping motion (spin, bob, pulse, typing dots) in a reduced-motion guard,
  usually Tailwind's `motion-safe:` variant on the animation class.
- **Do** test every screen in Ukrainian, which renders in `Hat Cyrillic`.

### Don't:
- **Don't** use blurred, soft, or multi-layer shadows, or glassmorphism. Depth is the hard
  offset only (the drawer scrim is the single translucency).
- **Don't** fill a destructive or Penalty button red. Use the red outline.
- **Don't** add a second typeface or set interactive labels below weight 600.
- **Don't** dim text with opacity or translucent ink, set red words in toy-red, or set any
  text below 13px. Use Muted Ink, Danger Ink, and the 13px floor.
- **Don't** use sharp corners or hairline (1px) borders on game pieces.
- **Don't** put white text on a toy color. Text on any toy fill is ink, which measures 4.9:1
  or better on every one of them. White measures 1.4–3.5:1, which fails AA at body sizes
  everywhere and even at large sizes on Go Green, Tangerine, and Pool Cyan. White text
  belongs only on ink fills.
- **Don't** signal state by color alone. Pair Team color with a name, and pair Got it and
  Penalty with a glyph and a label (✓, ↩).
