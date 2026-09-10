package registry

import (
	"errors"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

// TestRegistryCreateRejectsAtCap pins issue 82: once the live-Game count reaches maxGames, Create
// rejects with the stable REGISTRY_FULL code and does not append, so the registry has a
// steady-state bound the reaper's lifetime TTLs cannot provide.
func TestRegistryCreateRejectsAtCap(t *testing.T) {
	t.Parallel()
	const maxGames = 2
	reg := NewRegistry(WithMaxGames(maxGames))

	for i := range maxGames {
		if _, err := reg.Create(); err != nil {
			t.Fatalf("Create #%d below cap = %v, want success", i+1, err)
		}
	}

	_, err := reg.Create()
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != RegistryFullCode {
		t.Fatalf("Create at cap = %v, want %s", err, RegistryFullCode)
	}
	if reg.Len() != maxGames {
		t.Fatalf("Len after rejected Create = %d, want %d (no partial insert)", reg.Len(), maxGames)
	}
}

// TestRegistryReapingFreesCapacity pins that removing a Game (as the reaper does) reopens an
// admission slot: a create that was rejected at the cap succeeds once a Game is deleted.
func TestRegistryReapingFreesCapacity(t *testing.T) {
	t.Parallel()
	reg := NewRegistry(WithMaxGames(1))

	first, err := reg.Create()
	if err != nil {
		t.Fatalf("first Create = %v, want success", err)
	}
	if _, err := reg.Create(); err == nil {
		t.Fatalf("second Create at cap = nil, want %s", RegistryFullCode)
	}

	reg.Delete(first.ID)
	if _, err := reg.Create(); err != nil {
		t.Fatalf("Create after reaping a slot = %v, want success", err)
	}
}

// TestRegistryCapDisabled pins the unlimited escape hatch: maxGames == 0 never rejects, so dev
// modeling (HAT_MAX_GAMES=0) can create freely.
func TestRegistryCapDisabled(t *testing.T) {
	t.Parallel()
	reg := NewRegistry(WithMaxGames(0))

	for i := range 50 {
		if _, err := reg.Create(); err != nil {
			t.Fatalf("Create #%d with cap disabled = %v, want success", i+1, err)
		}
	}
}
