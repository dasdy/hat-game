package hub

import (
	"encoding/json"
	"time"

	"github.com/dasdy/hat-game/server/registry"
)

const (
	// writeWait is the deadline for a single write to the peer.
	writeWait = 10 * time.Second
	// pongWait is how long we allow between client pongs before the connection is dead.
	pongWait = 60 * time.Second
	// pingInterval must be shorter than pongWait so a slow peer is detected, not flapped.
	pingInterval = 54 * time.Second
	// sendBuffer is the per-connection outbound queue depth; a peer that falls this far
	// behind is dropped rather than allowed to block the hub.
	sendBuffer = 16
	// maxMessageSize caps a single inbound WS frame (gorilla's default is unbounded). At
	// 1 MiB it sits comfortably above the largest legitimate payload — reviseTurnOutcome
	// carrying a full turn log — while bounding the per-read heap allocation so one client
	// cannot exhaust memory on the in-memory, no-DB server (ADR 0001).
	maxMessageSize = 1 << 20
)

// Server→client message types. The first three are per-recipient and carry the current
// sequence value without advancing it (resync markers); the rest are broadcast deltas that
// advance the per-Game sequence.
const (
	eventSnapshot           = "snapshot"
	eventWelcome            = "welcome"
	eventError              = "error"
	eventPlayerJoined       = "playerJoined"
	eventPlayerRemoved      = "playerRemoved"
	eventPlayerDisconnected = "playerDisconnected"
	eventHostChanged        = "hostChanged"
	eventGameEnded          = "gameEnded"
	eventTeamAdded          = "teamAdded"
	eventTeamRemoved        = "teamRemoved"
	eventTeamRenamed        = "teamRenamed"
	eventPlayerTeamChanged  = "playerTeamChanged"
	eventPlayerRenamed      = "playerRenamed"
	eventSettingsChanged    = "settingsChanged"
	eventStageChanged       = "stageChanged"
	eventEntrySubmitted     = "entrySubmitted"
	eventEntryEdited        = "entryEdited"
	eventEntryRemoved       = "entryRemoved"
	eventTurnStarted        = "turnStarted"
	eventEntryGuessed       = "entryGuessed"
	eventEntryPenalized     = "entryPenalized"
	eventTurnEnded          = "turnEnded"
	eventTurnRecap          = "turnRecap"
	eventTurnRecapRevised   = "turnRecapRevised"
	eventTurnRecapConfirmed = "turnRecapConfirmed"
	eventRoundEnded         = "roundEnded"
	eventRoundStarted       = "roundStarted"
	eventSeatsReclaimed     = "seatsReclaimed"
	// Drawing-canvas relay events (issue 11, ADR 0005). These are out-of-band: they carry the
	// current sequence value without advancing it, so they never appear in the sequenced domain
	// event log and never trip a client's gap detection.
	eventStrokeStarted = "strokeStarted"
	eventStrokePoints  = "strokePoints"
	eventStrokeEnded   = "strokeEnded"
	eventStrokeFilled  = "strokeFilled"
	eventStrokeUndone  = "strokeUndone"
	eventStrokeCleared = "strokeCleared"
)

// envelope is the wire format for every server→client message. Seq is the per-Game
// monotonic sequence number clients use for gap detection (ADR 0002); on a detected gap a
// client re-requests a snapshot via the "requestSnapshot" command.
type envelope struct {
	Seq     uint64 `json:"seq"`
	Type    string `json:"type"`
	Payload any    `json:"payload,omitempty"`
	// ServerTime is the server wall clock (unix millis) stamped at write time. Clients derive a
	// clock offset from it so server-owned deadlines (ADR 0002) render correctly even when the
	// client's local clock drifts from the server's. Stamped in writePump, not at enqueue.
	ServerTime int64 `json:"serverTime,omitempty"`
}

// Transport-only outbound payloads: the messages that carry no Game state, so unlike the
// sequenced domain events (registry/wire_events.go) they are never scoped and have no reason to
// live below the transport. They stay unexported because nothing outside this package builds one.

// errorPayload carries a stable wire code the client translates (ADR 0004).
type errorPayload struct {
	Code string `json:"code"`
}

// The terminal codes the transport emits on its own, rather than as a rejected command: a seat
// superseded by a fresher tab (ADR 0011) and a Host kick (issue 84). They are named consts
// because the ADR 0004 scanner discovers codes from `...Code = "..."` declarations and from
// sendError call sites — a code inlined into a struct literal is invisible to it and would
// silently shrink testdata/error_codes.json. Typing errorPayload is what made that matter here.
const (
	supersededCode = "SUPERSEDED"
	kickedCode     = "KICKED"
)

// welcomePayload is the private ack a joining client receives: who it is, and the token that
// reclaims this seat after a drop.
type welcomePayload struct {
	PlayerID    string `json:"playerId"`
	RejoinToken string `json:"rejoinToken"`
}

// seatsReclaimedPayload answers a shared device's batch reclaim (issue 10): which seats bound,
// which tokens failed and why, and which seat is now Active.
type seatsReclaimedPayload struct {
	Bound          []boundSeat  `json:"bound"`
	Failed         []failedSeat `json:"failed"`
	ActivePlayerID string       `json:"activePlayerId"`
}

