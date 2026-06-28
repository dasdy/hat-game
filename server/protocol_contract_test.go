package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

const (
	protocolVocabPath         = "../testdata/protocol_vocab.json"
	errorCodesPath            = "../testdata/error_codes.json"
	protocolFixtureLobbyPath  = "../testdata/protocol_fixtures/lobby.json"
	protocolFixtureSubmitPath = "../testdata/protocol_fixtures/submission.json"
	protocolFixturePlayPath   = "../testdata/protocol_fixtures/play_turn.json"
	translateAPIErrorPath     = "../web/src/i18n/translateApiError.ts"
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

func TestServerEventTypesMatchProtocolConstants(t *testing.T) {
	t.Parallel()
	seen := map[string]bool{
		eventSnapshot:           true,
		eventWelcome:            true,
		eventError:              true,
		eventPlayerJoined:       true,
		eventPlayerRemoved:      true,
		eventPlayerDisconnected: true,
		eventHostChanged:        true,
		eventGameEnded:          true,
		eventTeamAdded:          true,
		eventTeamRemoved:        true,
		eventTeamRenamed:        true,
		eventPlayerTeamChanged:  true,
		eventSettingsChanged:    true,
		eventStageChanged:       true,
		eventEntrySubmitted:     true,
		eventTurnStarted:        true,
		eventEntryGuessed:       true,
		eventEntryPenalized:     true,
		eventTurnEnded:          true,
		eventTurnRecap:          true,
		eventTurnRecapRevised:   true,
		eventTurnRecapConfirmed: true,
		eventRoundEnded:         true,
		eventRoundStarted:       true,
		eventSeatsReclaimed:     true,
		eventStrokeStarted:      true,
		eventStrokePoints:       true,
		eventStrokeEnded:        true,
		eventStrokeFilled:       true,
		eventStrokeUndone:       true,
		eventStrokeCleared:      true,
	}
	for _, eventType := range serverEventTypes() {
		if !seen[eventType] {
			t.Fatalf("serverEventTypes() includes unknown constant %q", eventType)
		}
		delete(seen, eventType)
	}
	if len(seen) > 0 {
		t.Fatalf("protocol.go event constants missing from serverEventTypes(): %v", sortedKeys(seen))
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

func sortedKeys(set map[string]bool) []string {
	keys := make([]string, 0, len(set))
	for key := range set {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func lobbyProtocolFixture() protocolFixtureFile {
	return protocolFixtureFile{
		Description: "Representative Configuration-stage wire samples for protocol contract tests.",
		Stage:       "lobby",
		Events: mustRawMessages(
			envelope{
				Seq:  0,
				Type: eventSnapshot,
				Payload: snapshotPayload{
					ID:               "fixture-lobby-game",
					JoinCode:         "HAT42",
					Stage:            stageConfiguration,
					HostID:           "player-host",
					PlayFormat:       playFormatTeams,
					Round2Mode:       round2ModeCharades,
					TurnDurationSec:  60,
					EntriesPerPlayer: defaultEntriesPerPlayer,
					Teams: []teamWire{
						{ID: "team-red", Name: "Reds"},
						{ID: "team-blue", Name: "Blues"},
					},
					Players: []rosterPlayer{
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
				Payload: map[string]teamWire{
					"team": {ID: "team-green", Name: "Greens"},
				},
			},
		),
		Commands: mustRawCommands(
			commandSample{"updateSettings", updateSettingsCmd{TurnDurationSec: ptr(90)}},
		),
	}
}

func submissionProtocolFixture() protocolFixtureFile {
	return protocolFixtureFile{
		Description: "Representative Submission-stage wire samples for protocol contract tests.",
		Stage:       "submission",
		Events: mustRawMessages(
			envelope{
				Seq:  4,
				Type: eventSnapshot,
				Payload: snapshotPayload{
					ID:               "fixture-submission-game",
					JoinCode:         "SUB01",
					Stage:            stageSubmission,
					HostID:           "player-host",
					EntriesPerPlayer: 5,
					MyEntries: []entryWire{
						{ID: "entry-1", Text: "orbit"},
					},
					SubmissionProgress: &submissionProgressWire{
						DoneCount:    0,
						TotalPlayers: 2,
						Players: []submissionPlayerWire{
							{PlayerID: "player-host", Count: 1, Done: false},
							{PlayerID: "player-guest", Count: 0, Done: false},
						},
					},
					Teams: []teamWire{
						{ID: "team-red", Name: "Reds"},
						{ID: "team-blue", Name: "Blues"},
					},
					Players: []rosterPlayer{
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
			},
			envelope{
				Seq:  5,
				Type: eventEntrySubmitted,
				Payload: map[string]any{
					"playerId": "player-host",
					"count":    2,
					"done":     false,
					"entry":    entryWire{ID: "entry-2", Text: "comet"},
				},
			},
		),
		Commands: mustRawCommands(
			commandSample{"submitEntry", submitEntryCmd{Text: "nebula"}},
		),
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
					"turn": turnWire{
						Phase:       "inProgress",
						TeamID:      "team-red",
						DescriberID: "player-host",
						Deadline:    deadline,
						Entry:       &entryWire{ID: "entry-drawn", Text: "orbit"},
					},
					"hatSize":   7,
					"turnScore": 0,
				},
			},
			envelope{
				Seq:  13,
				Type: eventEntryGuessed,
				Payload: map[string]any{
					"turn": turnWire{
						Phase:       "inProgress",
						TeamID:      "team-red",
						DescriberID: "player-host",
						Deadline:    deadline,
						Entry:       &entryWire{ID: "entry-next", Text: "comet"},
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

func ptr[T any](value T) *T {
	return &value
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
