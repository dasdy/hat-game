package registry

// Outbound event payloads: one typed struct per sequenced server→client event (ADR 0013's
// "one home per direction"). Before this file every one of these was a hand-rolled
// map[string]any at its broadcast site, which made the wire contract something you had to
// reconstruct by reading thirty call sites, and made the ADR 0002 secrecy gate a string-keyed
// delete.
//
// They live here rather than in `hub` for two reasons. The data is registry command results, and
// the two payloads carrying a secret field have to be typed in the same package as
// ScopeEventPayload so the gate can stay a closed type switch over unexported methods (see
// scoping.go). Payloads that carry no Game state -- the welcome ack, errors, reclaimed seats and
// the drawing relay -- are transport framing and stay in `hub` with the envelope.
//
// Conditionally present keys are pointers, not `omitempty` scalars: a key that used to be absent
// must stay absent and a zero that used to be sent must still be sent, which `omitempty` on an
// int cannot express.

import "github.com/dasdy/hat-game/server/domain"

// EntryProgressWire is the entrySubmitted / entryEdited body: the author's submission progress
// plus the Entry itself. Entry is author-private (ADR 0002/0012) and is stripped for every other
// recipient by ScopeEventPayload -- builders set it unconditionally and never scope it themselves.
type EntryProgressWire struct {
	PlayerID string     `json:"playerId"`
	Count    int        `json:"count"`
	Done     bool       `json:"done"`
	Entry    *EntryWire `json:"entry,omitempty"`
}

// scopeFor clears the author-private Entry for anyone who is not its author. An unseated
// recipient (no id yet) sees no Entry either.
func (e EntryProgressWire) scopeFor(view RecipientView) any {
	if view.RecipientPlayerID == "" || e.PlayerID != view.RecipientPlayerID {
		e.Entry = nil
	}
	return e
}

// EntryRemovedWire is the entryRemoved body. It names the Entry by its opaque id and carries no
// text, so it needs no scoping.
type EntryRemovedWire struct {
	PlayerID string `json:"playerId"`
	ID       string `json:"id"`
	Count    int    `json:"count"`
	Done     bool   `json:"done"`
}

// TurnRecapWire is the turnRecap / turnRecapRevised body. Log carries Entry text and reaches the
// Describer alone (ADR 0010); ScopeEventPayload strips it for everyone else.
type TurnRecapWire struct {
	Reason         string             `json:"reason"`
	Turn           TurnWire           `json:"turn"`
	Scores         map[string]int     `json:"scores"`
	HatSize        int                `json:"hatSize"`
	TurnScore      int                `json:"turnScore"`
	WordsReturning int                `json:"wordsReturning"`
	RecapDeadline  int64              `json:"recapDeadline"`
	Log            []TurnLogEntryWire `json:"log,omitempty"`
}

// scopeFor clears the Describer-only recap log for every other recipient.
func (t TurnRecapWire) scopeFor(view RecipientView) any {
	if view.RecipientPlayerID == "" || view.Perspective != PerspectiveDescriber {
		t.Log = nil
	}
	return t
}

// TurnEventWire is the turnStarted / entryGuessed / entryPenalized body. The in-hand Entry rides
// nested inside Turn and is attached per recipient at construction (TurnEventPayload), not by
// ScopeEventPayload, which only gates top-level secrets.
type TurnEventWire struct {
	Turn      TurnWire `json:"turn"`
	HatSize   int      `json:"hatSize"`
	TurnScore int      `json:"turnScore"`
	// Scores is nil on turnStarted, which carries no score change.
	Scores map[string]int `json:"scores,omitempty"`
	// GuessedText is the just-guessed Entry text on entryGuessed -- public, since a guessed Entry
	// is no longer secret (issue 73, ADR 0002). Empty on turnStarted and entryPenalized.
	GuessedText string `json:"guessedText,omitempty"`
	// CanvasGen is the post-wipe drawing-buffer generation so live clients can adopt it before
	// stroke relays arrive (omit when 0 — never cleared).
	CanvasGen uint64 `json:"canvasGen,omitempty"`
}

// TurnEventPayload builds one recipient's Turn event body, attaching the in-hand Entry for the
// Describer alone (ADR 0002). turn is taken by value, so the overlay touches only this copy.
func TurnEventPayload(
	turn TurnWire, hatSize int, scores map[string]int, turnScore int,
	entry *EntryWire, guessedText string, canvasGen uint64, view RecipientView,
) TurnEventWire {
	if entry != nil && view.Perspective == PerspectiveDescriber {
		turn.Entry = entry
	}
	return TurnEventWire{
		Turn: turn, HatSize: hatSize, TurnScore: turnScore,
		Scores: scores, GuessedText: guessedText, CanvasGen: canvasGen,
	}
}

