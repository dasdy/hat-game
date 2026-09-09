package registry

import (
	"strings"
	"testing"
)

func TestJoinCodeLength(t *testing.T) {
	t.Parallel()
	code := newJoinCode()
	if len(code) != joinCodeLength {
		t.Fatalf("join code length = %d, want %d", len(code), joinCodeLength)
	}
	for _, ch := range code {
		if !strings.ContainsRune(joinCodeAlphabet, ch) {
			t.Fatalf("join code %q contains invalid character %q", code, string(ch))
		}
	}
}
