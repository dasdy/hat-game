package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"testing"
)

// updateGolden regenerates the checked-in contract fixtures.
var updateGolden = flag.Bool("update", false, "rewrite golden protocol fixtures")

const (
	protocolVocabPath     = "../testdata/protocol_vocab.json"
	errorCodesPath        = "../testdata/error_codes.json"
	translateAPIErrorPath = "../web/src/i18n/translateApiError.ts"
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
		t.Fatalf("%s is stale; regenerate with: go test ./server ./server/hub -run TestProtocol -update", path)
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
	// The vocabulary lives in server/hub/protocol.go since ADR 0013 phase 3; the scan finds it by
	// content, so this asserts what it found rather than where it looked.
	if parsed[0] != "snapshot" {
		t.Fatalf("first parsed event = %q, want %q", parsed[0], "snapshot")
	}
}

// TestClientCommandTypesMatchHandlers pins the one contract derivation that is a compile-time
// dependency rather than a text scan: the command vocabulary comes off the hub's live dispatch
// table, so a handler that is registered is in the contract and one that is not, is not.
func TestClientCommandTypesMatchHandlers(t *testing.T) {
	t.Parallel()
	want := clientCommandTypes()
	if len(want) < 2 {
		t.Fatalf("clientCommandTypes = %v, want the full dispatch table", want)
	}
	if !slices.Contains(want, "join") {
		t.Fatalf("clientCommandTypes = %v, missing \"join\"", want)
	}
	if slices.Contains(want, "devSkipTimer") {
		t.Fatalf("clientCommandTypes includes a dev command; those are gated off in production (ADR 0017)")
	}
	if !slices.IsSorted(want) {
		t.Fatalf("clientCommandTypes = %v, want sorted", want)
	}
}

// Named into the TestProtocol* family deliberately: the documented regen command selects these
// goldens with `-run TestProtocol`, and an unanchored substring match would silently skip a
// contract artifact whose test sat outside the family — leaving a stale manifest and a CI
// failure for whoever added the code.
func TestProtocolErrorCodesManifestInSync(t *testing.T) {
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
