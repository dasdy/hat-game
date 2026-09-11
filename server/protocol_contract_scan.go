package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// serverSourceRoot is the directory the contract scanners walk, relative to the server test
// working directory. It is walked recursively so the scans keep seeing every emission site once
// the flat package main is split into sub-packages (ADR 0013 / issue 89); a non-recursive read
// would silently shrink the discovered vocabulary instead of failing.
const serverSourceRoot = "."

var (
	errNoProtocolEvents        = errors.New("no event* constants found")
	errNoWireErrorCodes        = errors.New("no wire error codes found")
	errMultipleProtocolSources = errors.New("event* constants must live in one file")

	protocolEventConstRE  = regexp.MustCompile(`(?m)^\s*(event[A-Za-z0-9]+)\s*=\s*"([^"]+)"`)
	wireCodeConstRE       = regexp.MustCompile(`(?m)^\s*(?:const\s+)?(\w*Code)\s*=\s*"([A-Z][A-Z0-9_]+)"`)
	commandErrorLiteralRE = regexp.MustCompile(`CommandError\{Code:\s*"([^"]+)"\}`)
	commandErrorIdentRE   = regexp.MustCompile(`CommandError\{Code:\s*([A-Za-z0-9_]+)\}`)
	sendErrorLiteralRE    = regexp.MustCompile(`sendError\([^,]+,\s*[^,]+,\s*"([^"]+)"`)
	jsonCodeLiteralRE     = regexp.MustCompile(`"code":\s*"([^"]+)"`)
	jsonCodeIdentRE       = regexp.MustCompile(`"code":\s*([A-Za-z0-9_]+)`)
	wireErrorCodeRE       = regexp.MustCompile(`^[A-Z][A-Z0-9_]+$`)
	wireErrorLiteralRes   = []*regexp.Regexp{
		commandErrorLiteralRE,
		sendErrorLiteralRE,
		jsonCodeLiteralRE,
	}
)

// parseProtocolGoServerEvents reads event* wire strings from protocol.go (ADR 0002 vocabulary).
func parseProtocolGoServerEvents(path string) ([]string, error) {
	raw, err := os.ReadFile(path) //nolint:gosec // fixed path to protocol.go in this package
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	seen := make(map[string]bool)
	events := make([]string, 0)
	for _, match := range protocolEventConstRE.FindAllStringSubmatch(string(raw), -1) {
		value := match[2]
		if seen[value] {
			continue
		}
		seen[value] = true
		events = append(events, value)
	}
	if len(events) == 0 {
		return nil, fmt.Errorf("parse %s: %w", path, errNoProtocolEvents)
	}
	return events, nil
}

// scanEmittedWireErrorCodes collects stable error codes emitted on HTTP or /ws by scanning
// non-test server sources (ADR 0004). Hand-maintained lists drift; this follows sendError,
// CommandError, and {"code": ...} emission sites.
//
// The rejection type is domain.CommandError (ADR 0013 phase 2), constructed both inside domain
// and from the Registry command methods above it. The pattern matches the type name, not the
// package qualifier, so it finds both. Renaming the type without updating this pattern would
// drop those sites from testdata/error_codes.json silently rather than failing -- the scanner
// fails open, which is why TestScanFindsCodesInSubpackages exists.
func scanEmittedWireErrorCodes(root string) ([]string, error) {
	paths, err := serverSourceFiles(root)
	if err != nil {
		return nil, err
	}

	codeConsts := make(map[string]string)
	codes := make(map[string]bool)

	for _, path := range paths {
		raw, err := os.ReadFile(path) //nolint:gosec // scanning the server's own .go sources
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", path, err)
		}
		scanWireErrorCodesFromSource(string(raw), codeConsts, codes)
	}

	if len(codes) == 0 {
		return nil, fmt.Errorf("scan %s: %w", root, errNoWireErrorCodes)
	}
	return sortedStringKeys(codes), nil
}

// serverSourceFiles lists every non-test .go file under root, recursively, sorted for
// determinism. Directories holding no Go sources of ours (embedded assets, fixtures, tooling)
// are skipped so the walk stays cheap and cannot pick up vendored or generated code.
func serverSourceFiles(root string) ([]string, error) {
	var paths []string
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			if path != root && skipSourceDir(entry.Name()) {
				return filepath.SkipDir
			}
			return nil
		}
		if isScannableServerSource(entry.Name()) {
			paths = append(paths, path)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("walk %s: %w", root, err)
	}
	sort.Strings(paths)
	return paths, nil
}

func skipSourceDir(name string) bool {
	switch name {
	case "static", "testdata", "node_modules", "vendor":
		return true
	}
	// Go itself ignores "_"- and "."-prefixed directories; match that.
	return strings.HasPrefix(name, ".") || strings.HasPrefix(name, "_")
}

func isScannableServerSource(name string) bool {
	return strings.HasSuffix(name, ".go") && !strings.HasSuffix(name, "_test.go")
}

// locateProtocolSource finds the single non-test source declaring the event* wire vocabulary.
// Requiring exactly one match keeps ADR 0002's "one home per direction" a checked invariant
// rather than a convention encoded in a hardcoded filename, and it keeps working after the
// event constants move packages.
func locateProtocolSource(root string) (string, error) {
	paths, err := serverSourceFiles(root)
	if err != nil {
		return "", err
	}
	var found []string
	for _, path := range paths {
		raw, err := os.ReadFile(path) //nolint:gosec // scanning the server's own .go sources
		if err != nil {
			return "", fmt.Errorf("read %s: %w", path, err)
		}
		if protocolEventConstRE.Match(raw) {
			found = append(found, path)
		}
	}
	switch len(found) {
	case 1:
		return found[0], nil
	case 0:
		return "", fmt.Errorf("locate protocol source under %s: %w", root, errNoProtocolEvents)
	default:
		return "", fmt.Errorf("%w: event constants split across %v", errMultipleProtocolSources, found)
	}
}

func scanWireErrorCodesFromSource(source string, codeConsts map[string]string, codes map[string]bool) {
	for _, match := range wireCodeConstRE.FindAllStringSubmatch(source, -1) {
		codeConsts[match[1]] = match[2]
		addWireErrorCode(codes, match[2])
	}
	for _, re := range wireErrorLiteralRes {
		for _, match := range re.FindAllStringSubmatch(source, -1) {
			addWireErrorCode(codes, match[1])
		}
	}
	for _, match := range commandErrorIdentRE.FindAllStringSubmatch(source, -1) {
		if literal, ok := codeConsts[match[1]]; ok {
			addWireErrorCode(codes, literal)
		}
	}
	for _, match := range jsonCodeIdentRE.FindAllStringSubmatch(source, -1) {
		if literal, ok := codeConsts[match[1]]; ok {
			addWireErrorCode(codes, literal)
		}
	}
}

func addWireErrorCode(codes map[string]bool, code string) {
	if wireErrorCodeRE.MatchString(code) {
		codes[code] = true
	}
}

func sortedStringKeys(set map[string]bool) []string {
	keys := make([]string, 0, len(set))
	for key := range set {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
