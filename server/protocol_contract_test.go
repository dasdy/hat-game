package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// updateGolden regenerates the checked-in contract fixtures.
var updateGolden = flag.Bool("update", false, "rewrite golden protocol fixtures")

const (
	protocolVocabPath         = "../testdata/protocol_vocab.json"
	errorCodesPath            = "../testdata/error_codes.json"
	protocolFixtureLobbyPath  = "../testdata/protocol_fixtures/lobby.json"
	protocolFixtureSubmitPath = "../testdata/protocol_fixtures/submission.json"
	protocolFixturePlayPath   = "../testdata/protocol_fixtures/play_turn.json"

	protocolFixtureIntermissionPath = "../testdata/protocol_fixtures/intermission.json"
	protocolFixtureFinishedPath     = "../testdata/protocol_fixtures/finished.json"
	translateAPIErrorPath           = "../web/src/i18n/translateApiError.ts"
)

type protocolVocab struct {
	ServerEvents   []string `json:"serverEvents"`
	ClientCommands []string `json:"clientCommands"`
}

type errorCodesManifest struct {
	ServerCodes       []string `json:"serverCodes"`
	UntranslatedCodes []string `json:"untranslatedCodes"`
	ClientOnlyCodes   []string `json:"clientOnlyCodes"`
}

type protocolFixtureFile struct {
	Description string            `json:"description"`
	Stage       string            `json:"stage"`
	Events      []json.RawMessage `json:"events"`
	Commands    []json.RawMessage `json:"commands"`
}

func renderProtocolVocabJSON() string {
	vocab := protocolVocab{
		ServerEvents:   serverEventTypes(),
		ClientCommands: clientCommandTypes(),
	}
	raw, err := json.MarshalIndent(vocab, "", "  ")
	if err != nil {
		panic(err)
	}
	return string(raw) + "\n"
}

func renderErrorCodesJSON() string {
	untranslated := make([]string, 0, len(untranslatedErrorCodes()))
	for code := range untranslatedErrorCodes() {
		untranslated = append(untranslated, code)
	}
	sort.Strings(untranslated)

	clientOnly := make([]string, 0, len(clientOnlyErrorCodes()))
	for code := range clientOnlyErrorCodes() {
		clientOnly = append(clientOnly, code)
	}
	sort.Strings(clientOnly)

	manifest := errorCodesManifest{
		ServerCodes:       wireErrorCodes(),
		UntranslatedCodes: untranslated,
		ClientOnlyCodes:   clientOnly,
	}
	raw, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		panic(err)
	}
	return string(raw) + "\n"
}

func writeGoldenOrAssert(t *testing.T, path, want string) {
	t.Helper()
	if *updateGolden {
		if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
			t.Fatalf("mkdir %s: %v", filepath.Dir(path), err)
		}
		if err := os.WriteFile(path, []byte(want), 0o600); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		return
	}
	got, err := os.ReadFile(path) //nolint:gosec // committed golden paths under testdata/
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	if string(got) != want {
		t.Fatalf("%s is stale; regenerate with: go test ./server -run TestProtocol -update", path)
	}
}

func TestProtocolVocabManifestInSync(t *testing.T) {
	t.Parallel()
	writeGoldenOrAssert(t, protocolVocabPath, renderProtocolVocabJSON())
}

func TestServerEventTypesDerivedFromProtocolGo(t *testing.T) {
	t.Parallel()
	path, err := locateProtocolSource(serverSourceRoot)
	if err != nil {
		t.Fatalf("locate protocol source: %v", err)
	}
	parsed, err := parseProtocolGoServerEvents(path)
	if err != nil {
		t.Fatalf("parse %s: %v", path, err)
	}
	if len(parsed) < 2 {
		t.Fatalf("parsed events = %v, want at least snapshot and welcome", parsed)
	}
	if parsed[0] != eventSnapshot {
		t.Fatalf("first parsed event = %q, want %q", parsed[0], eventSnapshot)
	}
}

func TestClientCommandTypesMatchHandlers(t *testing.T) {
	t.Parallel()
	want := clientCommandTypes()
	if len(want) != len(commandHandlers) {
		t.Fatalf("clientCommandTypes len = %d, commandHandlers len = %d", len(want), len(commandHandlers))
	}
	for _, cmdType := range want {
		if _, ok := commandHandlers[cmdType]; !ok {
			t.Fatalf("clientCommandTypes() includes %q, missing from commandHandlers", cmdType)
		}
	}
}

