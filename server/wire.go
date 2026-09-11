package main

// entryWire is the JSON view of an author-private Entry sent only to its author.
type entryWire struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

// submissionPlayerWire reports one Player's submission progress without leaking Entry text.
type submissionPlayerWire struct {
	PlayerID string `json:"playerId"`
	Count    int    `json:"count"`
	Done     bool   `json:"done"`
}

// submissionProgressWire is the roster-wide submission progress view (no Entry text).
type submissionProgressWire struct {
	DoneCount    int                    `json:"doneCount"`
	TotalPlayers int                    `json:"totalPlayers"`
	Players      []submissionPlayerWire `json:"players"`
}

// turnWire is the JSON view of the current Turn. Entry is the in-hand Entry and is populated
// only for the Describer (scoping seam in scoping.go / the event build closures) — never
// broadcast to guessers or watchers (ADR 0002).
type turnWire struct {
	// Phase is "awaitingStart", "inProgress", or "recap" (ADR 0010, issue 38).
	Phase         string `json:"phase"`
	TeamID        string `json:"teamId"`
	DescriberID   string `json:"describerId"`
	Deadline      int64  `json:"deadline,omitempty"`      // server-owned, unix millis; set when inProgress
	RecapDeadline int64  `json:"recapDeadline,omitempty"` // unix millis during recap
	// CarryRemainingMs is the leftover Turn time (millis) a Round carry-over hands the same unit
	// (issue 75, ADR 0016). Set only in awaitingStart when a carry-over is pending, so the special
	// splash can show how long the resumed Turn will run before the Describer taps Start.
	CarryRemainingMs int64      `json:"carryRemainingMs,omitempty"`
	Entry            *entryWire `json:"entry,omitempty"` // Describer-only
}

// turnLogEntryWire is one row in the Turn recap log on the wire. Text is Describer-only.
type turnLogEntryWire struct {
	EntryID   string `json:"entryId"`
	Text      string `json:"text,omitempty"`
	Outcome   string `json:"outcome"`
	GuesserID string `json:"guesserId,omitempty"`
}

// scoreboardWire is the final tally sent when a Game finishes: each Team's cumulative Score, the
// per-Round subtotals (indexed by Round-1), and the winning Team IDs (more than one on a tie).
type scoreboardWire struct {
	Cumulative map[string]int   `json:"cumulative"`
	PerRound   []map[string]int `json:"perRound"`
	Winners    []string         `json:"winners"`
}

// statSubjectWire is what a Finished-screen callout is about (issues 79, 80): a Player (resolved to
// a nickname client-side) or a literal Entry text. Entry text appears only at the Finished Stage
// (ADR 0002).
type statSubjectWire struct {
	Kind     string `json:"kind"`               // "player" | "entry"
	PlayerID string `json:"playerId,omitempty"` // kind == "player"
	Text     string `json:"text,omitempty"`     // kind == "entry"
}

// statCalloutWire is one award / fun-stat callout. Code selects the icon and i18n label; Subjects
// holds one winner or several co-winners on a tie.
type statCalloutWire struct {
	Code        string            `json:"code"`
	Subjects    []statSubjectWire `json:"subjects"`
	Value       *float64          `json:"value,omitempty"`
	ValueFormat string            `json:"valueFormat,omitempty"` // "durationMs" | "count"
}

// gameStatsWire is the typed fun-stats / awards payload attached to the Finished Stage (issues 79,
// 80), sibling of scoreboardWire and carried only where the scoreboard is.
type gameStatsWire struct {
	Callouts []statCalloutWire `json:"callouts"`
}

// rosterPlayer is the JSON view of a Player sent to clients. The secret RejoinToken is never
// part of the roster — it is relayed once, privately, in the welcome ack (see ws_handlers.go).
type rosterPlayer struct {
	ID        string `json:"id"`
	Nickname  string `json:"nickname"`
	TeamID    string `json:"teamId"`
	IsHost    bool   `json:"isHost"`
	Connected bool   `json:"connected"`
}

