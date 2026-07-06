package main

// Fun-stats telemetry (issues 79, 80): per-Entry guessing timing and per-Player Describer awards,
// surfaced on the Finished screen. The server owns the clock (ADR 0002), so intervals are measured
// from authoritative server timestamps; the tallies are folded from the CONFIRMED Turn recap log at
// confirm (ADR 0010), never from live provisional outcomes. In-memory only (ADR 0001) — a server
// restart dropping the Game is acceptable. Entry text is kept server-side and assembled into the
// payload only at the Finished Stage; it is never broadcast or logged before the reveal (ADR 0012).
//
// Mirrors the Local engine's telemetry (web/src/local/engine/recap.ts foldTurnTelemetry +
// view.ts gameStatsWire); the two engines must agree where the data applies.

// entryTelemetry aggregates one Entry's guessing history across the whole Game, keyed by Entry TEXT.
// Only in-hand intervals that ended in a confirmed Got it feed the guess metrics; Penalty-hold and
// inter-draw Hat time are excluded for free because each interval is measured per draw.
type entryTelemetry struct {
	SumGuessMs int64 // Σ single in-hand intervals that ended in a confirmed Got it
	GuessCount int   // number of Rounds this Entry was guessed in (one Got it per Round)
	DrawCount  int   // confirmed outcome rows (attempts); not surfaced, kept for extensibility
	FastestMs  int64 // shortest single winning interval (valid only when GuessCount > 0)
	SlowestMs  int64 // longest single winning interval (valid only when GuessCount > 0)
	// UnguessedEnd counts Round boundaries the Entry was still unguessed at (issue 79). Effectively
	// always 0 in a fully-played Game (a Round ends only when the Hat empties, i.e. all Entries were
	// guessed); recorded literally per the AC and not surfaced as a widget.
	UnguessedEnd int
}

// describerTelemetry aggregates one Player's Describer performance across the Game.
type describerTelemetry struct {
	GotCount        int // Entries guessed while this Player described (confirmed)
	TurnsDescribed  int // Turns this Player described (normalizer for Best Describer)
	KeptLosingCount int // in-hand Entries that returned to the Hat on the Turn timer expiring
}

// ensureTelemetry lazily initializes the telemetry maps (StartPlay seeds them, but dev jumps and
// older reconnect paths may not).
func (g *Game) ensureTelemetry() {
	if g.EntryStats == nil {
		g.EntryStats = make(map[string]*entryTelemetry)
	}
	if g.DescriberStats == nil {
		g.DescriberStats = make(map[string]*describerTelemetry)
	}
}

// entryStat returns the (created if needed) telemetry record for an Entry text.
func (g *Game) entryStat(text string) *entryTelemetry {
	g.ensureTelemetry()
	stat := g.EntryStats[text]
	if stat == nil {
		stat = &entryTelemetry{}
		g.EntryStats[text] = stat
	}
	return stat
}

// describerStat returns the (created if needed) telemetry record for a Describer Player ID.
func (g *Game) describerStat(playerID string) *describerTelemetry {
	g.ensureTelemetry()
	stat := g.DescriberStats[playerID]
	if stat == nil {
		stat = &describerTelemetry{}
		g.DescriberStats[playerID] = stat
	}
	return stat
}

