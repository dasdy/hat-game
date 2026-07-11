package main

// Fun-stats telemetry (issues 79, 80): per-Entry guessing timing and per-Player Describer awards,
// surfaced on the Finished screen. The server owns the clock (ADR 0002), so intervals are measured
// from authoritative server timestamps; the tallies are folded from the CONFIRMED Turn recap log at
// confirm (ADR 0010), never from live provisional outcomes. In-memory only (ADR 0001) — a server
// restart dropping the Game is acceptable. Entry text is kept server-side and assembled into the
// payload only at the Finished Stage; it is never broadcast or logged before the reveal (ADR 0012).
//
// Parity contract: hook semantics must stay aligned with web/src/local/engine/telemetry.ts (issue
// 86). The Local engine is already a standalone module; this file is the Go-side mirror.

// gameTelemetry holds per-Entry and per-Player fun-stats accumulators, owned by Game but opaque to
// the rule engine — play/recap/turn-close code interacts only through the hook methods below.
type gameTelemetry struct {
	entryStats     map[string]*entryTelemetry
	describerStats map[string]*describerTelemetry
}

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
	// DrawingPoints is the most sampled points this Entry's FINAL Round-2 drawing ever had
	// (Masterpiece, issue 85). Captured as committedBufferPointCount() at each word boundary,
	// keeping the max, so a word redrawn across Turns keeps its best drawing; 0 outside Drawing
	// mode. Online-only — the Local engine has no drawing telemetry, so this has no TS mirror.
	DrawingPoints int
}

// describerTelemetry aggregates one Player's per-Player awards across the Game. Despite the name it
// also carries the Player's guessing tally (GuessedCount) so the Finished-screen awards can all key
// off a single per-Player record; a Player who only ever guessed still gets a record here.
type describerTelemetry struct {
	GotCount       int   // Entries guessed while this Player described (confirmed; Best Describer + Word Machine)
	TurnsDescribed int   // Turns this Player described (Best Describer normalizer + Hardest Worker)
	SumGotMs       int64 // Σ in-hand intervals of this Player's confirmed Got it (Quickest Describer)
	GuessedCount   int   // confirmed Got it credited to this Player as Guesser (FFA only; Sharpest Guesser)
	SumGuessedMs   int64 // Σ in-hand intervals of this Player's confirmed Got it as Guesser (FFA; Lightning Guesser)
	// PenaltyCount is this Player's fumble tally (Butterfingers). In Hard mode it is folded from the
	// CONFIRMED recap log (penalty rows, so recap corrections adjust it); in Easy mode discards leave
	// no log row, so creditDiscard increments it live at discard time. A Game is one mode (frozen at
	// roster lock), so the two sources never mix.
	PenaltyCount int
	// BestDrawingPoints is the most sampled points in any single FINAL Round-2 drawing this Player
	// made (Picasso, issue 85). Captured at the word boundary from committedBufferPointCount(),
	// keeping the max; 0 outside Drawing mode. Online-only (the Local engine has no drawing telemetry).
	BestDrawingPoints int
	// MinGotRemainingMs is the least clock time left (server-owned, ADR 0002) at any confirmed Got it
	// this Player described — the clutchest buzzer-beater (Clutch, issue 85). 0 means "unset" (no
	// positive live capture); folded from confirmed got rows so a recap revert stops counting it.
	MinGotRemainingMs int64
}

func (t *gameTelemetry) ensure() {
	if t.entryStats == nil {
		t.entryStats = make(map[string]*entryTelemetry)
	}
	if t.describerStats == nil {
		t.describerStats = make(map[string]*describerTelemetry)
	}
}

func (t *gameTelemetry) entryStat(text string) *entryTelemetry {
	t.ensure()
	stat := t.entryStats[text]
	if stat == nil {
		stat = &entryTelemetry{}
		t.entryStats[text] = stat
	}
	return stat
}

func (t *gameTelemetry) describerStat(playerID string) *describerTelemetry {
	t.ensure()
	stat := t.describerStats[playerID]
	if stat == nil {
		stat = &describerTelemetry{}
		t.describerStats[playerID] = stat
	}
	return stat
}

// reset clears the accumulator for a new Play session. Mirrors emptyGameTelemetry() in TS.
func (t *gameTelemetry) reset() {
	t.entryStats = make(map[string]*entryTelemetry)
	t.describerStats = make(map[string]*describerTelemetry)
}