func TestErrorCodesManifestInSync(t *testing.T) {
	t.Parallel()
	writeGoldenOrAssert(t, errorCodesPath, renderErrorCodesJSON())
}

func TestWireErrorCodesCoverKnownEmissions(t *testing.T) {
	t.Parallel()
	codes, err := scanEmittedWireErrorCodes(serverSourceRoot)
	if err != nil {
		t.Fatalf("scan wire error codes: %v", err)
	}
	mustHave := []string{
		"KICKED",
		"NOT_HOST",
		"RATE_LIMITED",
		"SUPERSEDED",
		"WRONG_STAGE",
	}
	seen := make(map[string]bool, len(codes))
	for _, code := range codes {
		seen[code] = true
	}
	for _, code := range mustHave {
		if !seen[code] {
			t.Fatalf("scanned codes missing %q; got %v", code, codes)
		}
	}
}

var translateErrorKeyRE = regexp.MustCompile(`(?m)^\s+([A-Z][A-Z0-9_]+):\s+'errors:`)

func parseTranslateAPIErrorKeys(path string) ([]string, error) {
	raw, err := os.ReadFile(path) //nolint:gosec // fixed path to translateApiError.ts
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	matches := translateErrorKeyRE.FindAllStringSubmatch(string(raw), -1)
	keys := make([]string, 0, len(matches))
	for _, match := range matches {
		keys = append(keys, match[1])
	}
	sort.Strings(keys)
	return keys, nil
}

func assertServerCodesTranslated(t *testing.T, clientSet map[string]bool) {
	t.Helper()
	for _, code := range wireErrorCodes() {
		if untranslatedErrorCodes()[code] {
			continue
		}
		if !clientSet[code] {
			t.Fatalf(
				"server code %q has no translateApiError.ts entry "+
					"(add a key or untranslatedErrorCodes allowlist entry)",
				code,
			)
		}
	}
}

func assertClientKeysKnown(t *testing.T, clientKeys []string) {
	t.Helper()
	serverSet := make(map[string]bool, len(wireErrorCodes()))
	for _, code := range wireErrorCodes() {
		serverSet[code] = true
	}
	for _, key := range clientKeys {
		if clientOnlyErrorCodes()[key] {
			continue
		}
		if !serverSet[key] {
			t.Fatalf("translateApiError.ts key %q is not a server wire code or clientOnlyErrorCodes entry", key)
		}
	}
}

func TestTranslateAPIErrorCoversServerCodes(t *testing.T) {
	t.Parallel()
	clientKeys, err := parseTranslateAPIErrorKeys(translateAPIErrorPath)
	if err != nil {
		t.Fatalf("parse translateApiError.ts: %v", err)
	}
	clientSet := make(map[string]bool, len(clientKeys))
	for _, key := range clientKeys {
		clientSet[key] = true
	}
	assertServerCodesTranslated(t, clientSet)
	assertClientKeysKnown(t, clientKeys)
}

func lobbyProtocolFixture() protocolFixtureFile {
	return protocolFixtureFile{
		Description: "Representative Configuration-stage wire samples for protocol contract tests.",
		Stage:       "lobby",
		Events: mustRawMessages(
			envelope{
				Seq:  0,
				Type: eventSnapshot,
				Payload: registry.SnapshotPayload{
					ID:               "fixture-lobby-game",
					JoinCode:         "HAT42",
					Stage:            domain.StageConfiguration.String(),
					HostID:           "player-host",
					PlayFormat:       domain.PlayFormatTeams.String(),
					Round2Mode:       domain.Round2ModeCharades.String(),
					TurnDurationSec:  60,
					EntriesPerPlayer: domain.DefaultEntriesPerPlayer,
					Teams: []registry.TeamWire{
						{ID: "team-red", Name: "Reds"},
						{ID: "team-blue", Name: "Blues"},
					},
					Players: []registry.RosterPlayer{
						{
							ID: "player-host", Nickname: "Mara", TeamID: "team-red",
							IsHost: true, Connected: true,
						},
					},
				},
			},
			envelope{
				Seq:  1,
				Type: eventTeamAdded,
				Payload: map[string]registry.TeamWire{
					"team": {ID: "team-green", Name: "Greens"},
				},
			},
		),
		Commands: mustRawCommands(
			commandSample{"updateSettings", updateSettingsCmd{TurnDurationSec: new(90)}},
		),
	}
}

