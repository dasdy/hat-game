# Screenshots

UI samples from the production views (mock game state via the dev-only
`/screenshots/:id` gallery in `make dev`).

![Splash — create, join, or play locally](01-splash.png)

*Create an online game, join with a short code, or **Play on this device** for a local game.*

![Splash — resume a local game](11-splash-resume.png)

*When a persisted local game exists: **Resume** or **Start new** (with confirm).*

![Lobby — teams and settings](03-lobby.png)

*Online configuration: pick teams, play format, Round 2 mode, entries per player, and turn length.*

![Local lobby — roster on one device](12-local-lobby.png)

*Local configuration: the host adds every player nickname and assigns teams from one screen.*

![Submission — write entries](04-submission.png)

*Each player authors secret entries; progress updates live.*

![Submission handoff](09-handoff.png)

*Pass the phone — tap when you're holding it to activate as that player.*

![Play handoff](13-play-handoff.png)

*Before each turn the describer takes the phone and taps **Start turn**.*

![Play — describer sees the entry](05-play-describer.png)

*Round 1 alias: describer sees the word, **Got it**, and **Penalty** (−1); badge shows penalties this turn.*

![Play — teammates guess](06-play-guesser.png)

*Teammates shout guesses; opposing teams watch.*

![Drawing round](07-play-drawing.png)

*Round 2 drawing mode with a shared canvas.*

![Round intermission](08-intermission.png)

*Scoreboard between rounds; the next round auto-starts.*

![Final scoreboard](10-finished.png)

*Per-round subtotals and the winner.*

## Regenerate

```bash
make e2e-setup    # once — installs Chromium for Playwright
make screenshots  # writes PNGs into this directory
```

Gallery routes: `/screenshots/splash`, `/screenshots/local-lobby`, `/screenshots/play-describer`, etc. (see `web/screenshots/manifest.json`).
