package registry

// Cross-engine parity harness — Go side (issue 86). Replays each golden gameplay script in
// ../testdata/parity/scripts/ through the Online rule engine and asserts the normalized outcome
// matches ../testdata/parity/expectations/. The Vitest suite web/src/local/parity.test.ts replays
// the SAME scripts through the Local engine and asserts the SAME expectation, so a divergence in
// either engine fails whichever side drifted. See ../testdata/parity/README.md.
//
// The online engine is treated as the authority for regenerating expectations:
//
//	HAT_PARITY_UPDATE=1 go test ./server/registry -run TestParity
//
// Determinism comes from the existing injected seams (ADR 0015 rotation shuffle, the Hat shuffle
// seam, and Registry.now); no production behavior changes.

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

const (
	parityScriptsDir      = "../../testdata/parity/scripts"
	parityExpectationsDir = "../../testdata/parity/expectations"
)

// parityBase is an arbitrary wall-clock anchor; only the per-command deltas matter.
var parityBase = time.Unix(1_700_000_000, 0).UTC()

type parityScript struct {
	Description         string              `json:"description"`
	PlayFormat          string              `json:"playFormat"`
	PenaltyMode         string              `json:"penaltyMode"`
	Round2Mode          string              `json:"round2Mode"`
	TurnDurationsSec    []int               `json:"turnDurationsSec"`
	Players             []string            `json:"players"`
	Teams               map[string][]string `json:"teams"`
	Entries             []parityEntry       `json:"entries"`
	RotationPermutation string              `json:"rotationPermutation"`
	Commands            []parityCommand     `json:"commands"`
}

type parityEntry struct {
	By   string `json:"by"`
	Text string `json:"text"`
}

type parityCommand struct {
	At          *int64            `json:"at"`
	Do          string            `json:"do"`
	Guesser     string            `json:"guesser"`
	ExpectError string            `json:"expectError"`
	Rows        []parityReviseRow `json:"rows"`
}

type parityReviseRow struct {
	Entry   string `json:"entry"`
	Outcome string `json:"outcome"`
	Guesser string `json:"guesser"`
}

// parityOutcome is the normalized, engine-agnostic snapshot compared across both suites. Every
// identifier is logical: units by Team name (Teams) or nickname (FFA), entries by text, callout
// subjects by nickname / entry text.
type parityOutcome struct {
	Stage            string           `json:"stage"`
	Round            int              `json:"round"`
	Phase            string           `json:"phase"`
	Describer        string           `json:"describer"`
	CarryRemainingMs int64            `json:"carryRemainingMs"`
	Scores           map[string]int   `json:"scores"`
	RoundScores      []map[string]int `json:"roundScores"`
	Hat              []string         `json:"hat"`
	PenaltyHold      []string         `json:"penaltyHold"`
	TurnLog          []parityTurnRow  `json:"turnLog"`
	Callouts         []parityCallout  `json:"callouts,omitempty"`
}

// parityTurnRow is one recap-log row in logical terms; the log is non-empty only while a Turn is
// being recapped (it clears on confirm), so most scripts end with an empty log.
type parityTurnRow struct {
	Entry   string `json:"entry"`
	Outcome string `json:"outcome"`
	Guesser string `json:"guesser,omitempty"`
}

type parityCallout struct {
	Code        string   `json:"code"`
	Subjects    []string `json:"subjects"`
	Value       *float64 `json:"value,omitempty"`
	ValueFormat string   `json:"valueFormat,omitempty"`
}

func TestParity(t *testing.T) {
	t.Parallel()
	scripts, err := filepath.Glob(filepath.Join(parityScriptsDir, "*.json"))
	if err != nil {
		t.Fatalf("glob scripts: %v", err)
	}
	if len(scripts) == 0 {
		t.Fatal("no parity scripts found")
	}
	update := os.Getenv("HAT_PARITY_UPDATE") != ""
	for _, path := range scripts {
		name := strings.TrimSuffix(filepath.Base(path), ".json")
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			script := loadParityScript(t, path)
			got := replayParityScript(t, script)
			expectPath := filepath.Join(parityExpectationsDir, name+".json")
			if update {
				writeParityExpectation(t, expectPath, got)
				return
			}
			want := loadParityExpectation(t, expectPath)
			assertParityEqual(t, want, got)
		})
	}
}