func submissionProtocolFixture() protocolFixtureFile {
	return protocolFixtureFile{
		Description: "Representative Submission-stage wire samples for protocol contract tests.",
		Stage:       "submission",
		Events:      mustRawMessages(submissionFixtureEvents()...),
		Commands: mustRawCommands(
			commandSample{"submitEntry", submitEntryCmd{Text: "nebula"}},
			commandSample{"editEntry", editEntryCmd{ID: "entry-2", Text: "commet"}},
			commandSample{"removeEntry", removeEntryCmd{ID: "entry-2"}},
		),
	}
}

// submissionFixtureEvents is the Submission-stage snapshot plus one author's submit → edit →
// remove Entry lifecycle, kept out of the fixture body so the fixture stays within length limits.
func submissionFixtureEvents() []envelope {
	return append([]envelope{submissionFixtureSnapshot()},
		submissionEntryLifecycleEvents()...)
}

func submissionFixtureSnapshot() envelope {
	return envelope{
		Seq:  4,
		Type: eventSnapshot,
		Payload: registry.SnapshotPayload{
			ID:               "fixture-submission-game",
			JoinCode:         "SUB01",
			Stage:            domain.StageSubmission.String(),
			HostID:           "player-host",
			EntriesPerPlayer: 5,
			MyEntries: []registry.EntryWire{
				{ID: "entry-1", Text: "orbit"},
			},
			SubmissionProgress: &registry.SubmissionProgressWire{
				DoneCount:    0,
				TotalPlayers: 2,
				Players: []registry.SubmissionPlayerWire{
					{PlayerID: "player-host", Count: 1, Done: false},
					{PlayerID: "player-guest", Count: 0, Done: false},
				},
			},
			Teams: []registry.TeamWire{
				{ID: "team-red", Name: "Reds"},
				{ID: "team-blue", Name: "Blues"},
			},
			Players: []registry.RosterPlayer{
				{
					ID: "player-host", Nickname: "Mara", TeamID: "team-red",
					IsHost: true, Connected: true,
				},
				{
					ID: "player-guest", Nickname: "Theo", TeamID: "team-blue",
					IsHost: false, Connected: true,
				},
			},
		},
	}
}

func submissionEntryLifecycleEvents() []envelope {
	return []envelope{
		{
			Seq:  5,
			Type: eventEntrySubmitted,
			Payload: map[string]any{
				"playerId": "player-host",
				"count":    2,
				"done":     false,
				"entry":    registry.EntryWire{ID: "entry-2", Text: "comet"},
			},
		},
		{
			Seq:  6,
			Type: eventEntryEdited,
			Payload: map[string]any{
				"playerId": "player-host",
				"count":    2,
				"done":     false,
				"entry":    registry.EntryWire{ID: "entry-2", Text: "commet"},
			},
		},
		{
			Seq:  7,
			Type: eventEntryRemoved,
			Payload: map[string]any{
				"playerId": "player-host",
				"id":       "entry-2",
				"count":    1,
				"done":     false,
			},
		},
	}
}

func playTurnProtocolFixture() protocolFixtureFile {
	deadline := int64(1_700_000_060_000)
	return protocolFixtureFile{
		Description: "Representative in-progress Play Turn wire samples for protocol contract tests.",
		Stage:       "play_turn",
		Events: mustRawMessages(
			envelope{
				Seq:  12,
				Type: eventTurnStarted,
				Payload: map[string]any{
					"turn": registry.TurnWire{
						Phase:       "inProgress",
						TeamID:      "team-red",
						DescriberID: "player-host",
						Deadline:    deadline,
						Entry:       &registry.EntryWire{ID: "entry-drawn", Text: "orbit"},
					},
					"hatSize":   7,
					"turnScore": 0,
				},
			},
			envelope{
				Seq:  13,
				Type: eventEntryGuessed,
				Payload: map[string]any{
					"turn": registry.TurnWire{
						Phase:       "inProgress",
						TeamID:      "team-red",
						DescriberID: "player-host",
						Deadline:    deadline,
						Entry:       &registry.EntryWire{ID: "entry-next", Text: "comet"},
					},
					"hatSize":   6,
					"scores":    map[string]int{"team-red": 1, "team-blue": 0},
					"turnScore": 1,
				},
			},
		),
		Commands: mustRawCommands(
			commandSample{"gotIt", gotItCmd{}},
		),
	}
}

