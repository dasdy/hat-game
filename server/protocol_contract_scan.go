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

const protocolGoPath = "protocol.go"

var (
	errNoProtocolEvents = errors.New("no event* constants found")
	errNoWireErrorCodes = errors.New("no wire error codes found")

	protocolEventConstRE  = regexp.MustCompile(`(?m)^\s*(event[A-Za-z0-9]+)\s*=\s*"([^"]+)"`)
	wireCodeConstRE       = regexp.MustCompile(`(?m)^\s*(?:const\s+)?(\w*Code)\s*=\s*"([A-Z][A-Z0-9_]+)"`)
	commandErrorLiteralRE = regexp.MustCompile(`commandError\{Code:\s*"([^"]+)"\}`)
	commandErrorIdentRE   = regexp.MustCompile(`commandError\{Code:\s*([A-Za-z0-9_]+)\}`)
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
// commandError, and {"code": ...} emission sites.
func scanEmittedWireErrorCodes(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("read dir %s: %w", dir, err)
	}

	codeConsts := make(map[string]string)
	codes := make(map[string]bool)

	for _, entry := range entries {
		if !isScannableServerSource(entry) {
			continue
		}
		path := filepath.Join(dir, entry.Name())
		raw, err := os.ReadFile(path) //nolint:gosec // scanning this package's own .go sources
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", path, err)
		}
		scanWireErrorCodesFromSource(string(raw), codeConsts, codes)
	}

	if len(codes) == 0 {
		return nil, fmt.Errorf("scan %s: %w", dir, errNoWireErrorCodes)
	}
	return sortedStringKeys(codes), nil
}

func isScannableServerSource(entry os.DirEntry) bool {
	if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".go") {
		return false
	}
	return !strings.HasSuffix(entry.Name(), "_test.go")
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