func loadParityScript(t *testing.T, path string) parityScript {
	t.Helper()
	raw, err := os.ReadFile(path) //nolint:gosec // committed fixture paths under testdata/
	if err != nil {
		t.Fatalf("read script: %v", err)
	}
	var script parityScript
	if err := json.Unmarshal(raw, &script); err != nil {
		t.Fatalf("parse script %s: %v", path, err)
	}
	return script
}

func loadParityExpectation(t *testing.T, path string) parityOutcome {
	t.Helper()
	raw, err := os.ReadFile(path) //nolint:gosec // committed fixture paths under testdata/
	if err != nil {
		t.Fatalf("read expectation %s: %v (regenerate with HAT_PARITY_UPDATE=1)", path, err)
	}
	var want parityOutcome
	if err := json.Unmarshal(raw, &want); err != nil {
		t.Fatalf("parse expectation %s: %v", path, err)
	}
	return want
}

func writeParityExpectation(t *testing.T, path string, outcome parityOutcome) {
	t.Helper()
	raw, err := json.MarshalIndent(outcome, "", "  ")
	if err != nil {
		t.Fatalf("marshal expectation: %v", err)
	}
	if err := os.WriteFile(path, append(raw, '\n'), 0o644); err != nil { //nolint:gosec // fixture
		t.Fatalf("write expectation %s: %v", path, err)
	}
	t.Logf("wrote %s", path)
}

// parityRig drives one script and tracks the logical<->engine id maps needed to normalize output.
type parityRig struct {
	reg        *Registry
	gameID     string
	now        time.Time
	nickToID   map[string]string
	idToNick   map[string]string
	teamNameID map[string]string
	idToUnit   map[string]string // unit id (team or player) -> logical label
	teams      bool
}

func replayParityScript(t *testing.T, script parityScript) parityOutcome {
	t.Helper()
	rig := &parityRig{
		nickToID:   map[string]string{},
		idToNick:   map[string]string{},
		teamNameID: map[string]string{},
		idToUnit:   map[string]string{},
		teams:      script.PlayFormat != "freeForAll",
	}
	rig.now = parityBase
	reg := NewRegistry(
		WithClock(func() time.Time { return rig.now }),
		WithShuffle(func(int, func(i, j int)) {}), // identity Hat order = submission order
		WithOrderShuffle(rotationPermutation(t, script.RotationPermutation)),
	)
	rig.reg = reg

	rig.setup(t, script)
	for i, cmd := range script.Commands {
		rig.runCommand(t, i, cmd)
	}
	return rig.normalize(t)
}

func rotationPermutation(t *testing.T, name string) func(n int, swap func(i, j int)) {
	t.Helper()
	switch name {
	case "", "identity":
		return func(int, func(i, j int)) {}
	case "reverse":
		return reverseShuffle
	case "swapFirstTwo":
		return swapFirstTwoShuffle
	default:
		t.Fatalf("unknown rotationPermutation %q", name)
		return nil
	}
}

