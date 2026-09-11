package main

// HTTP-level fixtures. The Registry-level ones this package used to carry moved to
// server/internal/testutil when the hub became its own package (ADR 0013 phase 3): both test
// binaries need them, and neither imports the other, so there is no longer a reason for two
// copies. registry's own white-box tests keep theirs (registry/fixtures_test.go) — importing a
// package that imports registry would be a cycle.

import (
	"net/http"

	"github.com/dasdy/hat-game/server/hub"
	"github.com/dasdy/hat-game/server/registry"
)

// testHandler builds the full HTTP handler with permissive security settings for tests.
func testHandler(reg *registry.Registry, transport *hub.Hub) http.Handler {
	sec := NewSecurity(SecurityConfig{})
	return newServer(reg, transport, sec)
}