// foldTurnTelemetry folds the CONFIRMED Turn recap log into the Game-wide telemetry. Called at the
// top of confirmTurnClose, before clearRecap wipes the log — because it reads the final (post-
// revision) log, a recap correction (Got it↔missed↔penalty↔neutral) updates the tallies for free.
// Easy-mode discards leave no log row, so their in-hand interval is not counted (the surfaced
// metrics use Got-it intervals only; documented simplification).
//
//nolint:cyclop // one switch folds every confirmed outcome (got/missed/penalty/neutral) in one place
func (g *Game) foldTurnTelemetry() {
	g.ensureTelemetry()
	describer := g.DescriberID
	if describer != "" {
		g.describerStat(describer).TurnsDescribed++
	}
	for _, row := range g.TurnLog {
		entry := g.entryStat(row.Text)
		entry.DrawCount++
		switch row.Outcome {
		case turnOutcomeGot:
			entry.GuessCount++
			entry.SumGuessMs += row.InHandMs
			if entry.GuessCount == 1 || row.InHandMs < entry.FastestMs {
				entry.FastestMs = row.InHandMs
			}
			if row.InHandMs > entry.SlowestMs {
				entry.SlowestMs = row.InHandMs
			}
			if describer != "" {
				g.describerStat(describer).GotCount++
			}
		case turnOutcomeMissed:
			// The in-hand Entry returned to the Hat on the Turn timer expiring — the honest reading
			// of "kept losing the word" (there is no skip/dismiss, CLAUDE.md).
			if describer != "" {
				g.describerStat(describer).KeptLosingCount++
			}
		case turnOutcomePenalty, turnOutcomeNeutral:
			// Draw counted; no guess/award credit.
		}
	}
}

// captureUnguessedAtRoundEnd records Entries still unguessed when a Round or the Game ends (issue
// 79). Runs at a Round/Game boundary in confirmTurnClose after the Hat has settled; in normal play
// the Hat and Penalty hold are empty here, so this is a no-op. Meaningful only for dev-truncated or
// degenerate Games.
func (g *Game) captureUnguessedAtRoundEnd() {
	g.ensureTelemetry()
	for _, entry := range g.Hat {
		g.entryStat(entry.Text).UnguessedEnd++
	}
	for _, entry := range g.PenaltyHold {
		g.entryStat(entry.Text).UnguessedEnd++
	}
}

// Stat callout codes (issues 79, 80). The client maps each to an icon and an i18n label
// (flow.finished.stats.<code>).
const (
	statBestDescriber = "bestDescriber"
	statKeptLosing    = "keptLosing"
	statFastestGuess  = "fastestGuess"
	statSlowestGuess  = "slowestGuess"
	statHardestWord   = "hardestWord"

	statFormatDurationMs = "durationMs"
	statFormatCount      = "count"
)

// buildGameStats assembles the Finished-screen stats/awards payload from the folded telemetry.
// Returns nil when there is nothing to show (a degenerate Game), so the field is omitted. Ties
// surface as co-winners. Entry text is exposed here only — at the Finished Stage (ADR 0002).
func (g *Game) buildGameStats() *gameStatsWire {
	callouts := make([]statCalloutWire, 0)
	if c := g.bestDescriberCallout(); c != nil {
		callouts = append(callouts, *c)
	}
	if c := g.keptLosingCallout(); c != nil {
		callouts = append(callouts, *c)
	}
	if c := g.fastestGuessCallout(); c != nil {
		callouts = append(callouts, *c)
	}
	if c := g.slowestGuessCallout(); c != nil {
		callouts = append(callouts, *c)
	}
	if c := g.hardestWordCallout(); c != nil {
		callouts = append(callouts, *c)
	}
	if len(callouts) == 0 {
		return nil
	}
	return &gameStatsWire{Callouts: callouts}
}

func playerSubject(playerID string) statSubjectWire {
	return statSubjectWire{Kind: "player", PlayerID: playerID}
}

func entrySubject(text string) statSubjectWire {
	return statSubjectWire{Kind: "entry", Text: text}
}

func floatPtr(v float64) *float64 { return &v }