func intermissionProtocolFixture() protocolFixtureFile {
	intermissionDeadline := int64(1_700_000_120_000)
	return protocolFixtureFile{
		Description: "Representative between-Rounds intermission wire samples (roundEnded event plus a " +
			"reconnect snapshot) for protocol contract tests.",
		Stage: "intermission",
		Events: mustRawMessages(
			envelope{
				Seq:  18,
				Type: eventRoundEnded,
				Payload: map[string]any{
					"round":                1,
					"scores":               map[string]int{"team-red": 4, "team-blue": 2},
					"roundScores":          []map[string]int{{"team-red": 4, "team-blue": 2}},
					"intermissionDeadline": intermissionDeadline,
				},
			},
			envelope{
				Seq:  19,
				Type: eventSnapshot,
				Payload: registry.SnapshotPayload{
					ID:         "fixture-intermission-game",
					JoinCode:   "INT01",
					Stage:      domain.StagePlay.String(),
					HostID:     "player-host",
					PlayFormat: domain.PlayFormatTeams.String(),
					Round2Mode: domain.Round2ModeCharades.String(),
					Teams: []registry.TeamWire{
						{ID: "team-red", Name: "Reds"},
						{ID: "team-blue", Name: "Blues"},
					},
					Players: []registry.RosterPlayer{
						{
							ID: "player-host", Nickname: "Mara", TeamID: "team-red",
							IsHost: true, Connected: true,
						},
						{
							ID: "player-guest", Nickname: "Theo", TeamID: "team-blue",
							IsHost: false, Connected: true,
						},
					},
					HatSize:              6,
					Round:                1,
					Scores:               map[string]int{"team-red": 4, "team-blue": 2},
					RoundScores:          []map[string]int{{"team-red": 4, "team-blue": 2}},
					IntermissionDeadline: intermissionDeadline,
				},
			},
		),
		Commands: mustRawCommands(
			commandSample{"startNextRound", struct{}{}},
		),
	}
}

func finishedProtocolFixture() protocolFixtureFile {
	return protocolFixtureFile{
		Description: "Representative Finished-stage wire samples (final scoreboard snapshot) for " +
			"protocol contract tests.",
		Stage: "finished",
		Events: mustRawMessages(
			envelope{
				Seq:  24,
				Type: eventSnapshot,
				Payload: registry.SnapshotPayload{
					ID:         "fixture-finished-game",
					JoinCode:   "FIN01",
					Stage:      domain.StageFinished.String(),
					HostID:     "player-host",
					PlayFormat: domain.PlayFormatTeams.String(),
					Round2Mode: domain.Round2ModeCharades.String(),
					Teams: []registry.TeamWire{
						{ID: "team-red", Name: "Reds"},
						{ID: "team-blue", Name: "Blues"},
					},
					Players: []registry.RosterPlayer{
						{
							ID: "player-host", Nickname: "Mara", TeamID: "team-red",
							IsHost: true, Connected: true,
						},
						{
							ID: "player-guest", Nickname: "Theo", TeamID: "team-blue",
							IsHost: false, Connected: true,
						},
					},
					Round: 3,
					Scoreboard: &registry.ScoreboardWire{
						Cumulative: map[string]int{"team-red": 12, "team-blue": 9},
						PerRound: []map[string]int{
							{"team-red": 4, "team-blue": 2},
							{"team-red": 5, "team-blue": 3},
							{"team-red": 3, "team-blue": 4},
						},
						Winners: []string{"team-red"},
					},
				},
			},
		),
		Commands: mustRawCommands(
			commandSample{"requestSnapshot", struct{}{}},
		),
	}
}

func mustRawMessages(envs ...envelope) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(envs))
	for _, env := range envs {
		raw, err := json.Marshal(env)
		if err != nil {
			panic(err)
		}
		out = append(out, raw)
	}
	return out
}

type commandSample struct {
	Type    string
	Payload any
}

func mustRawCommands(samples ...commandSample) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(samples))
	for _, sample := range samples {
		payload, err := json.Marshal(sample.Payload)
		if err != nil {
			panic(err)
		}
		raw, err := json.Marshal(command{Type: sample.Type, Payload: payload})
		if err != nil {
			panic(err)
		}
		out = append(out, raw)
	}
	return out
}

