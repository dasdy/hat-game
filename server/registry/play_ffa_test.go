package registry

import (
	"errors"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// reachFFAPlay creates a Free-for-all Game, joins the named Players, locks the roster, seeds the
// Hat from the first Player's drafts, and starts Play. It returns the Game ID and the joined
// Players in rotation (join) order — players[0] is the opening Describer.
func reachFFAPlay(t *testing.T, reg *Registry, names []string, entries ...string) (string, []JoinResult) {
	t.Helper()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, names...)
	if _, err := reg.SetPlayFormat(game.ID, asHost(t, reg, game.ID), domain.PlayFormatFreeForAll.String()); err != nil {
		t.Fatalf("SetPlayFormat: %v", err)
	}
	lockRosterOK(t, reg, game.ID)
	for _, text := range entries {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	return game.ID, players
}

// playFFARoundCrediting drains the Hat for the current Describer, crediting guesserID on every
// Entry, and returns the round-boundary result.
func playFFARoundCrediting(t *testing.T, reg *Registry, gameID, guesserID string) GotItResult {
	t.Helper()
	describer := reg.Get(gameID).DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	for {
		res, err := reg.GotIt(gameID, describer, guesserID)
		if err != nil {
			t.Fatalf("GotIt: %v", err)
		}
		if res.Boundary == domain.GotItEnterRecap {
			confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
			if err != nil {
				t.Fatalf("ConfirmTurnRecap: %v", err)
			}
			return GotItResult{
				Boundary:             confirmed.Boundary,
				Scores:               confirmed.Scores,
				Scoreboard:           confirmed.Scoreboard,
				Round:                confirmed.Round,
				RoundScores:          confirmed.RoundScores,
				IntermissionDeadline: confirmed.IntermissionDeadline,
			}
		}
		if res.Boundary != domain.GotItContinue {
			return res
		}
	}
}

func TestFFAStartPlayRotatesPlayers(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo", "Iris"}, "a", "b")

	stored := reg.Get(gameID)
	if got, want := len(stored.TeamOrder), len(players); got != want {
		t.Fatalf("rotation units = %d, want %d (one per Player)", got, want)
	}
	for i, player := range players {
		if stored.TeamOrder[i] != player.Player.ID {
			t.Fatalf("rotation[%d] = %q, want Player %q", i, stored.TeamOrder[i], player.Player.ID)
		}
		if _, ok := stored.Scores[player.Player.ID]; !ok {
			t.Fatalf("Scores missing Player %q", player.Player.ID)
		}
	}
	if stored.DescriberID != players[0].Player.ID {
		t.Fatalf("opening Describer = %q, want first Player %q", stored.DescriberID, players[0].Player.ID)
	}
}

func TestFFAGotItCreditsDescriberAndGuesser(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo", "Iris"}, "a", "b")
	describer, guesser := players[0].Player.ID, players[1].Player.ID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, guesser)
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItContinue {
		t.Fatalf("boundary = %q, want continue (one Entry still in Hat)", res.Boundary)
	}
	if res.Scores[describer] != 2 {
		t.Fatalf("Describer score = %d, want 2", res.Scores[describer])
	}
	if res.Scores[guesser] != 1 {
		t.Fatalf("Guesser score = %d, want 1", res.Scores[guesser])
	}
	if res.Scores[players[2].Player.ID] != 0 {
		t.Fatalf("uncredited Player score = %d, want 0", res.Scores[players[2].Player.ID])
	}
}

func TestFFAGotItRejectsInvalidCredit(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "a", "b")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	for _, guesser := range []string{"", describer, "nobody"} {
		_, err := reg.GotIt(gameID, describer, guesser)
		var cmdErr domain.CommandError
		if !errors.As(err, &cmdErr) || cmdErr.Code != domain.InvalidCreditCode {
			t.Fatalf("GotIt credit %q = %v, want %s", guesser, err, domain.InvalidCreditCode)
		}
	}
	// A rejected credit must not consume the Entry or move the score.
	stored := reg.Get(gameID)
	if stored.CurrentEntry == nil {
		t.Fatal("rejected GotIt consumed the in-hand Entry")
	}
	if stored.Scores[describer] != 0 {
		t.Fatalf("Describer score after rejected credits = %d, want 0", stored.Scores[describer])
	}
}

