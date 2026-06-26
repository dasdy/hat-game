package main

import (
	"strings"
)

const maxEntryLen = 100

// submitEntryResult is returned after a successful SubmitEntry.
type submitEntryResult struct {
	EntryID string
	Count   int
	Done    bool
}

// SubmitEntry appends one author-private Entry during Submission.
func (r *Registry) SubmitEntry(gameID, playerID, text string) (submitEntryResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return submitEntryResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageSubmission {
		return submitEntryResult{}, commandError{Code: "WRONG_STAGE"}
	}
	if game.playerByID(playerID) == nil {
		return submitEntryResult{}, commandError{Code: "PLAYER_NOT_FOUND"}
	}
	trimmed := strings.TrimSpace(text)
	if trimmed == "" || len([]rune(trimmed)) > maxEntryLen {
		return submitEntryResult{}, commandError{Code: "ENTRY_INVALID"}
	}
	drafts := game.Submissions[playerID]
	if len(drafts) >= game.EntriesPerPlayer {
		return submitEntryResult{}, commandError{Code: "ENTRY_LIMIT"}
	}
	entry := entryDraft{ID: newEntryID(), Text: trimmed}
	game.Submissions[playerID] = append(drafts, entry)
	count := len(game.Submissions[playerID])
	return submitEntryResult{
		EntryID: entry.ID,
		Count:   count,
		Done:    count >= game.EntriesPerPlayer,
	}, nil
}

func (g *Game) submissionProgressWire() submissionProgressWire {
	players := make([]submissionPlayerWire, 0, len(g.Players))
	doneCount := 0
	for _, player := range g.Players {
		count := len(g.Submissions[player.ID])
		done := count >= g.EntriesPerPlayer
		if done {
			doneCount++
		}
		players = append(players, submissionPlayerWire{
			PlayerID: player.ID,
			Count:    count,
			Done:     done,
		})
	}
	return submissionProgressWire{
		DoneCount:    doneCount,
		TotalPlayers: len(g.Players),
		Players:      players,
	}
}

func (g *Game) myEntriesWire(playerID string) []entryWire {
	drafts := g.Submissions[playerID]
	out := make([]entryWire, 0, len(drafts))
	for _, draft := range drafts {
		out = append(out, entryWire(draft))
	}
	return out
}
