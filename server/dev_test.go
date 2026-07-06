package main

import (
	"net/http/httptest"
	"testing"
)

// devReachPlay drives a Game into Play with the given Entries and returns the Game ID plus the
// opening Describer, keeping the dev tests focused on the shortcut behavior.
func devReachPlay(t *testing.T, reg *Registry, entries ...string) (string, string) {
	t.Helper()
	gameID, players, _, _ := reachPlay(t, reg, entries...)
	if len(players) == 0 {
		t.Fatal("reachPlay returned no players")
	}
	return gameID, reg.Get(gameID).DescriberID
}

func mustStartTurn(t *testing.T, reg *Registry, gameID, describer string) {
	t.Helper()
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
}

func mustGotIt(t *testing.T, reg *Registry, gameID, describer string) {
	t.Helper()
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
}

// TestDevSkipTurnEntersTimeoutRecap verifies the dev Skip Timer command ends the Turn through the
// same path as a real clock expiry: the in-hand Entry becomes a missed recap row and the Turn
// enters a timeout recap (issue 68, ADR 0010).
func TestDevSkipTurnEntersTimeoutRecap(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describer := devReachPlay(t, reg, "alpha", "bravo", "charlie")
	mustStartTurn(t, reg, gameID, describer)

	transition, err := reg.DevSkipTurn(gameID)
	if err != nil {
		t.Fatalf("DevSkipTurn: %v", err)
	}
	if got := transition.Payload["reason"]; got != recapReasonTimeout {
		t.Fatalf("recap reason = %v, want %q", got, recapReasonTimeout)
	}

	game := reg.Get(gameID)
	if !game.inRecap() || game.RecapReason != recapReasonTimeout {
		t.Fatalf("phase = %v, reason = %q, want recap / timeout", game.Phase, game.RecapReason)
	}
	if len(game.TurnLog) != 1 || game.TurnLog[0].Outcome != turnOutcomeMissed {
		t.Fatalf("TurnLog = %+v, want one missed row", game.TurnLog)
	}

	// Confirm returns the missed Entry to the Hat (no steal), so all three Entries are drawable again.
	confirmRecapOK(t, reg, gameID, describer)
	if got := len(reg.Get(gameID).Hat); got != 3 {
		t.Fatalf("Hat after confirm = %d, want 3", got)
	}
}

func TestDevSkipTurnRejectedWhenNoTurnActive(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _ := devReachPlay(t, reg, "alpha", "bravo")
	// No StartTurn: the Turn is awaiting Start, not in progress.
	_, err := reg.DevSkipTurn(gameID)
	assertCommandError(t, err, "TURN_NOT_ACTIVE")
}

// TestDevJumpToRoundCarriesScoresAndRefills verifies Jump to Round advances one Round with
// cumulative Scores intact, a fully refilled Hat, and current-Round progress discarded.
func TestDevJumpToRoundCarriesScoresAndRefills(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describer := devReachPlay(t, reg, "alpha", "bravo", "charlie")
	mustStartTurn(t, reg, gameID, describer)
	mustGotIt(t, reg, gameID, describer)
	scoreBefore := totalScore(reg.Get(gameID))
	if scoreBefore != 1 {
		t.Fatalf("total score before jump = %d, want 1", scoreBefore)
	}

	if _, err := reg.DevJumpToRound(gameID); err != nil {
		t.Fatalf("DevJumpToRound: %v", err)
	}

	game := reg.Get(gameID)
	if game.Round != 2 || len(game.Hat) != 3 {
		t.Fatalf("Round = %d, Hat = %d, want 2 / 3", game.Round, len(game.Hat))
	}
	if totalScore(game) != scoreBefore {
		t.Fatalf("total score after jump = %d, want %d (carried forward)", totalScore(game), scoreBefore)
	}
	if len(game.RoundScores) != 2 {
		t.Fatalf("RoundScores len = %d, want 2", len(game.RoundScores))
	}
	if game.Phase != PhaseAwaitingStart || game.CurrentEntry != nil {
		t.Fatalf("phase = %v, currentEntry = %v, want awaitingStart / nil", game.Phase, game.CurrentEntry)
	}
}

// TestDevJumpToRoundClearsPenaltyState verifies held Entries and draw restrictions are reset so the
// next Round starts from a pristine sealed pool.
func TestDevJumpToRoundClearsPenaltyState(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describer := devReachPlay(t, reg, "alpha", "bravo", "charlie")
	useHardPenalty(t, reg, gameID)
	mustStartTurn(t, reg, gameID, describer)
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}

	if _, err := reg.DevJumpToRound(gameID); err != nil {
		t.Fatalf("DevJumpToRound: %v", err)
	}

	game := reg.Get(gameID)
	if len(game.PenaltyHold) != 0 {
		t.Fatalf("PenaltyHold = %d, want 0", len(game.PenaltyHold))
	}
	for _, entry := range game.SealedEntries {
		if entry.RestrictedFromUnitID != "" {
			t.Fatalf("sealed entry %q still restricted to %q", entry.Text, entry.RestrictedFromUnitID)
		}
	}
	if got := len(game.Hat); got != 3 {
		t.Fatalf("Hat = %d, want 3 (all entries drawable)", got)
	}
}

