package domain

// Fun-stats telemetry (issues 79, 80): per-Entry guessing timing and per-Player Describer awards,
// surfaced on the Finished screen. The server owns the clock (ADR 0002), so intervals are measured
// from authoritative server timestamps; the tallies are folded from the CONFIRMED Turn recap log at
// confirm (ADR 0010), never from live provisional outcomes. In-memory only (ADR 0001) — a server
// restart dropping the Game is acceptable. Entry text is kept server-side and assembled into the
// payload only at the Finished Stage; it is never broadcast or logged before the reveal (ADR 0012).
//
// Parity contract: hook semantics must stay aligned with web/src/local/engine/telemetry.ts (issue
// 86). The Local engine is already a standalone module; this file is the Go-side mirror.

// GameTelemetry holds per-Entry and per-Player fun-stats accumulators, owned by Game but opaque to
// the rule engine — play/recap/turn-close code interacts only through the hook methods below.
type GameTelemetry struct {
	entryStats     map[string]*EntryTelemetry
	describerStats map[string]*DescriberTelemetry
}

// EntryTelemetry aggregates one Entry's guessing history across the whole Game, keyed by Entry TEXT.
// Only in-hand intervals that ended in a confirmed Got it feed the guess metrics; Penalty-hold and
// inter-draw Hat time are excluded for free because each interval is measured per draw.
type EntryTelemetry struct {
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

// DescriberTelemetry aggregates one Player's per-Player awards across the Game. Despite the name it
// also carries the Player's guessing tally (GuessedCount) so the Finished-screen awards can all key
// off a single per-Player record; a Player who only ever guessed still gets a record here.
type DescriberTelemetry struct {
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

// StatSubject is what a Finished-screen callout is about (issues 79, 80): a Player (resolved to a
// nickname client-side) or a literal Entry text. Entry text appears only at the Finished Stage
// (ADR 0002).
type StatSubject struct {
	Kind     string
	PlayerID string // Kind == "player"
	Text     string // Kind == "entry"
}

// StatCallout is one award / fun-stat callout. Code selects the icon and i18n label; Subjects holds
// one winner or several co-winners on a tie.
type StatCallout struct {
	Code        string
	Subjects    []StatSubject
	Value       *float64
	ValueFormat string
}

// GameStats is the assembled awards result. It is the telemetry subsystem's own output type;
// gameStatsWire (wire_views.go) projects it onto the wire, so nothing in here has to know the JSON
// shape. The wire twins in wire.go carry the identical fields, which keeps the projection a plain
// conversion and stops either side drifting without a compile error.
type GameStats struct {
	Callouts []StatCallout
}

func (t *GameTelemetry) ensure() {
	if t.entryStats == nil {
		t.entryStats = make(map[string]*EntryTelemetry)
	}
	if t.describerStats == nil {
		t.describerStats = make(map[string]*DescriberTelemetry)
	}
}

func (t *GameTelemetry) entryStat(text string) *EntryTelemetry {
	t.ensure()
	stat := t.entryStats[text]
	if stat == nil {
		stat = &EntryTelemetry{}
		t.entryStats[text] = stat
	}
	return stat
}

func (t *GameTelemetry) describerStat(playerID string) *DescriberTelemetry {
	t.ensure()
	stat := t.describerStats[playerID]
	if stat == nil {
		stat = &DescriberTelemetry{}
		t.describerStats[playerID] = stat
	}
	return stat
}

// reset clears the accumulator for a new Play session. Mirrors emptyGameTelemetry() in TS.
func (t *GameTelemetry) reset() {
	t.entryStats = make(map[string]*EntryTelemetry)
	t.describerStats = make(map[string]*DescriberTelemetry)
}

// creditDiscard credits one Easy-mode discard to a Describer's fumble tally (Butterfingers). Easy
// discards leave no recap-log row, so — unlike Hard-mode penalties, which fold at confirm — the
// discard command calls this live. Mirrors creditDiscard() in TS.
func (t *GameTelemetry) creditDiscard(describerID string) {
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
func (t *GameTelemetry) captureDrawingPoints(
	round int,
	round2Mode Round2Mode,
	entryText string,
	describerID string,
	pointCount int,
) {
	if round != DrawingRound || round2Mode != Round2ModeDrawing {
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
// confirmTurnCloseLocked, before clearRecap wipes the log — because it reads the final (post-revision)
// log, a recap correction (Got it↔missed↔penalty↔neutral) updates the tallies for free. Easy-mode
// discards leave no log row, so their in-hand interval is not counted (the surfaced metrics use
// Got-it intervals only; documented simplification). Mirrors foldTurnTelemetry() in TS.
//
//nolint:cyclop // one switch folds every confirmed outcome (got/missed/penalty/neutral) in one place
func (t *GameTelemetry) foldTurn(describerID string, log []TurnLogEntry) {
	t.ensure()
	if describerID != "" {
		t.describerStat(describerID).TurnsDescribed++
	}
	for _, row := range log {
		entry := t.entryStat(row.Text)
		entry.DrawCount++
		switch row.Outcome {
		case TurnOutcomeGot:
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
		case TurnOutcomePenalty:
			// Hard-mode Penalty: credit the fumble to the describing Player (Butterfingers). Folded
			// from the confirmed log so a recap correction (penalty→got/neutral) stops counting it.
			// Easy-mode discards have no log row and are counted live via creditDiscard instead.
			if describerID != "" {
				t.describerStat(describerID).PenaltyCount++
			}
		case TurnOutcomeMissed, TurnOutcomeNeutral:
			// Draw counted; no guess/award credit. A missed row is the Turn timer expiring on the
			// in-hand Entry — with no skip/dismiss that is nearly every Turn, so it is not an award.
		}
	}
}

// captureUnguessedAtRoundEnd records Entries still unguessed when a Round or the Game ends (issue
// 79). Runs at a Round/Game boundary in confirmTurnCloseLocked after the Hat has settled; in normal play
// the Hat and Penalty hold are empty here, so this is a no-op. Meaningful only for dev-truncated or
// degenerate Games.
func (t *GameTelemetry) captureUnguessedAtRoundEnd(hat, penaltyHold []HatEntry) {
	t.ensure()
	for _, entry := range hat {
		t.entryStat(entry.Text).UnguessedEnd++
	}
	for _, entry := range penaltyHold {
		t.entryStat(entry.Text).UnguessedEnd++
	}
}

// Stat callout codes (issues 79, 80). The client maps each to an icon and an i18n label
// (flow.finished.stats.<code>), so these strings are wire vocabulary and change with the client.
const (
	StatBestDescriber     = "bestDescriber"
	StatQuickestDescriber = "quickestDescriber"
	StatSharpestGuesser   = "sharpestGuesser"
	StatHardestWorker     = "hardestWorker"
	StatWordMachine       = "wordMachine"
	StatLightningGuesser  = "lightningGuesser"
	StatButterfingers     = "butterfingers"
	StatClutch            = "clutch"
	StatPicasso           = "picasso"
	StatFastestGuess      = "fastestGuess"
	StatSlowestGuess      = "slowestGuess"
	StatHardestWord       = "hardestWord"
	StatToughCookie       = "toughCookie"
	StatMasterpiece       = "masterpiece"

	StatFormatDurationMs = "durationMs"
	StatFormatCount      = "count"
)

// buildGameStats assembles the Finished-screen stats/awards payload from the folded telemetry.
// Returns nil when there is nothing to show (a degenerate Game), so the field is omitted. Ties
// surface as co-winners. Entry text is exposed here only — at the Finished Stage (ADR 0002).
// Mirrors buildGameStats() in TS.
func (t *GameTelemetry) buildGameStats(players []*Player, sealedEntries []HatEntry) *GameStats {
	t.ensure()
	// Player-subject awards first (they feed selectCallouts' distinct-Player coverage), then the
	// word-subject awards. Each builder returns nil when it has no winner and is skipped.
	builders := []func() *StatCallout{
		func() *StatCallout { return t.bestDescriberCallout(players) },
		func() *StatCallout { return t.quickestDescriberCallout(players) },
		func() *StatCallout { return t.sharpestGuesserCallout(players) },
		func() *StatCallout { return t.hardestWorkerCallout(players) },
		func() *StatCallout { return t.wordMachineCallout(players) },
		func() *StatCallout { return t.lightningGuesserCallout(players) },
		func() *StatCallout { return t.clutchCallout(players) },
		func() *StatCallout { return t.picassoCallout(players) },
		func() *StatCallout { return t.butterfingersCallout(players) },
		func() *StatCallout { return t.fastestGuessCallout(sealedEntries) },
		func() *StatCallout { return t.slowestGuessCallout(sealedEntries) },
		func() *StatCallout { return t.hardestWordCallout(sealedEntries) },
		func() *StatCallout { return t.toughCookieCallout(sealedEntries) },
		func() *StatCallout { return t.masterpieceCallout(sealedEntries) },
	}
	callouts := make([]StatCallout, 0, len(builders))
	for _, build := range builders {
		if c := build(); c != nil {
			callouts = append(callouts, *c)
		}
	}
	if len(callouts) == 0 {
		return nil
	}
	return &GameStats{Callouts: callouts}
}

func playerSubject(playerID string) StatSubject {
	return StatSubject{Kind: "player", PlayerID: playerID}
}

func entrySubject(text string) StatSubject {
	return StatSubject{Kind: "entry", Text: text}
}

// bestDescriberCallout ranks Players by Entries guessed while describing, normalized per Turn
// described so it is not merely "described most often" — co-winners share the top ratio. The
// displayed value is the raw Got count.
func (t *GameTelemetry) bestDescriberCallout(players []*Player) *StatCallout {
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
	subjects := make([]StatSubject, 0, 1)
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
	return &StatCallout{
		Code:        StatBestDescriber,
		Subjects:    subjects,
		Value:       new(float64(topGot)),
		ValueFormat: StatFormatCount,
	}
}

// quickestDescriberCallout awards the Player with the lowest average in-hand time across the Entries
// guessed while they described — the fastest at landing a word. Co-winners share the top (min) avg;
// the displayed value is that average in ms.
//
//nolint:cyclop // two passes (find the min average, then collect ties) like lightningGuesserCallout
func (t *GameTelemetry) quickestDescriberCallout(players []*Player) *StatCallout {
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
	subjects := make([]StatSubject, 0, 1)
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
	return &StatCallout{
		Code:        StatQuickestDescriber,
		Subjects:    subjects,
		Value:       new(best),
		ValueFormat: StatFormatDurationMs,
	}
}

// sharpestGuesserCallout awards the Player credited with the most Got it as Guesser. Only Free-for-
// all attributes a Guesser (ADR 0008), so in Teams every GuessedCount is 0 and this is omitted.
func (t *GameTelemetry) sharpestGuesserCallout(players []*Player) *StatCallout {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.GuessedCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.GuessedCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &StatCallout{
		Code:        StatSharpestGuesser,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// hardestWorkerCallout awards the Player who described the most Turns. Co-winners share the top count.
func (t *GameTelemetry) hardestWorkerCallout(players []*Player) *StatCallout {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.TurnsDescribed)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.TurnsDescribed == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &StatCallout{
		Code:        StatHardestWorker,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// wordMachineCallout awards the Player who landed the most Entries as Describer, by RAW count (Best
// Describer normalizes per Turn; this rewards sheer volume, often a different Player). Co-winners
// share the top count.
func (t *GameTelemetry) wordMachineCallout(players []*Player) *StatCallout {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.GotCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.GotCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &StatCallout{
		Code:        StatWordMachine,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// lightningGuesserCallout awards the Player with the lowest average in-hand time across the Entries
// they guessed as Guesser — the fastest to call out a word. Only Free-for-all attributes a Guesser
// (ADR 0008), so in Teams every GuessedCount is 0 and this is omitted. Co-winners share the top
// (min) average; the displayed value is that average in ms.
//
//nolint:cyclop // two passes (find the min average, then collect ties) like quickestDescriberCallout
func (t *GameTelemetry) lightningGuesserCallout(players []*Player) *StatCallout {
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
	subjects := make([]StatSubject, 0, 1)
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
	return &StatCallout{
		Code:        StatLightningGuesser,
		Subjects:    subjects,
		Value:       new(best),
		ValueFormat: StatFormatDurationMs,
	}
}

// butterfingersCallout awards the Player with the most fumbles (Hard-mode Penalties or Easy-mode
// discards; see DescriberTelemetry.PenaltyCount). Omitted when nobody fumbled. Co-winners share the
// top count.
func (t *GameTelemetry) butterfingersCallout(players []*Player) *StatCallout {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.PenaltyCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.PenaltyCount == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &StatCallout{
		Code:        StatButterfingers,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// clutchCallout awards the Player who landed a word with the least clock left — the coolest under
// pressure (issue 85). Co-winners share the top (min) remaining; the value is that remaining in ms.
// Omitted when nobody has a positive live capture (e.g. a Charades-heavy or degenerate Game).
func (t *GameTelemetry) clutchCallout(players []*Player) *StatCallout {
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
	subjects := make([]StatSubject, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.MinGotRemainingMs == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &StatCallout{
		Code:        StatClutch,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatDurationMs,
	}
}

// picassoCallout awards the Player whose single most detailed Round-2 drawing had the most sampled
// points (issue 85). Online-only; omitted outside Drawing mode (every BestDrawingPoints is 0).
// Co-winners share the top count.
func (t *GameTelemetry) picassoCallout(players []*Player) *StatCallout {
	best := 0
	for _, stat := range t.describerStats {
		best = max(best, stat.BestDrawingPoints)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, player := range players {
		if stat := t.describerStats[player.ID]; stat != nil && stat.BestDrawingPoints == best {
			subjects = append(subjects, playerSubject(player.ID))
		}
	}
	if len(subjects) == 0 {
		return nil
	}
	return &StatCallout{
		Code:        StatPicasso,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// sortedEntryTexts returns Entry texts in a stable order (sealed-pool order) so extremum ties come
// out deterministically.
func (t *GameTelemetry) sortedEntryTexts(sealedEntries []HatEntry) []string {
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
func (t *GameTelemetry) fastestGuessCallout(sealedEntries []HatEntry) *StatCallout {
	return t.extremumGuessCallout(sealedEntries, StatFastestGuess, true)
}

// slowestGuessCallout picks the Entry with the single longest winning in-hand interval.
func (t *GameTelemetry) slowestGuessCallout(sealedEntries []HatEntry) *StatCallout {
	return t.extremumGuessCallout(sealedEntries, StatSlowestGuess, false)
}

//nolint:cyclop // two passes (find the extreme, then collect ties) over the guessed Entries
func (t *GameTelemetry) extremumGuessCallout(sealedEntries []HatEntry, code string, fastest bool) *StatCallout {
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
	subjects := make([]StatSubject, 0, 1)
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
	return &StatCallout{
		Code:        code,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatDurationMs,
	}
}

// hardestWordCallout picks the Entry with the highest average time-to-guess across the Rounds it
// was guessed in.
func (t *GameTelemetry) hardestWordCallout(sealedEntries []HatEntry) *StatCallout {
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
	subjects := make([]StatSubject, 0, 1)
	for _, text := range texts {
		stat := t.entryStats[text]
		if stat.GuessCount == 0 {
			continue
		}
		if float64(stat.SumGuessMs)/float64(stat.GuessCount) == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &StatCallout{
		Code:        StatHardestWord,
		Subjects:    subjects,
		Value:       new(best),
		ValueFormat: StatFormatDurationMs,
	}
}

// toughCookieCallout picks the Entry drawn the most times across the Game — the word that kept
// coming back (issue 85). Uses the DrawCount attempt tally (one row per outcome). Co-winners share
// the top count.
func (t *GameTelemetry) toughCookieCallout(sealedEntries []HatEntry) *StatCallout {
	texts := t.sortedEntryTexts(sealedEntries)
	best := 0
	for _, text := range texts {
		best = max(best, t.entryStats[text].DrawCount)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, text := range texts {
		if t.entryStats[text].DrawCount == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &StatCallout{
		Code:        StatToughCookie,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// masterpieceCallout picks the Entry whose final Round-2 drawing had the most sampled points (issue
// 85). Online-only; omitted outside Drawing mode (every DrawingPoints is 0). Co-winners share the
// top count.
func (t *GameTelemetry) masterpieceCallout(sealedEntries []HatEntry) *StatCallout {
	texts := t.sortedEntryTexts(sealedEntries)
	best := 0
	for _, text := range texts {
		best = max(best, t.entryStats[text].DrawingPoints)
	}
	if best == 0 {
		return nil
	}
	subjects := make([]StatSubject, 0, 1)
	for _, text := range texts {
		if t.entryStats[text].DrawingPoints == best {
			subjects = append(subjects, entrySubject(text))
		}
	}
	return &StatCallout{
		Code:        StatMasterpiece,
		Subjects:    subjects,
		Value:       new(float64(best)),
		ValueFormat: StatFormatCount,
	}
}

// seedDemo fills the accumulator with representative fake data for the dev stats preview
// (DevDemoFinished). Fake entry words are obviously invented; awards key on real roster Player IDs.
//
//nolint:mnd // hand-picked fixture values for the dev-only stats preview, not domain constants
func (t *GameTelemetry) seedDemo(players []*Player, teamOrder []string, scores map[string]int) {
	t.entryStats = map[string]*EntryTelemetry{
		"космодром":  {SumGuessMs: 2400, GuessCount: 3, DrawCount: 3, FastestMs: 700, SlowestMs: 1100, DrawingPoints: 342},
		"бутерброд":  {SumGuessMs: 34000, GuessCount: 2, DrawCount: 5, FastestMs: 12000, SlowestMs: 22000, DrawingPoints: 87},
		"парасолька": {SumGuessMs: 9000, GuessCount: 3, DrawCount: 4, FastestMs: 2000, SlowestMs: 4500, DrawingPoints: 218},
	}
	t.describerStats = map[string]*DescriberTelemetry{}
	for idx, player := range players {
		switch idx {
		case 0:
			t.describerStats[player.ID] = &DescriberTelemetry{
				GotCount: 9, TurnsDescribed: 3, SumGotMs: 45000,
				GuessedCount: 6, BestDrawingPoints: 218,
			}
		case 1:
			t.describerStats[player.ID] = &DescriberTelemetry{
				GotCount: 3, TurnsDescribed: 4, SumGotMs: 21000,
				GuessedCount: 2, MinGotRemainingMs: 700,
			}
		default:
			t.describerStats[player.ID] = &DescriberTelemetry{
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

// --- Fold hooks on Game (issue 87) -------------------------------------------------------
//
// The accumulator is an unexported field, so these are the whole surface the rules and the
// projection above reach it through. They take no arguments: every input is already on the
// receiver, which is what makes the hooks narrow enough to be worth having -- the caller cannot
// fold one Game's log into another Game's tallies.

// ResetTelemetry starts a fresh accumulator for a new Play session.
func (g *Game) ResetTelemetry() { g.telemetry.reset() }

// CreditDescriberDiscard tallies an Easy-mode discard against the current Describer (issue 85).
// Easy discards are counted live because they have no recap row to fold later (ADR 0014).
func (g *Game) CreditDescriberDiscard() { g.telemetry.creditDiscard(g.DescriberID) }

// FoldConfirmedTurn folds the CONFIRMED Turn recap log into the tallies. Recap is the scoring
// authority (ADR 0010), so this runs at confirm and never on live provisional outcomes -- which
// is what makes a Describer's recap correction update the awards.
func (g *Game) FoldConfirmedTurn() { g.telemetry.foldTurn(g.DescriberID, g.TurnLog) }

// CaptureUnguessedAtRoundEnd records the Entries still unguessed as a Round closes, from both the
// Hat and the Penalty hold, before the Hat refills (issue 79).
func (g *Game) CaptureUnguessedAtRoundEnd() {
	g.telemetry.captureUnguessedAtRoundEnd(g.Hat, g.PenaltyHold)
}

// BuildStats assembles the Finished-screen awards. Per-Entry text is assembled here only: the
// Game is over and every Entry is revealed (ADR 0002, 0012). It returns nil when nothing was
// recorded.
func (g *Game) BuildStats() *GameStats {
	return g.telemetry.buildGameStats(g.Players, g.SealedEntries)
}

// SeedDemoTelemetry fills the accumulator with plausible awards for developer mode (ADR 0017),
// so the Finished screen can be inspected without playing a Game out.
func (g *Game) SeedDemoTelemetry() { g.telemetry.seedDemo(g.Players, g.TeamOrder, g.Scores) }
