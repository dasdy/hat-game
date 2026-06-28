# Screenshots

UI samples from the production views (mock game state via the dev-only
`/screenshots/:id` gallery in `make dev`).

![Splash — create or join a game](01-splash.png)

*Create or join with a short code.*

![Lobby — teams and settings](03-lobby.png)

*Configuration: pick teams, tune entries per player and turn length.*

![Submission — write entries](04-submission.png)

*Each player authors secret entries; progress updates live.*

![Play — describer sees the entry](05-play-describer.png)

*Round 1 alias: only the describer sees the word.*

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