func TestDevJumpToRoundRejectedOnFinalRound(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _ := devReachPlay(t, reg, "alpha", "bravo")
	reg.Get(gameID).Round = totalRounds
	_, err := reg.DevJumpToRound(gameID)
	assertCommandError(t, err, "DEV_AT_FINAL_ROUND")
}

// TestDevJumpToFinished verifies the Game ends with the current Scores and a scoreboard.
func TestDevJumpToFinished(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describer := devReachPlay(t, reg, "alpha", "bravo", "charlie")
	mustStartTurn(t, reg, gameID, describer)
	mustGotIt(t, reg, gameID, describer)

	result, err := reg.DevJumpToFinished(gameID)
	if err != nil {
		t.Fatalf("DevJumpToFinished: %v", err)
	}
	if reg.Get(gameID).Stage != StageFinished {
		t.Fatalf("stage = %v, want finished", reg.Get(gameID).Stage)
	}
	if result.Scoreboard == nil {
		t.Fatalf("Scoreboard is nil, want a final tally")
	}
	if sumInts(result.Scores) != 1 {
		t.Fatalf("final total score = %d, want 1 (carried forward)", sumInts(result.Scores))
	}
}

func TestDevJumpToFinishedRejectedOutsidePlay(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _ := lockedSubmission(t, reg)
	_, err := reg.DevJumpToFinished(gameID)
	assertCommandError(t, err, "WRONG_STAGE")
}

// TestDevFillEntriesTopsUpOnlyMissing verifies fill leaves real Entries in place and brings every
// Player up to entriesPerPlayer.
func TestDevFillEntriesTopsUpOnlyMissing(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := lockedSubmission(t, reg)
	perPlayer := reg.Get(gameID).EntriesPerPlayer

	// Player 0 already typed two real Entries; the rest typed none.
	submitEntryOK(t, reg, gameID, players[0].Player.ID, "real one")
	submitEntryOK(t, reg, gameID, players[0].Player.ID, "real two")

	filled, err := reg.DevFillEntries(gameID)
	if err != nil {
		t.Fatalf("DevFillEntries: %v", err)
	}
	// Player 0 needed perPlayer-2; the other three needed perPlayer each.
	if wantFilled := (perPlayer - 2) + 3*perPlayer; len(filled) != wantFilled {
		t.Fatalf("filled count = %d, want %d", len(filled), wantFilled)
	}

	game := reg.Get(gameID)
	for _, player := range players {
		if got := len(game.Submissions[player.Player.ID]); got != perPlayer {
			t.Fatalf("player %s has %d entries, want %d", player.Player.ID, got, perPlayer)
		}
	}
	// The two real Entries kept their text (fill appends, never overwrites).
	if game.Submissions[players[0].Player.ID][0].Text != "real one" {
		t.Fatalf("first entry overwritten: %q", game.Submissions[players[0].Player.ID][0].Text)
	}
}

func TestDevFillEntriesRejectedOutsideSubmission(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _ := devReachPlay(t, reg, "alpha")
	_, err := reg.DevFillEntries(gameID)
	assertCommandError(t, err, "WRONG_STAGE")
}

// TestDevCommandRejectedWhenDevModeDisabled is the production-boundary check (Gating req #2): a
// server started without HAT_DEV_MODE must answer dev commands as UNKNOWN_COMMAND, honoring nothing.
func TestDevCommandRejectedWhenDevModeDisabled(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	hub := NewHub() // devEnabled defaults to false
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "devJumpToFinished", struct{}{})
	env := expect(t, host, eventError)
	if code := payloadMap(t, env)["code"]; code != "UNKNOWN_COMMAND" {
		t.Fatalf("error code = %v, want UNKNOWN_COMMAND", code)
	}
}

// TestDevCommandHonoredWhenDevModeEnabled verifies a dev-enabled server drives the transition.
func TestDevCommandHonoredWhenDevModeEnabled(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	hub := NewHub()
	hub.devEnabled = true
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	gameID, _, all := reachPlayWS(t, srv, registry)
	// The Host (all[0]) sends the dev command; dev commands are Host-scoped.
	sendCommand(t, all[0], "devJumpToFinished", struct{}{})
	payload := drainAll(t, eventStageChanged, all...)
	if payload["stage"] != StageFinished.String() {
		t.Fatalf("stage = %v, want finished", payload["stage"])
	}
	if registry.Get(gameID).Stage != StageFinished {
		t.Fatalf("game stage = %v, want finished", registry.Get(gameID).Stage)
	}
}

func totalScore(game *Game) int {
	return sumInts(game.Scores)
}

func sumInts(m map[string]int) int {
	total := 0
	for _, v := range m {
		total += v
	}
	return total
}