// teamWire is the JSON view of a Team sent to clients.
type teamWire struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// snapshotPayload is the scoped view sent on connect (and on a resnapshot request). It carries
// the lobby roster today and will grow with teams, turn, and—only for the Describer—the secret
// Entry as the domain is built; Registry.ScopedSnapshot is the per-recipient scoping seam.
type snapshotPayload struct {
	ID                      string                  `json:"id"`
	JoinCode                string                  `json:"joinCode"`
	Stage                   string                  `json:"stage"`
	HostID                  string                  `json:"hostId"`
	PlayFormat              string                  `json:"playFormat,omitempty"`
	Round2Mode              string                  `json:"round2Mode,omitempty"`
	PenaltyMode             string                  `json:"penaltyMode,omitempty"`
	Teams                   []teamWire              `json:"teams"`
	Players                 []rosterPlayer          `json:"players"`
	TurnDurationSec         int                     `json:"turnDurationSec,omitempty"`
	RecapDurationSec        int                     `json:"recapDurationSec,omitempty"`
	IntermissionDurationSec int                     `json:"intermissionDurationSec,omitempty"`
	EntriesPerPlayer        int                     `json:"entriesPerPlayer,omitempty"`
	MyEntries               []entryWire             `json:"myEntries,omitempty"`
	SubmissionProgress      *submissionProgressWire `json:"submissionProgress,omitempty"`
	HatSize                 int                     `json:"hatSize,omitempty"`
	Round                   int                     `json:"round,omitempty"`
	Scores                  map[string]int          `json:"scores,omitempty"`
	Turn                    *turnWire               `json:"turn,omitempty"`
	TurnScore               int                     `json:"turnScore,omitempty"`
	// TurnGuessed is the text of the Entries guessed this Turn (issue 73). Public — a guessed Entry
	// is no longer secret (ADR 0002); never the Hat, in-hand, or Penalty-hold Entries. Resets each Turn.
	TurnGuessed   []string              `json:"turnGuessed,omitempty"`
	RecapDeadline int64                 `json:"recapDeadline,omitempty"`
	TurnRecap     *turnRecapSummaryWire `json:"turnRecap,omitempty"`
	// RoundScores and IntermissionDeadline are set during a between-Rounds intermission so a
	// reconnecting client renders the scoreboard and its auto-advance countdown (issue 06).
	RoundScores          []map[string]int `json:"roundScores,omitempty"`
	IntermissionDeadline int64            `json:"intermissionDeadline,omitempty"`
	// Scoreboard is the final tally, set only once the Game is Finished (issue 06).
	Scoreboard *scoreboardWire `json:"scoreboard,omitempty"`
	// Stats is the fun-stats / awards payload, set only once the Game is Finished (issues 79, 80).
	Stats *gameStatsWire `json:"stats,omitempty"`
	// Strokes is the Drawing-canvas buffer for the in-hand Entry, set only during a Round 2 Drawing
	// Turn so a reconnecting client rebuilds the live canvas (issue 11, ADR 0005). The canvas is
	// public; the Describer-private Entry text is never part of it.
	Strokes []strokeWire `json:"strokes,omitempty"`
}

// turnRecapSummaryWire is the aggregate Turn recap view (no Entry text) for reconnect snapshots.
type turnRecapSummaryWire struct {
	Reason         string             `json:"reason,omitempty"`
	TurnScore      int                `json:"turnScore"`
	WordsReturning int                `json:"wordsReturning"`
	Log            []turnLogEntryWire `json:"log,omitempty"` // Describer-only; scoped in snapshot
}

// rosterView builds the wire view of a Player against a Game's current Host.
func (g *Game) rosterView(player *Player) rosterPlayer {
	return rosterPlayer{
		ID:        player.ID,
		Nickname:  player.Nickname,
		TeamID:    player.TeamID,
		IsHost:    g.HostID == player.ID,
		Connected: player.Connected,
	}
}

func (g *Game) teamWire(t Team) teamWire {
	return teamWire(t)
}

func (g *Game) teamsWire() []teamWire {
	out := make([]teamWire, 0, len(g.Teams))
	for _, team := range g.Teams {
		out = append(out, g.teamWire(team))
	}
	return out
}

// strokePointWire is one drawing sample on the wire, in canvas-normalized [0,1] coordinates.
type strokePointWire struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// strokeWire is the JSON projection of a canvasStroke (strokes.go) for the reconnect snapshot
// and the stroke relay. Tool is omitted when empty (issue 11 snapshots omit it).
type strokeWire struct {
	ID     string            `json:"id"`
	Tool   string            `json:"tool,omitempty"`
	Color  string            `json:"color"`
	Width  float64           `json:"width"`
	Points []strokePointWire `json:"points"`
}

// strokePointsToWire and strokePointsFromWire map the drawing sample between the domain buffer
// and the wire. The two structs carry the same fields, so the element conversion is free (Go
// ignores struct tags when converting) and adding a field to one without the other stops
// compiling here. Keeping them distinct is what stops the Game storing a JSON DTO again
// (issue 89).
func strokePointsToWire(points []strokePoint) []strokePointWire {
	if points == nil {
		return nil
	}
	out := make([]strokePointWire, len(points))
	for i, point := range points {
		out[i] = strokePointWire(point)
	}
	return out
}

func strokePointsFromWire(points []strokePointWire) []strokePoint {
	if points == nil {
		return nil
	}
	out := make([]strokePoint, len(points))
	for i, point := range points {
		out[i] = strokePoint(point)
	}
	return out
}

// strokesToWire projects the canvas buffer for the snapshot.
func strokesToWire(strokes []canvasStroke) []strokeWire {
	if strokes == nil {
		return nil
	}
	out := make([]strokeWire, len(strokes))
	for i, stroke := range strokes {
		out[i] = strokeWire{
			ID:     stroke.ID,
			Tool:   stroke.Tool,
			Color:  stroke.Color,
			Width:  stroke.Width,
			Points: strokePointsToWire(stroke.Points),
		}
	}
	return out
}

// turnRevisionsFromWire maps inbound recap edits to their domain form, so the recap rules never
// take a JSON command struct as a parameter (issue 89).
func turnRevisionsFromWire(revisions []turnLogRevisionCmd) []turnRevision {
	if revisions == nil {
		return nil
	}
	out := make([]turnRevision, len(revisions))
	for i, rev := range revisions {
		out[i] = turnRevision(rev)
	}
	return out
}
