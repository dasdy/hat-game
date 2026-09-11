package registry

import (
	"errors"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func TestHandoffSafe(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		game *domain.Game
		want bool
	}{
		{"configuration", &domain.Game{Stage: domain.StageConfiguration}, true},
		{"submission", &domain.Game{Stage: domain.StageSubmission}, true},
		{"play awaiting start", &domain.Game{Stage: domain.StagePlay, Phase: domain.PhaseAwaitingStart}, true},
		{"play mid turn", &domain.Game{Stage: domain.StagePlay, Phase: domain.PhaseInProgress}, false},
		{"play intermission",
			&domain.Game{Stage: domain.StagePlay, IntermissionUntil: mustTime("2020-01-02T00:00:00Z")}, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if got := domain.HandoffSafe(tc.game); got != tc.want {
				t.Fatalf("HandoffSafe() = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestRemovePlayerFromRegistry(t *testing.T) {
	t.Parallel()
	reg := withClock(time.Unix(1_700_000_000, 0))
	game := mustCreate(t, reg)
	host := joinPlayers(t, reg, game.ID, "Mara")[0]
	theo := joinPlayers(t, reg, game.ID, "Theo")[0]

	if _, err := reg.RemovePlayer(game.ID, theo.Player.ID); err != nil {
		t.Fatalf("RemovePlayer: %v", err)
	}
	stored := reg.Get(game.ID)
	if stored.PlayerByID(theo.Player.ID) != nil {
		t.Fatal("theo should be removed")
	}
	if stored.PlayerByID(host.Player.ID) == nil {
		t.Fatal("host should remain")
	}

	if _, err := reg.RemovePlayer(game.ID, host.Player.ID); err == nil {
		t.Fatal("RemovePlayer host should fail")
	} else {
		var cmdErr domain.CommandError
		if !errors.As(err, &cmdErr) || cmdErr.Code != "CANNOT_REMOVE_HOST" {
			t.Fatalf("RemovePlayer host err = %v, want CANNOT_REMOVE_HOST", err)
		}
	}
}

func TestRenamePlayerFromRegistry(t *testing.T) {
	t.Parallel()
	const trimmedName = "Theodore"
	reg := withClock(time.Unix(1_700_000_000, 0))
	game := mustCreate(t, reg)
	theo := joinPlayers(t, reg, game.ID, "Theo")[0]

	name, _, err := reg.RenamePlayer(game.ID, theo.Player.ID, "  Theodore  ")
	if err != nil {
		t.Fatalf("RenamePlayer: %v", err)
	}
	if name != trimmedName {
		t.Fatalf("RenamePlayer returned %q, want trimmed %q", name, trimmedName)
	}
	if stored := reg.Get(game.ID).PlayerByID(theo.Player.ID); stored.Nickname != trimmedName {
		t.Fatalf("stored nickname = %q, want %q", stored.Nickname, trimmedName)
	}

	if _, _, err := reg.RenamePlayer(game.ID, "ghost", "X"); err == nil {
		t.Fatal("RenamePlayer unknown player should fail")
	} else {
		var cmdErr domain.CommandError
		if !errors.As(err, &cmdErr) || cmdErr.Code != "PLAYER_NOT_FOUND" {
			t.Fatalf("RenamePlayer unknown err = %v, want PLAYER_NOT_FOUND", err)
		}
	}

	if _, _, err := reg.RenamePlayer(game.ID, theo.Player.ID, "   "); err == nil {
		t.Fatal("RenamePlayer blank name should fail")
	} else {
		var cmdErr domain.CommandError
		if !errors.As(err, &cmdErr) || cmdErr.Code != "NICKNAME_INVALID" {
			t.Fatalf("RenamePlayer blank err = %v, want NICKNAME_INVALID", err)
		}
	}
}

func mustTime(s string) time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		panic(err)
	}
	return t
}