// bestDescriberCallout ranks Players by Entries guessed while describing, normalized per Turn
// described so it is not merely "described most often" — co-winners share the top ratio. The
// displayed value is the raw Got count.
func (g *Game) bestDescriberCallout() *statCalloutWire {
	type ranked struct {
		playerID string
		ratio    float64
		got      int
	}
	rows := make([]ranked, 0, len(g.DescriberStats))
	for playerID, stat := range g.DescriberStats {
		if stat.GotCount == 0 {
			continue
		}
		turns := max(stat.TurnsDescribed, 1)
		rows = append(rows, ranked{playerID, float64(stat.GotCount) / float64(turns), stat.GotCount})
	}
	if len(rows) == 0 {
		return nil
	}
	best := rows[0].ratio
	for _, row := range rows[1:] {
		best = max(best, row.ratio)
	}
	subjects := make([]statSubjectWire, 0, 1)
	topGot := 0
	// Iterate TeamOrder-then-players for a stable order isn't available here (keyed by player);
	// use the roster order so co-winners come out deterministically.
	for _, player := range g.Players {
		stat := g.DescriberStats[player.ID]
		if stat == nil || stat.GotCount == 0 {
			continue
		}
		turns := max(stat.TurnsDescribed, 1)
		if float64(stat.GotCount)/float64(turns) == best {
			subjects = append(subjects, playerSubject(player.ID))
			topGot = max(topGot, stat.GotCount)
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statBestDescriber,
		Subjects:    subjects,
		Value:       floatPtr(float64(topGot)),
		ValueFormat: statFormatCount,
	}
}

// keptLosingCallout awards the Player whose in-hand Entry most often returned to the Hat on the
// Turn timer expiring.
func (g *Game) keptLosingCallout() *statCalloutWire {
	best := 0
	for _, stat := range g.DescriberStats {
		best = max(best, stat.KeptLosingCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range g.Players {
		if stat := g.DescriberStats[player.ID]; stat != nil && stat.KeptLosingCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statKeptLosing,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// sortedEntryTexts returns Entry texts in a stable order (sealed-pool order) so extremum ties come
// out deterministically.
func (g *Game) sortedEntryTexts() []string {
	seen := make(map[string]bool, len(g.SealedEntries))
	out := make([]string, 0, len(g.EntryStats))
	for _, entry := range g.SealedEntries {
		if g.EntryStats[entry.Text] != nil && !seen[entry.Text] {
			seen[entry.Text] = true
			out = append(out, entry.Text)
		}
	}
	// Any texts not in the sealed pool (dev-seeded) trail, in map order (dev-only).
	for text := range g.EntryStats {
		if !seen[text] {
			out = append(out, text)
		}
	}
	return out
}

// fastestGuessCallout picks the Entry with the single shortest winning in-hand interval.
func (g *Game) fastestGuessCallout() *statCalloutWire {
	return g.extremumGuessCallout(statFastestGuess, true)
}

// slowestGuessCallout picks the Entry with the single longest winning in-hand interval.
func (g *Game) slowestGuessCallout() *statCalloutWire {
	return g.extremumGuessCallout(statSlowestGuess, false)
}

//nolint:cyclop // two passes (find the extreme, then collect ties) over the guessed Entries
func (g *Game) extremumGuessCallout(code string, fastest bool) *statCalloutWire {
	texts := g.sortedEntryTexts()
	var best int64
	found := false
	for _, text := range texts {
		stat := g.EntryStats[text]
		if stat.GuessCount == 0 {
			continue
		}
		ms := stat.SlowestMs
		if fastest {
			ms = stat.FastestMs
		}
		if !found || (fastest && ms < best) || (!fastest && ms > best) {
			best = ms
			found = true
		}
	}
	if !found {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, text := range texts {
		stat := g.EntryStats[text]
		if stat.GuessCount == 0 {
			continue
		}
		ms := stat.SlowestMs
		if fastest {
			ms = stat.FastestMs
		}
		if ms == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &statCalloutWire{
		Code:        code,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatDurationMs,
	}
}

// hardestWordCallout picks the Entry with the highest average time-to-guess across the Rounds it
// was guessed in.
func (g *Game) hardestWordCallout() *statCalloutWire {
	texts := g.sortedEntryTexts()
	var best float64
	found := false
	for _, text := range texts {
		stat := g.EntryStats[text]
		if stat.GuessCount == 0 {
			continue
		}
		avg := float64(stat.SumGuessMs) / float64(stat.GuessCount)
		if !found || avg > best {
			best = avg
			found = true
		}
	}
	if !found {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, text := range texts {
		stat := g.EntryStats[text]
		if stat.GuessCount == 0 {
			continue
		}
		if float64(stat.SumGuessMs)/float64(stat.GuessCount) == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &statCalloutWire{
		Code:        statHardestWord,
		Subjects:    subjects,
		Value:       floatPtr(best),
		ValueFormat: statFormatDurationMs,
	}
}