// creditDiscard credits one Easy-mode discard to a Describer's fumble tally (Butterfingers). Easy
// discards leave no recap-log row, so — unlike Hard-mode penalties, which fold at confirm — the
// discard command calls this live. Mirrors creditDiscard() in TS.
func (t *gameTelemetry) creditDiscard(describerID string) {
	if describerID == "" {
		return
	}
	t.describerStat(describerID).PenaltyCount++
}

// captureDrawingPoints records an in-hand Entry's FINAL drawing complexity (Picasso + Masterpiece,
// issue 85) as the max committed point count seen for that word and its Describer. Called at each
// word boundary just BEFORE clearStrokes wipes the per-Entry buffer (drawEntry, Turn end), so it
// snapshots the finished picture. A no-op when round/mode/pointCount indicate nothing to record.
// Online-only; the caller holds the registry lock.
func (t *gameTelemetry) captureDrawingPoints(
	round int,
	round2Mode Round2Mode,
	entryText string,
	describerID string,
	pointCount int,
) {
	if round != drawingRound || round2Mode != Round2ModeDrawing {
		return
	}
	if entryText == "" || pointCount == 0 {
		return
	}
	entry := t.entryStat(entryText)
	entry.DrawingPoints = max(entry.DrawingPoints, pointCount)
	if describerID != "" {
		descStat := t.describerStat(describerID)
		descStat.BestDrawingPoints = max(descStat.BestDrawingPoints, pointCount)
	}
}

// foldTurn folds the CONFIRMED Turn recap log into the Game-wide telemetry. Called at the top of
// confirmTurnClose, before clearRecap wipes the log — because it reads the final (post-revision)
// log, a recap correction (Got it↔missed↔penalty↔neutral) updates the tallies for free. Easy-mode
// discards leave no log row, so their in-hand interval is not counted (the surfaced metrics use
// Got-it intervals only; documented simplification). Mirrors foldTurnTelemetry() in TS.
//
//nolint:cyclop // one switch folds every confirmed outcome (got/missed/penalty/neutral) in one place
func (t *gameTelemetry) foldTurn(describerID string, log []turnLogEntry) {
	t.ensure()
	if describerID != "" {
		t.describerStat(describerID).TurnsDescribed++
	}
	for _, row := range log {
		entry := t.entryStat(row.Text)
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
			if describerID != "" {
				descStat := t.describerStat(describerID)
				descStat.GotCount++
				descStat.SumGotMs += row.InHandMs
				// Clutch (issue 85): least clock left at a confirmed Got it. Only live gots carry a
				// positive RemainingMs; a recap-credited missed→got row has 0 and is skipped, so Clutch
				// never rewards a buzzer that never rang.
				if row.RemainingMs > 0 &&
					(descStat.MinGotRemainingMs == 0 || row.RemainingMs < descStat.MinGotRemainingMs) {
					descStat.MinGotRemainingMs = row.RemainingMs
				}
			}
			// Free-for-all credits a specific Guesser (empty in Teams); folds into Sharpest Guesser
			// (count) and Lightning Guesser (average time).
			if row.GuesserID != "" {
				guesser := t.describerStat(row.GuesserID)
				guesser.GuessedCount++
				guesser.SumGuessedMs += row.InHandMs
			}
		case turnOutcomePenalty:
			// Hard-mode Penalty: credit the fumble to the describing Player (Butterfingers). Folded
			// from the confirmed log so a recap correction (penalty→got/neutral) stops counting it.
			// Easy-mode discards have no log row and are counted live via creditDiscard instead.
			if describerID != "" {
				t.describerStat(describerID).PenaltyCount++
			}
		case turnOutcomeMissed, turnOutcomeNeutral:
			// Draw counted; no guess/award credit. A missed row is the Turn timer expiring on the
			// in-hand Entry — with no skip/dismiss that is nearly every Turn, so it is not an award.
		}
	}
}

// captureUnguessedAtRoundEnd records Entries still unguessed when a Round or the Game ends (issue
// 79). Runs at a Round/Game boundary in confirmTurnClose after the Hat has settled; in normal play
// the Hat and Penalty hold are empty here, so this is a no-op. Meaningful only for dev-truncated or
// degenerate Games.
func (t *gameTelemetry) captureUnguessedAtRoundEnd(hat, penaltyHold []hatEntry) {
	t.ensure()
	for _, entry := range hat {
		t.entryStat(entry.Text).UnguessedEnd++
	}
	for _, entry := range penaltyHold {
		t.entryStat(entry.Text).UnguessedEnd++
	}
}

