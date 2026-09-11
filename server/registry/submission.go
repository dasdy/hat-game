package registry

import (
	"slices"

	"github.com/dasdy/hat-game/server/domain"
)

// SubmitEntryResult is returned after a successful SubmitEntry.
type SubmitEntryResult struct {
	EntryID string
	Count   int
	Done    bool
	Seq     uint64
}

// editEntryResult is returned after a successful EditEntry.
type editEntryResult struct {
	EntryID string
	Text    string
	Count   int
	Done    bool
	Seq     uint64
}

// removeEntryResult is returned after a successful RemoveEntry.
type removeEntryResult struct {
	Count int
	Done  bool
	Seq   uint64
}

// SubmitEntry appends one author-private Entry during Submission.
func (r *Registry) SubmitEntry(gameID, playerID, text string) (SubmitEntryResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (SubmitEntryResult, error) {
		if game.PlayerByID(playerID) == nil {
			return SubmitEntryResult{}, domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		trimmed, err := domain.ValidateMaxLenText(text, domain.MaxEntryLen, domain.EntryInvalidCode)
		if err != nil {
			return SubmitEntryResult{}, err
		}
		drafts := game.Submissions[playerID]
		if len(drafts) >= game.EntriesPerPlayer {
			return SubmitEntryResult{}, domain.CommandError{Code: "ENTRY_LIMIT"}
		}
		entry := domain.EntryDraft{ID: newEntryID(), Text: trimmed}
		game.Submissions[playerID] = append(drafts, entry)
		count := len(game.Submissions[playerID])
		return SubmitEntryResult{
			EntryID: entry.ID,
			Count:   count,
			Done:    count >= game.EntriesPerPlayer,
			Seq:     game.nextEventSeq(),
		}, nil
	}, guardSubmission)
}

// EditEntry replaces the text of one of the author's own not-yet-sealed Entries in place,
// keeping its list position and stable ID (issue 70). The Entry count is unchanged, so a
// fully-submitted author stays "done".
func (r *Registry) EditEntry(gameID, playerID, entryID, text string) (editEntryResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (editEntryResult, error) {
		if game.PlayerByID(playerID) == nil {
			return editEntryResult{}, domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		trimmed, err := domain.ValidateMaxLenText(text, domain.MaxEntryLen, domain.EntryInvalidCode)
		if err != nil {
			return editEntryResult{}, err
		}
		drafts := game.Submissions[playerID]
		idx := slices.IndexFunc(drafts, func(d domain.EntryDraft) bool { return d.ID == entryID })
		if idx < 0 {
			return editEntryResult{}, domain.CommandError{Code: "ENTRY_NOT_FOUND"}
		}
		drafts[idx].Text = trimmed
		count := len(drafts)
		return editEntryResult{
			EntryID: entryID,
			Text:    trimmed,
			Count:   count,
			Done:    count >= game.EntriesPerPlayer,
			Seq:     game.nextEventSeq(),
		}, nil
	}, guardSubmission)
}

// RemoveEntry deletes one of the author's own not-yet-sealed Entries (issue 70). Dropping below
// the quota re-opens the author's "done" state, which is derived from the count.
func (r *Registry) RemoveEntry(gameID, playerID, entryID string) (removeEntryResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (removeEntryResult, error) {
		if game.PlayerByID(playerID) == nil {
			return removeEntryResult{}, domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		drafts := game.Submissions[playerID]
		idx := slices.IndexFunc(drafts, func(d domain.EntryDraft) bool { return d.ID == entryID })
		if idx < 0 {
			return removeEntryResult{}, domain.CommandError{Code: "ENTRY_NOT_FOUND"}
		}
		game.Submissions[playerID] = slices.Delete(drafts, idx, idx+1)
		count := len(game.Submissions[playerID])
		return removeEntryResult{
			Count: count,
			Done:  count >= game.EntriesPerPlayer,
			Seq:   game.nextEventSeq(),
		}, nil
	}, guardSubmission)
}