// TurnEndedWire is the turnEnded body: the Turn closed with the Hat exhausted but Penalty hold
// still occupied, so no recap follows.
type TurnEndedWire struct {
	Reason  string         `json:"reason"`
	Scores  map[string]int `json:"scores"`
	HatSize int            `json:"hatSize"`
	Turn    TurnWire       `json:"turn"`
}

// RoundEndedWire is the roundEnded body: the scoreboard intermission between Rounds.
type RoundEndedWire struct {
	Round                int              `json:"round"`
	Scores               map[string]int   `json:"scores"`
	RoundScores          []map[string]int `json:"roundScores"`
	IntermissionDeadline int64            `json:"intermissionDeadline"`
}

// RoundStartedWire is the roundStarted body, fanned out when the server clock auto-advances a
// Round. The opening Turn awaits Start, so it carries no Entry and needs no scoping.
type RoundStartedWire struct {
	Round   int            `json:"round"`
	HatSize int            `json:"hatSize"`
	Scores  map[string]int `json:"scores"`
	Turn    TurnWire       `json:"turn"`
}

// StageChangedWire is the stageChanged body. One event name covers three transitions -- roster
// lock, Play start, and Game finish -- so all but Stage are optional. The pointers say which
// transition this is; a nil field is a key the client never sees.
type StageChangedWire struct {
	Stage string `json:"stage"`
	// Roster lock into Submission:
	EntriesPerPlayer *int `json:"entriesPerPlayer,omitempty"`
	// Play start:
	HatSize *int      `json:"hatSize,omitempty"`
	Round   *int      `json:"round,omitempty"`
	Turn    *TurnWire `json:"turn,omitempty"`
	// Play start and Finished both carry Scores:
	Scores map[string]int `json:"scores,omitempty"`
	// Finished:
	Scoreboard *ScoreboardWire `json:"scoreboard,omitempty"`
	Stats      *GameStatsWire  `json:"stats,omitempty"`
}

// FinishedStagePayload is the Finished stageChanged, the one shape built from three call sites
// (recap confirm, a live Got it that empties the final Hat, and the dev jump). Stats is present
// only when the Game accrued any (issues 79, 80).
func FinishedStagePayload(scores map[string]int, scoreboard *ScoreboardWire, stats *GameStatsWire) StageChangedWire {
	return StageChangedWire{
		Stage:      domain.StageFinished.String(),
		Scores:     scores,
		Scoreboard: scoreboard,
		Stats:      stats,
	}
}

// RecapConfirmedWire is the turnRecapConfirmed body: what the confirmed Turn settled into. Which
// optional fields are set is decided by the boundary the confirm landed on, in RecapConfirmPayload.
type RecapConfirmedWire struct {
	Scores  map[string]int `json:"scores"`
	HatSize int            `json:"hatSize"`
	Turn    TurnWire       `json:"turn"`
	// Set whenever the confirm produced a scoreboard (Round end or Game end):
	Scoreboard *ScoreboardWire `json:"scoreboard,omitempty"`
	// Round end and Round carry-over both bump the Round and its subtotals:
	Round       *int             `json:"round,omitempty"`
	RoundScores []map[string]int `json:"roundScores,omitempty"`
	// Round end alone holds a scoreboard intermission; a carry-over resumes immediately (ADR 0016):
	IntermissionDeadline *int64 `json:"intermissionDeadline,omitempty"`
	// Game end:
	Stage string         `json:"stage,omitempty"`
	Stats *GameStatsWire `json:"stats,omitempty"`
}

// PlayerJoinedWire is the playerJoined body. HostID rides along because the first joiner becomes
// the Host, so a joining client learns both facts from one event.
type PlayerJoinedWire struct {
	Player RosterPlayer `json:"player"`
	HostID string       `json:"hostId"`
}

// PlayerRefWire names a Player and nothing else: playerRemoved and playerDisconnected.
type PlayerRefWire struct {
	PlayerID string `json:"playerId"`
}

// PlayerRenamedWire is the playerRenamed body.
type PlayerRenamedWire struct {
	PlayerID string `json:"playerId"`
	Nickname string `json:"nickname"`
}

// PlayerTeamChangedWire is the playerTeamChanged body. An empty TeamID means the Bench.
type PlayerTeamChangedWire struct {
	PlayerID string `json:"playerId"`
	TeamID   string `json:"teamId"`
}

// HostChangedWire is the hostChanged body, sent when a Host grace window lapses.
type HostChangedWire struct {
	HostID string `json:"hostId"`
}

// TeamAddedWire is the teamAdded body.
type TeamAddedWire struct {
	Team TeamWire `json:"team"`
}

// TeamRemovedWire is the teamRemoved body.
type TeamRemovedWire struct {
	TeamID string `json:"teamId"`
}

// TeamRenamedWire is the teamRenamed body.
type TeamRenamedWire struct {
	TeamID string `json:"teamId"`
	Name   string `json:"name"`
}
