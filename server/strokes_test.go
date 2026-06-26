package main

import (
	"errors"
	"testing"
	"time"
)

// reachDrawingTurn drives a Game into a live Round 2 Drawing Turn and returns the Game ID and the
// active Describer. The Round-2 advance is forced directly (the round-loop choreography is covered
// elsewhere) so these tests stay focused on the canvas buffer and relay.
func reachDrawingTurn(t *testing.T, reg *Registry, entries ...string) (string, string) {
	t.Helper()
	gameID, _, _, _ := reachPlay(t, reg, entries...) //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	game.Round2Mode = Round2ModeDrawing
	game.Round = drawingRound
	// Forcing the Round number forward needs its score subtotal slot too (startNextRound would add
	// it on the real path), or creditEntry indexes RoundScores out of range.
	game.RoundScores = append(game.RoundScores, game.zeroScores())
	describerID := game.DescriberID
	if _, err := reg.StartTurn(gameID, describerID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	return gameID, describerID
}

func TestStrokeBufferLifecycle(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")

	stroke := strokeWire{ID: "s1", Color: "#1a1a2e", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.2}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected for the active Drawing Describer")
	}
	game := reg.Get(gameID)
	if game.LiveStroke == nil || len(game.LiveStroke.Points) != 1 {
		t.Fatalf("LiveStroke after start = %+v, want one point", game.LiveStroke)
	}
	if !reg.StrokePoints(gameID, describerID, "s1", []strokePoint{{X: 0.3, Y: 0.4}, {X: 0.5, Y: 0.6}}) {
		t.Fatalf("StrokePoints rejected")
	}
	if got := len(game.LiveStroke.Points); got != 3 {
		t.Fatalf("LiveStroke points after append = %d, want 3", got)
	}
	if !reg.StrokeEnd(gameID, describerID, "s1") {
		t.Fatalf("StrokeEnd rejected")
	}
	if game.LiveStroke != nil {
		t.Fatalf("LiveStroke after end = %+v, want nil", game.LiveStroke)
	}
	if len(game.Strokes) != 1 || len(game.Strokes[0].Points) != 3 {
		t.Fatalf("completed buffer = %+v, want one 3-point stroke", game.Strokes)
	}
}

func TestStrokeRejectedForNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	other := ""
	for _, p := range reg.Get(gameID).Players {
		if p.ID != describerID {
			other = p.ID
			break
		}
	}
	stroke := strokeWire{ID: "x", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if reg.StrokeStart(gameID, other, stroke) {
		t.Fatalf("StrokeStart accepted from a non-Describer")
	}
	if reg.Get(gameID).LiveStroke != nil {
		t.Fatalf("a non-Describer stroke mutated the buffer")
	}
}

func TestStrokeRejectedOutsideDrawing(t *testing.T) {
	t.Parallel()
	stroke := strokeWire{ID: "s", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}

	t.Run("round 1", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round2Mode = Round2ModeDrawing // mode is Drawing, but it is still Round 1
		describerID := game.DescriberID
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("StartTurn: %v", err)
		}
		if reg.StrokeStart(gameID, describerID, stroke) {
			t.Fatalf("StrokeStart accepted in Round 1")
		}
	})

	t.Run("charades mode", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round = drawingRound // Round 2, but the mode is the default Charades
		describerID := game.DescriberID
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("StartTurn: %v", err)
		}
		if reg.StrokeStart(gameID, describerID, stroke) {
			t.Fatalf("StrokeStart accepted in Charades mode")
		}
	})

	t.Run("turn not active", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round2Mode = Round2ModeDrawing
		game.Round = drawingRound // Drawing Round 2, but the Turn is still awaiting Start
		if reg.StrokeStart(gameID, game.DescriberID, stroke) {
			t.Fatalf("StrokeStart accepted before the Turn started")
		}
	})
}

func TestStrokesClearedOnGotIt(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	// Two Entries so "Got it" continues the Turn (the next Entry is drawn) rather than ending it.
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	if len(reg.Get(gameID).Strokes) != 1 {
		t.Fatalf("buffer not populated before Got it")
	}
	if _, err := reg.GotIt(gameID, describerID, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if got := reg.Get(gameID).Strokes; len(got) != 0 {
		t.Fatalf("buffer after Got it = %+v, want empty (canvas clears for the next Entry)", got)
	}
}

func TestStrokesClearedOnTimeout(t *testing.T) {
	t.Parallel()
	now := time.Unix(0, 0)
	reg := withClock(now)
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	if len(reg.Get(gameID).Strokes) != 1 {
		t.Fatalf("buffer not populated before timeout")
	}
	if got := reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second)); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d transitions, want 1", len(got))
	}
	if got := reg.Get(gameID).Strokes; len(got) != 0 {
		t.Fatalf("buffer after timeout = %+v, want empty", got)
	}
}

func TestStrokesInScopedSnapshot(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "done")
	// Leave a second stroke in progress so the snapshot must include the live stroke too.
	live := strokeWire{ID: "live", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.2, Y: 0.2}}}
	if !reg.StrokeStart(gameID, describerID, live) {
		t.Fatalf("StrokeStart for the live stroke rejected")
	}

	// A non-Describer rebuilds the public canvas from the snapshot (and never sees the Entry text).
	other := ""
	for _, p := range reg.Get(gameID).Players {
		if p.ID != describerID {
			other = p.ID
			break
		}
	}
	snap, ok := reg.ScopedSnapshot(gameID, other)
	if !ok {
		t.Fatalf("ScopedSnapshot missing")
	}
	if len(snap.Strokes) != 2 {
		t.Fatalf("snapshot strokes = %d, want 2 (completed + live)", len(snap.Strokes))
	}
	if snap.Turn != nil && snap.Turn.Entry != nil {
		t.Fatalf("snapshot leaked the Entry to a non-Describer")
	}
}

func startAndEndStroke(t *testing.T, reg *Registry, gameID, describerID, strokeID string) {
	t.Helper()
	stroke := strokeWire{ID: strokeID, Color: "#1a1a2e", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart(%q) rejected", strokeID)
	}
	if !reg.StrokeEnd(gameID, describerID, strokeID) {
		t.Fatalf("StrokeEnd(%q) rejected", strokeID)
	}
}

func TestUpdateSettingsRound2Mode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	drawing := round2ModeDrawing
	settings, err := reg.UpdateSettings(game.ID, nil, nil, &drawing)
	if err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	if settings.Round2Mode != round2ModeDrawing {
		t.Fatalf("wire round2Mode = %q, want %q", settings.Round2Mode, round2ModeDrawing)
	}
	if reg.Get(game.ID).Round2Mode != Round2ModeDrawing {
		t.Fatalf("stored round2Mode not Drawing")
	}
}

func TestUpdateSettingsRound2ModeOutOfRange(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	bad := "scribble"
	_, err := reg.UpdateSettings(game.ID, nil, nil, &bad)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != settingsBoundsCode {
		t.Fatalf("UpdateSettings out-of-range = %v, want %s", err, settingsBoundsCode)
	}
}

func TestUpdateSettingsRound2ModeFrozenAfterLock(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	drawing := round2ModeDrawing
	_, err := reg.UpdateSettings(game.ID, nil, nil, &drawing)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != wrongStageCode {
		t.Fatalf("UpdateSettings after lock = %v, want %s", err, wrongStageCode)
	}
}
