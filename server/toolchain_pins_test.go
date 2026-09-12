package main

import (
	"fmt"
	"os"
	"regexp"
	"testing"
)

// Paths are relative to this package directory (the test working directory).
const (
	miseTomlPath      = "../mise.toml"
	dockerfilePath    = "../Dockerfile"
	preCommitYAMLPath = "../.pre-commit-config.yaml"
)

// misePinLine matches a tools.* pin: go = "1.27".
var misePinLine = regexp.MustCompile(`(?m)^([\w-]+)\s*=\s*"([^"]+)"\s*$`)

// fromTag matches a Dockerfile FROM image:tag (optionally with AS stage).
var fromTag = regexp.MustCompile(`(?m)^FROM\s+([^\s:]+):([^\s]+)`)

// golangciLintRev matches the pre-commit hook rev for the golangci-lint repo.
var golangciLintRev = regexp.MustCompile(
	`(?s)repo:\s+https://github\.com/golangci/golangci-lint\s+rev:\s+(v[^\s]+)`)

// TestToolchainPinsInSync asserts Dockerfile FROM tags and the pre-commit golangci-lint
// rev match mise.toml. mise.toml is the source of truth; the other two files carry copies
// that must bump together (see CLAUDE.md).
func TestToolchainPinsInSync(t *testing.T) {
	t.Parallel()

	pins := mustMisePins(t)
	assertDockerfileFrom(t, pins, "node", pins["node"]+"-alpine")
	assertDockerfileFrom(t, pins, "golang", pins["go"]+"-alpine")
	assertGolangciLintRev(t, "v"+pins["golangci-lint"])
}

func mustMisePins(t *testing.T) map[string]string {
	t.Helper()
	pins, err := readMisePins()
	if err != nil {
		t.Fatalf("read %s: %v", miseTomlPath, err)
	}
	for _, key := range []string{"go", "node", "golangci-lint"} {
		if pins[key] == "" {
			t.Fatalf("%s missing %q pin", miseTomlPath, key)
		}
	}
	return pins
}

func assertDockerfileFrom(t *testing.T, pins map[string]string, image, wantTag string) {
	t.Helper()
	dockerfile, err := os.ReadFile(dockerfilePath)
	if err != nil {
		t.Fatalf("read %s: %v", dockerfilePath, err)
	}
	fromTags := map[string]string{}
	for _, match := range fromTag.FindAllSubmatch(dockerfile, -1) {
		fromTags[string(match[1])] = string(match[2])
	}
	got := fromTags[image]
	if got == wantTag {
		return
	}
	pinKey := image
	if image == "golang" {
		pinKey = "go"
	}
	t.Errorf("%s %s FROM is %q; mise.toml has %s = %q (want %s:%s)",
		dockerfilePath, image, got, pinKey, pins[pinKey], image, wantTag)
}

func assertGolangciLintRev(t *testing.T, wantRev string) {
	t.Helper()
	preCommit, err := os.ReadFile(preCommitYAMLPath)
	if err != nil {
		t.Fatalf("read %s: %v", preCommitYAMLPath, err)
	}
	revMatch := golangciLintRev.FindSubmatch(preCommit)
	if revMatch == nil {
		t.Fatalf("%s has no golangci-lint rev", preCommitYAMLPath)
	}
	if got := string(revMatch[1]); got != wantRev {
		t.Errorf("%s golangci-lint rev is %q; want %s", preCommitYAMLPath, got, wantRev)
	}
}

func readMisePins() (map[string]string, error) {
	raw, err := os.ReadFile(miseTomlPath)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", miseTomlPath, err)
	}
	pins := map[string]string{}
	for _, match := range misePinLine.FindAllSubmatch(raw, -1) {
		pins[string(match[1])] = string(match[2])
	}
	return pins, nil
}