func renderProtocolFixtureJSON(fixture protocolFixtureFile) string {
	raw, err := json.MarshalIndent(fixture, "", "  ")
	if err != nil {
		panic(err)
	}
	return string(raw) + "\n"
}

func TestProtocolFixturesInSync(t *testing.T) {
	t.Parallel()
	writeGoldenOrAssert(t, protocolFixtureLobbyPath, renderProtocolFixtureJSON(lobbyProtocolFixture()))
	writeGoldenOrAssert(t, protocolFixtureSubmitPath, renderProtocolFixtureJSON(submissionProtocolFixture()))
	writeGoldenOrAssert(t, protocolFixturePlayPath, renderProtocolFixtureJSON(playTurnProtocolFixture()))
	writeGoldenOrAssert(t, protocolFixtureIntermissionPath, renderProtocolFixtureJSON(intermissionProtocolFixture()))
	writeGoldenOrAssert(t, protocolFixtureFinishedPath, renderProtocolFixtureJSON(finishedProtocolFixture()))
}

func loadProtocolFixture(t *testing.T, path string) protocolFixtureFile {
	t.Helper()
	raw, err := os.ReadFile(path) //nolint:gosec // committed golden paths under testdata/
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	var fixture protocolFixtureFile
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("parse fixture: %v", err)
	}
	return fixture
}

func assertFixtureEventsRoundTrip(t *testing.T, fixture protocolFixtureFile) {
	t.Helper()
	for idx, eventRaw := range fixture.Events {
		var env envelope
		if err := json.Unmarshal(eventRaw, &env); err != nil {
			t.Fatalf("event[%d] unmarshal: %v", idx, err)
		}
		if env.Type == "" {
			t.Fatalf("event[%d] missing type", idx)
		}
		roundTrip, err := json.Marshal(env)
		if err != nil {
			t.Fatalf("event[%d] marshal: %v", idx, err)
		}
		if string(roundTrip) != strings.TrimSpace(string(eventRaw)) &&
			!jsonEqual(t, eventRaw, roundTrip) {
			t.Fatalf("event[%d] round-trip drift:\nwant %s\ngot  %s", idx, eventRaw, roundTrip)
		}
	}
}

func assertFixtureCommandsParse(t *testing.T, fixture protocolFixtureFile) {
	t.Helper()
	for idx, cmdRaw := range fixture.Commands {
		var cmd command
		if err := json.Unmarshal(cmdRaw, &cmd); err != nil {
			t.Fatalf("command[%d] unmarshal: %v", idx, err)
		}
		if cmd.Type == "" {
			t.Fatalf("command[%d] missing type", idx)
		}
		if len(cmd.Payload) == 0 {
			t.Fatalf("command[%d] missing payload", idx)
		}
	}
}

func TestProtocolFixturesRoundTrip(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		path string
	}{
		{name: "lobby", path: protocolFixtureLobbyPath},
		{name: "submission", path: protocolFixtureSubmitPath},
		{name: "play_turn", path: protocolFixturePlayPath},
		{name: "intermission", path: protocolFixtureIntermissionPath},
		{name: "finished", path: protocolFixtureFinishedPath},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()
			fixture := loadProtocolFixture(t, testCase.path)
			assertFixtureEventsRoundTrip(t, fixture)
			assertFixtureCommandsParse(t, fixture)
		})
	}
}

func jsonEqual(t *testing.T, leftRaw, rightRaw []byte) bool {
	t.Helper()
	var left, right any
	if err := json.Unmarshal(leftRaw, &left); err != nil {
		t.Fatalf("unmarshal left: %v", err)
	}
	if err := json.Unmarshal(rightRaw, &right); err != nil {
		t.Fatalf("unmarshal right: %v", err)
	}
	leftJSON, err := json.Marshal(left)
	if err != nil {
		t.Fatalf("marshal left: %v", err)
	}
	rightJSON, err := json.Marshal(right)
	if err != nil {
		t.Fatalf("marshal right: %v", err)
	}
	return string(leftJSON) == string(rightJSON)
}