func TestFFATurnTimeoutAdvancesToNextPlayer(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo", "Iris"}, "a", "b")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	expireAndConfirmTurn(t, reg, gameID, now.Add(domain.DefaultTurnDuration+time.Second))
	stored := reg.Get(gameID)
	if stored.DescriberID != players[1].Player.ID {
		t.Fatalf("Describer after timeout = %q, want next Player %q", stored.DescriberID, players[1].Player.ID)
	}
	// No steal: the timed-out Entry returns to the Hat (both Entries available again).
	if len(stored.Hat) != 2 {
		t.Fatalf("hat after timeout = %d, want 2 (Entry returned)", len(stored.Hat))
	}
}

func TestFFARoundBoundaryCarriesToSamePlayer(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo", "Iris"}, "a")

	// FFA parity with Teams (issue 75, ADR 0016): emptying the Hat mid-Turn carries the leftover
	// time to the SAME Describer into the next Round — not the next Player.
	res := playFFARoundCrediting(t, reg, gameID, players[1].Player.ID)
	if res.Boundary != domain.GotItRoundCarry {
		t.Fatalf("boundary = %q, want roundCarry", res.Boundary)
	}
	if got := reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second)); len(got) != 0 {
		t.Fatalf("carry-over opened an intermission: %d transitions", len(got))
	}
	stored := reg.Get(gameID)
	if stored.Round != 2 {
		t.Fatalf("round = %d, want 2", stored.Round)
	}
	if stored.DescriberID != players[0].Player.ID {
		t.Fatalf("Round 2 Describer = %q, want same Player %q", stored.DescriberID, players[0].Player.ID)
	}
	if stored.Phase != domain.PhaseAwaitingStart || stored.CarryRemaining <= 0 {
		t.Fatalf("carry-over not armed: phase=%v carry=%v", stored.Phase, stored.CarryRemaining)
	}
}

func TestFFAScoreboardRanksPlayers(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "a", "b")
	mara, theo := players[0].Player.ID, players[1].Player.ID

	// Rounds end via the timeout path so the rotation advances to the next Player each Round
	// (issue 75, ADR 0016: a Round ends into an intermission — next unit — only with no leftover
	// time; a mid-Turn Hat exhaustion would carry over to the same Player instead).
	// Round 1: Mara describes, credits Theo on both Entries (Mara +4, Theo +2).
	reachRoundIntermission(t, reg, gameID, theo)
	reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second))
	// Round 2: Theo describes (pointer carried), credits Mara (Theo +4, Mara +2).
	reachRoundIntermission(t, reg, gameID, mara)
	reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second))
	// Round 3: Mara describes again, credits Theo (Mara +4, Theo +2) → Game finishes.
	final := reachRoundIntermission(t, reg, gameID, theo)

	if final.Boundary != domain.GotItFinished {
		t.Fatalf("boundary = %q, want finished", final.Boundary)
	}
	if final.Scoreboard == nil {
		t.Fatal("finished result carried no scoreboard")
	}
	if got := final.Scoreboard.Cumulative[mara]; got != 10 {
		t.Fatalf("Mara cumulative = %d, want 10", got)
	}
	if got := final.Scoreboard.Cumulative[theo]; got != 8 {
		t.Fatalf("Theo cumulative = %d, want 8", got)
	}
	if len(final.Scoreboard.Winners) != 1 || final.Scoreboard.Winners[0] != mara {
		t.Fatalf("winners = %v, want [Mara %q]", final.Scoreboard.Winners, mara)
	}
}