// The drawing-canvas relay bodies (ADR 0005). Tool is omitted when empty, matching StrokeWire.
type strokeStartedPayload struct {
	ID        string                   `json:"id"`
	Tool      string                   `json:"tool,omitempty"`
	Color     string                   `json:"color"`
	Width     float64                  `json:"width"`
	Point     registry.StrokePointWire `json:"point"`
	CanvasGen uint64                   `json:"canvasGen,omitempty"`
}

type strokePointsPayload struct {
	ID        string                     `json:"id"`
	Points    []registry.StrokePointWire `json:"points"`
	CanvasGen uint64                     `json:"canvasGen,omitempty"`
}

// strokeRefPayload names an existing stroke: strokeEnded and strokeUndone.
type strokeRefPayload struct {
	ID        string `json:"id"`
	CanvasGen uint64 `json:"canvasGen,omitempty"`
}

type strokeFilledPayload struct {
	ID        string                   `json:"id"`
	Color     string                   `json:"color"`
	Point     registry.StrokePointWire `json:"point"`
	Tool      string                   `json:"tool"`
	CanvasGen uint64                   `json:"canvasGen,omitempty"`
}

// strokeClearedPayload is the empty body of strokeCleared; the event type carries the meaning.
type strokeClearedPayload struct {
	CanvasGen uint64 `json:"canvasGen,omitempty"`
}

// command is the wire format for every client→server message. Type selects the handler;
// Payload is the type-specific body, decoded per command. Each command is validated against
// the Game's current stage before it takes effect (ADR 0002).
type command struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

// joinCmd is the body of a "join" command. A RejoinToken that matches a held seat reclaims it
// (Registry.Join); otherwise it is ignored and the join creates a fresh seat.
type joinCmd struct {
	Nickname    string `json:"nickname"`
	RejoinToken string `json:"rejoinToken"`
	// ClientKey dedupes the first-join race (issue 19): a per-browser id, stable before any
	// RejoinToken exists, so two racing tabs land on one seat. Reclaim by RejoinToken takes
	// precedence; ClientKey is consulted only when no token matches.
	ClientKey string `json:"clientKey"`
}

type teamIDCmd struct {
	TeamID string `json:"teamId"`
}

type assignTeamCmd struct {
	PlayerID string `json:"playerId"`
	TeamID   string `json:"teamId"`
}

type renameTeamCmd struct {
	TeamID string `json:"teamId"`
	Name   string `json:"name"`
}

type addTeamCmd struct {
	Name string `json:"name"`
}

type removeTeamCmd struct {
	TeamID string `json:"teamId"`
}

type updateSettingsCmd struct {
	EntriesPerPlayer *int    `json:"entriesPerPlayer,omitempty"`
	TurnDurationsSec []int   `json:"turnDurationsSec,omitempty"`
	Round2Mode       *string `json:"round2Mode,omitempty"`
	PenaltyMode      *string `json:"penaltyMode,omitempty"`
}

// strokeStartCmd opens a drawing stroke (issue 11). It carries the first sample so a one-tap dot
// renders immediately; subsequent samples ride strokePointsCmd.
type strokeStartCmd struct {
	ID    string                   `json:"id"`
	Tool  string                   `json:"tool,omitempty"`
	Color string                   `json:"color"`
	Width float64                  `json:"width"`
	Point registry.StrokePointWire `json:"point"`
}

// strokePointsCmd appends samples to the open stroke named by ID (issue 11).
type strokePointsCmd struct {
	ID     string                     `json:"id"`
	Points []registry.StrokePointWire `json:"points"`
}

// strokeEndCmd closes the open stroke named by ID (issue 11). The points are already buffered, so
// only the id is needed.
type strokeEndCmd struct {
	ID string `json:"id"`
}

type strokeFillCmd struct {
	ID    string                   `json:"id"`
	Color string                   `json:"color"`
	Point registry.StrokePointWire `json:"point"`
}

type setPlayFormatCmd struct {
	PlayFormat string `json:"playFormat"`
}

// resetAssignmentsCmd and shuffleAssignmentsCmd carry no fields (issue 96): both act on the whole
// roster, and the Teams-only / Configuration-only gates are read off the Game, not the payload.
type resetAssignmentsCmd struct{}

type shuffleAssignmentsCmd struct{}

// gotItCmd carries the credited Guesser for a Free-for-all "Got it" (issue 17). It is empty in
// Teams, where the active Team scores with no individual attribution.
type gotItCmd struct {
	GuesserID string `json:"guesserId"`
}

type turnLogRevisionCmd struct {
	EntryID   string `json:"entryId"`
	Outcome   string `json:"outcome"`
	GuesserID string `json:"guesserId,omitempty"`
}

type reviseTurnOutcomeCmd struct {
	Revisions []turnLogRevisionCmd `json:"revisions"`
}

type submitEntryCmd struct {
	Text string `json:"text"`
}

type editEntryCmd struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

type removeEntryCmd struct {
	ID string `json:"id"`
}

type addPlayerCmd struct {
	Nickname string `json:"nickname"`
}

type removePlayerCmd struct {
	PlayerID string `json:"playerId"`
}

type renamePlayerCmd struct {
	PlayerID string `json:"playerId"`
	Name     string `json:"name"`
}

type activatePlayerCmd struct {
	PlayerID string `json:"playerId"`
}

type reclaimSeatsCmd struct {
	RejoinTokens   []string `json:"rejoinTokens"`
	ActivePlayerID string   `json:"activePlayerId,omitempty"`
}
