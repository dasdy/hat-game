package registry

import "slices"

const (
	maxEntryLen      = 100
	entryInvalidCode = "ENTRY_INVALID"
)

// SubmitEntryResult is returned after a successful SubmitEntry.
type SubmitEntryResult struct {
	EntryID string
	Count   int
	Done    bool
}

// editEntryResult is returned after a successful EditEntry.
type editEntryResult struct {
	EntryID string
	Text    string
	Count   int
	Done    bool
}

// removeEntryResult is returned after a successful RemoveEntry.
type removeEntryResult struct {
	Count int
	Done  bool
}

// SubmitEntry appends one author-private Entry during Submission.
func (r *Registry) SubmitEntry(gameID, playerID, text string) (SubmitEntryResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (SubmitEntryResult, error) {
		if game.PlayerByID(playerID) == nil {
			return SubmitEntryResult{}, commandError{Code: "PLAYER_NOT_FOUND"}
		}
		trimmed, err := validateMaxLenText(text, maxEntryLen, entryInvalidCode)
		if err != nil {
			return SubmitEntryResult{}, err
		}
		drafts := game.Submissions[playerID]
		if len(drafts) >= game.EntriesPerPlayer {
			return SubmitEntryResult{}, commandError{Code: "ENTRY_LIMIT"}
		}
		entry := EntryDraft{ID: newEntryID(), Text: trimmed}
		game.Submissions[playerID] = append(drafts, entry)
		count := len(game.Submissions[playerID])
		return SubmitEntryResult{
			EntryID: entry.ID,
			Count:   count,
			Done:    count >= game.EntriesPerPlayer,
		}, nil
	}, guardSubmission)
}

// EditEntry replaces the text of one of the author's own not-yet-sealed Entries in place,
// keeping its list position and stable ID (issue 70). The Entry count is unchanged, so a
// fully-submitted author stays "done".
func (r *Registry) EditEntry(gameID, playerID, entryID, text string) (editEntryResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (editEntryResult, error) {
		if game.PlayerByID(playerID) == nil {
			return editEntryResult{}, commandError{Code: "PLAYER_NOT_FOUND"}
		}
		trimmed, err := validateMaxLenText(text, maxEntryLen, entryInvalidCode)
		if err != nil {
			return editEntryResult{}, err
		}
		drafts := game.Submissions[playerID]
		idx := slices.IndexFunc(drafts, func(d EntryDraft) bool { return d.ID == entryID })
		if idx < 0 {
			return editEntryResult{}, commandError{Code: "ENTRY_NOT_FOUND"}
		}
		drafts[idx].Text = trimmed
		count := len(drafts)
		return editEntryResult{
			EntryID: entryID,
			Text:    trimmed,
			Count:   count,
			Done:    count >= game.EntriesPerPlayer,
		}, nil
	}, guardSubmission)
}

// RemoveEntry deletes one of the author's own not-yet-sealed Entries (issue 70). Dropping below
// the quota re-opens the author's "done" state, which is derived from the count.
func (r *Registry) RemoveEntry(gameID, playerID, entryID string) (removeEntryResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (removeEntryResult, error) {
		if game.PlayerByID(playerID) == nil {
			return removeEntryResult{}, commandError{Code: "PLAYER_NOT_FOUND"}
		}
		drafts := game.Submissions[playerID]
		idx := slices.IndexFunc(drafts, func(d EntryDraft) bool { return d.ID == entryID })
		if idx < 0 {
			return removeEntryResult{}, commandError{Code: "ENTRY_NOT_FOUND"}
		}
		game.Submissions[playerID] = slices.Delete(drafts, idx, idx+1)
		count := len(game.Submissions[playerID])
		return removeEntryResult{
			Count: count,
			Done:  count >= game.EntriesPerPlayer,
		}, nil
	}, guardSubmission)
}

func (g *Game) SubmissionProgressWire() SubmissionProgressWire {
	players := make([]SubmissionPlayerWire, 0, len(g.Players))
	doneCount := 0
	for _, player := range g.Players {
		count := len(g.Submissions[player.ID])
		done := count >= g.EntriesPerPlayer
		if done {
			doneCount++
		}
		players = append(players, SubmissionPlayerWire{
			PlayerID: player.ID,
			Count:    count,
			Done:     done,
		})
	}
	return SubmissionProgressWire{
		DoneCount:    doneCount,
		TotalPlayers: len(g.Players),
		Players:      players,
	}
}

func (g *Game) myEntriesWire(playerID string) []EntryWire {
	drafts := g.Submissions[playerID]
	out := make([]EntryWire, 0, len(drafts))
	for _, draft := range drafts {
		out = append(out, EntryWire(draft))
	}
	return out
}