func (rig *parityRig) setup(t *testing.T, script parityScript) {
	t.Helper()
	game, err := rig.reg.Create()
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	rig.gameID = game.ID

	rig.applyGameSettings(t, game, script)

	rig.joinPlayers(t, script)

	if !rig.teams {
		if _, err := rig.reg.SetPlayFormat(rig.gameID, asHost(t, rig.reg, rig.gameID), "freeForAll"); err != nil {
			t.Fatalf("SetPlayFormat: %v", err)
		}
	}

	if rig.teams {
		rig.assignTeams(t, game, script)
	}

	if _, _, _, err := rig.reg.LockRoster(rig.gameID, asHost(t, rig.reg, rig.gameID)); err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
	for _, entry := range script.Entries {
		if _, err := rig.reg.SubmitEntry(rig.gameID, rig.nickToID[entry.By], entry.Text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", entry.Text, err)
		}
	}
	if _, err := rig.reg.StartPlay(rig.gameID, asHost(t, rig.reg, rig.gameID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
}

// applyGameSettings freezes settings before roster lock (they lock with the roster, ADR 0014); set
// on the struct directly to mirror the Local engine's setup, which configures the same fields
// pre-lock.
func (rig *parityRig) applyGameSettings(t *testing.T, game *domain.Game, script parityScript) {
	t.Helper()
	if script.TurnDurationsSec != nil {
		turns, err := domain.LobbyTurnDurations(script.TurnDurationsSec)
		if err != nil {
			t.Fatalf("turnDurationsSec %v: %v", script.TurnDurationsSec, err)
		}
		game.TurnDurations = turns
	}
	switch script.Round2Mode {
	case "", "charades":
		game.Round2Mode = domain.Round2ModeCharades
	case "drawing":
		game.Round2Mode = domain.Round2ModeDrawing
	default:
		t.Fatalf("unknown round2Mode %q", script.Round2Mode)
	}
	switch script.PenaltyMode {
	case "", "easy":
		game.PenaltyMode = domain.PenaltyModeEasy
	case "hard":
		game.PenaltyMode = domain.PenaltyModeHard
	default:
		t.Fatalf("unknown penaltyMode %q", script.PenaltyMode)
	}
}

func (rig *parityRig) joinPlayers(t *testing.T, script parityScript) {
	t.Helper()
	for _, nick := range script.Players {
		res, err := rig.reg.Join(rig.gameID, nick, "", "")
		if err != nil {
			t.Fatalf("Join %q: %v", nick, err)
		}
		rig.nickToID[nick] = res.Player.ID
		rig.idToNick[res.Player.ID] = nick
		if !rig.teams {
			rig.idToUnit[res.Player.ID] = nick
		}
	}
}

func (rig *parityRig) assignTeams(t *testing.T, game *domain.Game, script parityScript) {
	t.Helper()
	for _, team := range game.Teams {
		rig.teamNameID[team.Name] = team.ID
		rig.idToUnit[team.ID] = team.Name
	}
	for teamName, members := range script.Teams {
		teamID, ok := rig.teamNameID[teamName]
		if !ok {
			t.Fatalf("unknown team %q", teamName)
		}
		for _, nick := range members {
			if _, err := rig.reg.PickTeam(rig.gameID, rig.nickToID[nick], teamID); err != nil {
				t.Fatalf("PickTeam %q->%q: %v", nick, teamName, err)
			}
		}
	}
}

func (rig *parityRig) game() *domain.Game { return rig.reg.Get(rig.gameID) }

func (rig *parityRig) advanceClock(cmd parityCommand) {
	if cmd.At != nil {
		rig.now = parityBase.Add(time.Duration(*cmd.At) * time.Millisecond)
	}
}

func (rig *parityRig) runCommand(t *testing.T, idx int, cmd parityCommand) {
	t.Helper()
	rig.advanceClock(cmd)
	describer := rig.game().DescriberID
	handled, err := rig.runPlayCommand(describer, cmd)
	if !handled {
		handled, err = rig.runRecapCommand(t, describer, cmd)
	}
	if !handled {
		t.Fatalf("cmd %d: unknown do %q", idx, cmd.Do)
	}
	if cmd.ExpectError != "" {
		if err == nil {
			t.Fatalf("cmd %d %s: want error %s, got nil", idx, cmd.Do, cmd.ExpectError)
		}
		code, ok := domain.ErrorCode(err)
		if !ok {
			code = err.Error()
		}
		if code != cmd.ExpectError {
			t.Fatalf("cmd %d %s: error %q, want %s", idx, cmd.Do, code, cmd.ExpectError)
		}
		return
	}
	if err != nil {
		t.Fatalf("cmd %d %s: %v", idx, cmd.Do, err)
	}
}

// runPlayCommand handles the in-Turn verbs; returns handled=false so runCommand can try the recap
// verbs next.
func (rig *parityRig) runPlayCommand(describer string, cmd parityCommand) (bool, error) {
	switch cmd.Do {
	case "startTurn":
		_, err := rig.reg.StartTurn(rig.gameID, describer)
		return true, err
	case "gotIt":
		guesser := ""
		if !rig.teams {
			guesser = rig.nickToID[cmd.Guesser]
		}
		_, err := rig.reg.GotIt(rig.gameID, describer, guesser)
		return true, err
	case "penalty":
		_, err := rig.reg.Penalty(rig.gameID, describer)
		return true, err
	case "timeout":
		rig.reg.ExpireTurns(rig.now)
		return true, nil
	default:
		return false, nil
	}
}

// runRecapCommand handles the recap / round-boundary verbs.
func (rig *parityRig) runRecapCommand(t *testing.T, describer string, cmd parityCommand) (bool, error) {
	t.Helper()
	switch cmd.Do {
	case "revise":
		revs := make([]domain.TurnRevision, 0, len(cmd.Rows))
		for _, row := range cmd.Rows {
			revs = append(revs, domain.TurnRevision{
				EntryID:   rig.turnLogEntryID(t, row.Entry),
				Outcome:   row.Outcome,
				GuesserID: rig.nickToID[row.Guesser],
			})
		}
		_, err := rig.reg.ReviseTurnOutcome(rig.gameID, describer, revs)
		return true, err
	case "confirmRecap":
		_, err := rig.reg.ConfirmTurnRecap(rig.gameID, describer)
		return true, err
	case "advanceIntermission":
		rig.reg.AdvanceIntermissions(rig.now)
		return true, nil
	case "startNextRound":
		_, err := rig.reg.StartNextRound(rig.gameID)
		return true, err
	default:
		return false, nil
	}
}

func (rig *parityRig) turnLogEntryID(t *testing.T, text string) string {
	t.Helper()
	for _, row := range rig.game().TurnLog {
		if row.Text == text {
			return row.EntryID
		}
	}
	t.Fatalf("revise: entry %q not in turn log", text)
	return ""
}

func (rig *parityRig) normalize(t *testing.T) parityOutcome {
	t.Helper()
	game := rig.game()
	out := parityOutcome{
		Stage:            game.Stage.String(),
		Round:            game.Round,
		Phase:            game.Phase.String(),
		Describer:        rig.idToNick[game.DescriberID],
		CarryRemainingMs: game.CarryRemaining.Milliseconds(),
		Scores:           rig.unitMap(game.Scores),
		RoundScores:      rig.unitMaps(game.RoundScores),
		Hat:              parityHatTexts(game.Hat),
		PenaltyHold:      parityHatTexts(game.PenaltyHold),
		TurnLog:          rig.turnLogRows(game.TurnLog),
	}
	// A finished Game has no live Turn; blank the turn-scoped fields so the two engines aren't
	// compared on residual pointers they leave behind differently.
	if game.Stage == domain.StageFinished {
		out.Phase = ""
		out.Describer = ""
		out.Callouts = rig.normalizeCallouts(game.BuildStats())
	}
	return out
}

func (rig *parityRig) unitMap(scores map[string]int) map[string]int {
	out := make(map[string]int, len(scores))
	for id, score := range scores {
		out[rig.idToUnit[id]] = score
	}
	return out
}

func (rig *parityRig) unitMaps(rounds []map[string]int) []map[string]int {
	if len(rounds) == 0 {
		return nil
	}
	out := make([]map[string]int, 0, len(rounds))
	for _, round := range rounds {
		out = append(out, rig.unitMap(round))
	}
	return out
}

func (rig *parityRig) turnLogRows(log []domain.TurnLogEntry) []parityTurnRow {
	rows := make([]parityTurnRow, 0, len(log))
	for _, row := range log {
		rows = append(rows, parityTurnRow{
			Entry:   row.Text,
			Outcome: row.Outcome,
			Guesser: rig.idToNick[row.GuesserID],
		})
	}
	return rows
}

func parityHatTexts(entries []domain.HatEntry) []string {
	out := make([]string, 0, len(entries))
	for _, entry := range entries {
		out = append(out, entry.Text)
	}
	sort.Strings(out)
	return out
}

func (rig *parityRig) normalizeCallouts(stats *domain.GameStats) []parityCallout {
	if stats == nil {
		return nil
	}
	out := make([]parityCallout, 0, len(stats.Callouts))
	for _, callout := range stats.Callouts {
		subjects := make([]string, 0, len(callout.Subjects))
		for _, subject := range callout.Subjects {
			if subject.Kind == "player" {
				subjects = append(subjects, rig.idToNick[subject.PlayerID])
			} else {
				subjects = append(subjects, subject.Text)
			}
		}
		out = append(out, parityCallout{
			Code:        callout.Code,
			Subjects:    subjects,
			Value:       callout.Value,
			ValueFormat: callout.ValueFormat,
		})
	}
	return out
}

func assertParityEqual(t *testing.T, want, got parityOutcome) {
	t.Helper()
	wantJSON, err := json.MarshalIndent(want, "", "  ")
	if err != nil {
		t.Fatalf("marshal want: %v", err)
	}
	gotJSON, err := json.MarshalIndent(got, "", "  ")
	if err != nil {
		t.Fatalf("marshal got: %v", err)
	}
	if string(wantJSON) != string(gotJSON) {
		t.Fatalf("parity mismatch\n--- want ---\n%s\n--- got ---\n%s", wantJSON, gotJSON)
	}
}