func TestProtocolFixtureStages(t *testing.T) {
	t.Parallel()
	cases := []struct {
		path  string
		stage string
	}{
		{path: protocolFixtureLobbyPath, stage: "lobby"},
		{path: protocolFixtureSubmitPath, stage: "submission"},
		{path: protocolFixturePlayPath, stage: "play_turn"},
		{path: protocolFixtureIntermissionPath, stage: "intermission"},
		{path: protocolFixtureFinishedPath, stage: "finished"},
	}
	for _, testCase := range cases {
		fixture := loadProtocolFixture(t, testCase.path)
		if fixture.Stage != testCase.stage {
			t.Fatalf("%s stage = %q, want %q", testCase.path, fixture.Stage, testCase.stage)
		}
		if len(fixture.Events) == 0 {
			t.Fatalf("%s has no events", testCase.path)
		}
		if len(fixture.Commands) == 0 {
			t.Fatalf("%s has no commands", testCase.path)
		}
	}
}

// TestScanEmittedWireErrorCodesWalksSubpackages pins the property the ADR 0013 package split
// (issue 89) depends on: the scan must reach emission sites in sub-packages, not just the flat
// directory. A non-recursive scan fails open here -- it would simply report fewer codes, quietly
// shrinking the ADR 0004 manifest instead of failing -- so the recursion needs its own guard.
func TestScanEmittedWireErrorCodesWalksSubpackages(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	writeGoSource(t, filepath.Join(root, "flat.go"), `package main

func flat() error { return CommandError{Code: "FLAT_CODE"} }
`)
	writeGoSource(t, filepath.Join(root, "domain", "rules.go"), `package domain

func nested() error { return CommandError{Code: "NESTED_CODE"} }
`)
	// The store constructs the same type through its package qualifier (ADR 0013 phase 2), so the
	// pattern must match the type name rather than a bare identifier at the start of the literal.
	writeGoSource(t, filepath.Join(root, "store", "commands.go"), `package store

func qualified() error { return domain.CommandError{Code: "QUALIFIED_CODE"} }
`)
	// Skipped locations: a _test.go file, and the directories the walk prunes.
	writeGoSource(t, filepath.Join(root, "domain", "rules_test.go"), `package domain

func fromTest() error { return CommandError{Code: "TEST_ONLY_CODE"} }
`)
	writeGoSource(t, filepath.Join(root, "testdata", "fixture.go"), `package fixture

func fromFixture() error { return CommandError{Code: "FIXTURE_CODE"} }
`)

	codes, err := scanEmittedWireErrorCodes(root)
	if err != nil {
		t.Fatalf("scan: %v", err)
	}
	seen := make(map[string]bool, len(codes))
	for _, code := range codes {
		seen[code] = true
	}
	for _, want := range []string{"FLAT_CODE", "NESTED_CODE", "QUALIFIED_CODE"} {
		if !seen[want] {
			t.Errorf("scanned codes missing %q; got %v", want, codes)
		}
	}
	for _, skipped := range []string{"TEST_ONLY_CODE", "FIXTURE_CODE"} {
		if seen[skipped] {
			t.Errorf("scanned codes must not include %q; got %v", skipped, codes)
		}
	}
}

// TestLocateProtocolSourceRequiresOneHome pins the "one home per direction" invariant: the event
// vocabulary must be declared in exactly one non-test source, wherever that file lives.
func TestLocateProtocolSourceRequiresOneHome(t *testing.T) {
	t.Parallel()
	t.Run("finds a moved protocol source", func(t *testing.T) {
		t.Parallel()
		root := t.TempDir()
		writeGoSource(t, filepath.Join(root, "hub", "protocol.go"), `package hub

const (
	eventSnapshot = "snapshot"
)
`)
		path, err := locateProtocolSource(root)
		if err != nil {
			t.Fatalf("locate: %v", err)
		}
		if want := filepath.Join(root, "hub", "protocol.go"); path != want {
			t.Fatalf("path = %q, want %q", path, want)
		}
	})

	t.Run("rejects a split vocabulary", func(t *testing.T) {
		t.Parallel()
		root := t.TempDir()
		writeGoSource(t, filepath.Join(root, "a.go"), "package a\n\nconst (\n\teventSnapshot = \"snapshot\"\n)\n")
		writeGoSource(t, filepath.Join(root, "b.go"), "package a\n\nconst (\n\teventWelcome = \"welcome\"\n)\n")
		if _, err := locateProtocolSource(root); !errors.Is(err, errMultipleProtocolSources) {
			t.Fatalf("err = %v, want errMultipleProtocolSources", err)
		}
	})
}

func writeGoSource(t *testing.T, path, source string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatalf("mkdir %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte(source), 0o600); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}