// Stat callout codes (issues 79, 80). The client maps each to an icon and an i18n label
// (flow.finished.stats.<code>).
const (
	statBestDescriber     = "bestDescriber"
	statQuickestDescriber = "quickestDescriber"
	statSharpestGuesser   = "sharpestGuesser"
	statHardestWorker     = "hardestWorker"
	statWordMachine       = "wordMachine"
	statLightningGuesser  = "lightningGuesser"
	statButterfingers     = "butterfingers"
	statClutch            = "clutch"
	statPicasso           = "picasso"
	statFastestGuess      = "fastestGuess"
	statSlowestGuess      = "slowestGuess"
	statHardestWord       = "hardestWord"
	statToughCookie       = "toughCookie"
	statMasterpiece       = "masterpiece"

	statFormatDurationMs = "durationMs"
	statFormatCount      = "count"
)

// buildGameStats assembles the Finished-screen stats/awards payload from the folded telemetry.
// Returns nil when there is nothing to show (a degenerate Game), so the field is omitted. Ties
// surface as co-winners. Entry text is exposed here only — at the Finished Stage (ADR 0002).
// Mirrors buildGameStats() in TS.
func (t *gameTelemetry) buildGameStats(players []*Player, sealedEntries []hatEntry) *gameStatsWire {
	t.ensure()
	// Player-subject awards first (they feed selectCallouts' distinct-Player coverage), then the
	// word-subject awards. Each builder returns nil when it has no winner and is skipped.
	builders := []func() *statCalloutWire{
		func() *statCalloutWire { return t.bestDescriberCallout(players) },
		func() *statCalloutWire { return t.quickestDescriberCallout(players) },
		func() *statCalloutWire { return t.sharpestGuesserCallout(players) },
		func() *statCalloutWire { return t.hardestWorkerCallout(players) },
		func() *statCalloutWire { return t.wordMachineCallout(players) },
		func() *statCalloutWire { return t.lightningGuesserCallout(players) },
		func() *statCalloutWire { return t.clutchCallout(players) },
		func() *statCalloutWire { return t.picassoCallout(players) },
		func() *statCalloutWire { return t.butterfingersCallout(players) },
		func() *statCalloutWire { return t.fastestGuessCallout(sealedEntries) },
		func() *statCalloutWire { return t.slowestGuessCallout(sealedEntries) },
		func() *statCalloutWire { return t.hardestWordCallout(sealedEntries) },
		func() *statCalloutWire { return t.toughCookieCallout(sealedEntries) },
		func() *statCalloutWire { return t.masterpieceCallout(sealedEntries) },
	}
	callouts := make([]statCalloutWire, 0, len(builders))
	for _, build := range builders {
		if c := build(); c != nil {
			callouts = append(callouts, *c)
		}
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
func (t *gameTelemetry) bestDescriberCallout(players []*Player) *statCalloutWire {
	type ranked struct {
		playerID string
		ratio    float64
		got      int
	}
	rows := make([]ranked, 0, len(t.describerStats))
	for playerID, stat := range t.describerStats {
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
	for _, player := range players {
		stat := t.describerStats[player.ID]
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

// quickestDescriberCallout awards the Player with the lowest average in-hand time across the Entries
// guessed while they described — the fastest at landing a word. Co-winners share the top (min) avg;
// the displayed value is that average in ms.
//
//nolint:cyclop // two passes (find the min average, then collect ties) like lightningGuesserCallout
func (t *gameTelemetry) quickestDescriberCallout(players []*Player) *statCalloutWire {
	var best float64
	found := false
	for _, stat := range t.describerStats {
		if stat.GotCount == 0 {
			continue
		}
		avg := float64(stat.SumGotMs) / float64(stat.GotCount)
		if !found || avg < best {
			best = avg
			found = true
		}
	}
	if !found {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		stat := t.describerStats[player.ID]
		if stat == nil || stat.GotCount == 0 {
			continue
		}
		if float64(stat.SumGotMs)/float64(stat.GotCount) == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statQuickestDescriber,
		Subjects:    subjects,
		Value:       floatPtr(best),
		ValueFormat: statFormatDurationMs,
	}
}

// sharpestGuesserCallout awards the Player credited with the most Got it as Guesser. Only Free-for-
// all attributes a Guesser (ADR 0008), so in Teams every GuessedCount is 0 and this is omitted.
func (t *gameTelemetry) sharpestGuesserCallout(players []*Player) *statCalloutWire {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.GuessedCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.GuessedCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statSharpestGuesser,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// hardestWorkerCallout awards the Player who described the most Turns. Co-winners share the top count.
func (t *gameTelemetry) hardestWorkerCallout(players []*Player) *statCalloutWire {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.TurnsDescribed)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.TurnsDescribed == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statHardestWorker,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// wordMachineCallout awards the Player who landed the most Entries as Describer, by RAW count (Best
// Describer normalizes per Turn; this rewards sheer volume, often a different Player). Co-winners
// share the top count.
func (t *gameTelemetry) wordMachineCallout(players []*Player) *statCalloutWire {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.GotCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.GotCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statWordMachine,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// lightningGuesserCallout awards the Player with the lowest average in-hand time across the Entries
// they guessed as Guesser — the fastest to call out a word. Only Free-for-all attributes a Guesser
// (ADR 0008), so in Teams every GuessedCount is 0 and this is omitted. Co-winners share the top
// (min) average; the displayed value is that average in ms.
//
//nolint:cyclop // two passes (find the min average, then collect ties) like quickestDescriberCallout
func (t *gameTelemetry) lightningGuesserCallout(players []*Player) *statCalloutWire {
	var best float64
	found := false
	for _, stat := range t.describerStats {
		if stat.GuessedCount == 0 {
			continue
		}
		avg := float64(stat.SumGuessedMs) / float64(stat.GuessedCount)
		if !found || avg < best {
			best = avg
			found = true
		}
	}
	if !found {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		stat := t.describerStats[player.ID]
		if stat == nil || stat.GuessedCount == 0 {
			continue
		}
		if float64(stat.SumGuessedMs)/float64(stat.GuessedCount) == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statLightningGuesser,
		Subjects:    subjects,
		Value:       floatPtr(best),
		ValueFormat: statFormatDurationMs,
	}
}

// butterfingersCallout awards the Player with the most fumbles (Hard-mode Penalties or Easy-mode
// discards; see describerTelemetry.PenaltyCount). Omitted when nobody fumbled. Co-winners share the
// top count.
func (t *gameTelemetry) butterfingersCallout(players []*Player) *statCalloutWire {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.PenaltyCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.PenaltyCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statButterfingers,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// clutchCallout awards the Player who landed a word with the least clock left — the coolest under
// pressure (issue 85). Co-winners share the top (min) remaining; the value is that remaining in ms.
// Omitted when nobody has a positive live capture (e.g. a Charades-heavy or degenerate Game).
func (t *gameTelemetry) clutchCallout(players []*Player) *statCalloutWire {
	var best int64
	found := false
	for _, stat := range t.describerStats {
		if stat.MinGotRemainingMs <= 0 {
			continue
		}
		if !found || stat.MinGotRemainingMs < best {
			best = stat.MinGotRemainingMs
			found = true
		}
	}
	if !found {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.MinGotRemainingMs == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statClutch,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatDurationMs,
	}
}

// picassoCallout awards the Player whose single most detailed Round-2 drawing had the most sampled
// points (issue 85). Online-only; omitted outside Drawing mode (every BestDrawingPoints is 0).
// Co-winners share the top count.
func (t *gameTelemetry) picassoCallout(players []*Player) *statCalloutWire {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.BestDrawingPoints)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.BestDrawingPoints == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &statCalloutWire{
		Code:        statPicasso,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// sortedEntryTexts returns Entry texts in a stable order (sealed-pool order) so extremum ties come
// out deterministically.
func (t *gameTelemetry) sortedEntryTexts(sealedEntries []hatEntry) []string {
	seen := make(map[string]bool, len(sealedEntries))
	out := make([]string, 0, len(t.entryStats))
	for _, entry := range sealedEntries {
		if t.entryStats[entry.Text] != nil && !seen[entry.Text] {
			seen[entry.Text] = true
			out = append(out, entry.Text)
		}
	}
	// Any texts not in the sealed pool (dev-seeded) trail, in map order (dev-only).
	for text := range t.entryStats {
		if !seen[text] {
			out = append(out, text)
		}
	}
	return out
}

// fastestGuessCallout picks the Entry with the single shortest winning in-hand interval.
func (t *gameTelemetry) fastestGuessCallout(sealedEntries []hatEntry) *statCalloutWire {
	return t.extremumGuessCallout(sealedEntries, statFastestGuess, true)
}

// slowestGuessCallout picks the Entry with the single longest winning in-hand interval.
func (t *gameTelemetry) slowestGuessCallout(sealedEntries []hatEntry) *statCalloutWire {
	return t.extremumGuessCallout(sealedEntries, statSlowestGuess, false)
}

//nolint:cyclop // two passes (find the extreme, then collect ties) over the guessed Entries
func (t *gameTelemetry) extremumGuessCallout(sealedEntries []hatEntry, code string, fastest bool) *statCalloutWire {
	texts := t.sortedEntryTexts(sealedEntries)
	var best int64
	found := false
	for _, text := range texts {
		stat := t.entryStats[text]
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
		stat := t.entryStats[text]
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
func (t *gameTelemetry) hardestWordCallout(sealedEntries []hatEntry) *statCalloutWire {
	texts := t.sortedEntryTexts(sealedEntries)
	var best float64
	found := false
	for _, text := range texts {
		stat := t.entryStats[text]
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
		stat := t.entryStats[text]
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

// toughCookieCallout picks the Entry drawn the most times across the Game — the word that kept
// coming back (issue 85). Uses the DrawCount attempt tally (one row per outcome). Co-winners share
// the top count.
func (t *gameTelemetry) toughCookieCallout(sealedEntries []hatEntry) *statCalloutWire {
	texts := t.sortedEntryTexts(sealedEntries)
	best := 0
	for _, text := range texts {
		best = max(best, t.entryStats[text].DrawCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, text := range texts {
		if t.entryStats[text].DrawCount == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &statCalloutWire{
		Code:        statToughCookie,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// masterpieceCallout picks the Entry whose final Round-2 drawing had the most sampled points (issue
// 85). Online-only; omitted outside Drawing mode (every DrawingPoints is 0). Co-winners share the
// top count.
func (t *gameTelemetry) masterpieceCallout(sealedEntries []hatEntry) *statCalloutWire {
	texts := t.sortedEntryTexts(sealedEntries)
	best := 0
	for _, text := range texts {
		best = max(best, t.entryStats[text].DrawingPoints)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]statSubjectWire, 0, 1)
	for _, text := range texts {
		if t.entryStats[text].DrawingPoints == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &statCalloutWire{
		Code:        statMasterpiece,
		Subjects:    subjects,
		Value:       floatPtr(float64(best)),
		ValueFormat: statFormatCount,
	}
}

// seedDemo fills the accumulator with representative fake data for the dev stats preview
// (DevDemoFinished). Fake entry words are obviously invented; awards key on real roster Player IDs.
//
//nolint:mnd // hand-picked fixture values for the dev-only stats preview, not domain constants
func (t *gameTelemetry) seedDemo(players []*Player, teamOrder []string, scores map[string]int) {
	t.entryStats = map[string]*entryTelemetry{
		"космодром":  {SumGuessMs: 2400, GuessCount: 3, DrawCount: 3, FastestMs: 700, SlowestMs: 1100, DrawingPoints: 342},
		"бутерброд":  {SumGuessMs: 34000, GuessCount: 2, DrawCount: 5, FastestMs: 12000, SlowestMs: 22000, DrawingPoints: 87},
		"парасолька": {SumGuessMs: 9000, GuessCount: 3, DrawCount: 4, FastestMs: 2000, SlowestMs: 4500, DrawingPoints: 218},
	}
	t.describerStats = map[string]*describerTelemetry{}
	for idx, player := range players {
		switch idx {
		case 0:
			t.describerStats[player.ID] = &describerTelemetry{
				GotCount: 9, TurnsDescribed: 3, SumGotMs: 45000,
				GuessedCount: 6, BestDrawingPoints: 218,
			}
		case 1:
			t.describerStats[player.ID] = &describerTelemetry{
				GotCount: 3, TurnsDescribed: 4, SumGotMs: 21000,
				GuessedCount: 2, MinGotRemainingMs: 700,
			}
		default:
			t.describerStats[player.ID] = &describerTelemetry{
				GotCount: 5, TurnsDescribed: 3, SumGotMs: 40000, GuessedCount: 4,
				BestDrawingPoints: 342, MinGotRemainingMs: 3000,
			}
		}
		if idx >= 2 {
			break
		}
	}
	for idx, unitID := range teamOrder {
		scores[unitID] = max(12-idx*3, 1)
	}
}
