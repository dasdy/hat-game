package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// This file is the WebSocket transport skeleton for the event-log/delta sync model
// (ADR 0002): the server is the source of truth and pushes a per-recipient-scoped snapshot
// on connect, then a live stream of events carrying a per-Game monotonic sequence number.
// The domain commands (create/join/roster, gameplay) are intentionally NOT here — they
// arrive with issue 01 onward. What exists today is the rail itself plus exactly one real
// event, the reaper's "game ended" push, to prove it end to end.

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
)

// Server→client message types. The first three are per-recipient and carry the current
// sequence value without advancing it (resync markers); the rest are broadcast deltas that
// advance the per-Game sequence.
const (
	eventSnapshot           = "snapshot"
	eventWelcome            = "welcome"
	eventError              = "error"
	eventPlayerJoined       = "playerJoined"
	eventPlayerDisconnected = "playerDisconnected"
	eventHostChanged        = "hostChanged"
	eventGameEnded          = "gameEnded"
	eventTeamAdded          = "teamAdded"
	eventTeamRemoved        = "teamRemoved"
	eventTeamRenamed        = "teamRenamed"
	eventPlayerTeamChanged  = "playerTeamChanged"
	eventStageChanged       = "stageChanged"
	eventEntrySubmitted     = "entrySubmitted"
	eventTurnStarted        = "turnStarted"
	eventEntryGuessed       = "entryGuessed"
	eventTurnEnded          = "turnEnded"
	eventRoundEnded         = "roundEnded"
	eventRoundStarted       = "roundStarted"
)

// envelope is the wire format for every server→client message. Seq is the per-Game
// monotonic sequence number clients use for gap detection (ADR 0002); on a detected gap a
// client re-requests a snapshot via the "requestSnapshot" command.
type envelope struct {
	Seq     uint64 `json:"seq"`
	Type    string `json:"type"`
	Payload any    `json:"payload,omitempty"`
}

// snapshotPayload is the scoped view sent on connect (and on a resnapshot request). It carries
// the lobby roster today and will grow with teams, turn, and—only for the Describer—the secret
// Entry as the domain is built; Registry.ScopedSnapshot is the per-recipient scoping seam.
type snapshotPayload struct {
	ID                 string                  `json:"id"`
	JoinCode           string                  `json:"joinCode"`
	Stage              string                  `json:"stage"`
	HostID             string                  `json:"hostId"`
	Teams              []teamWire              `json:"teams"`
	Players            []rosterPlayer          `json:"players"`
	EntriesPerPlayer   int                     `json:"entriesPerPlayer,omitempty"`
	MyEntries          []entryWire             `json:"myEntries,omitempty"`
	SubmissionProgress *submissionProgressWire `json:"submissionProgress,omitempty"`
	HatSize            int                     `json:"hatSize,omitempty"`
	Round              int                     `json:"round,omitempty"`
	Scores             map[string]int          `json:"scores,omitempty"`
	Turn               *turnWire               `json:"turn,omitempty"`
	// RoundScores and IntermissionDeadline are set during a between-Rounds intermission so a
	// reconnecting client renders the scoreboard and its auto-advance countdown (issue 06).
	RoundScores          []map[string]int `json:"roundScores,omitempty"`
	IntermissionDeadline int64            `json:"intermissionDeadline,omitempty"`
	// Scoreboard is the final tally, set only once the Game is Finished (issue 06).
	Scoreboard *scoreboardWire `json:"scoreboard,omitempty"`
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

type submitEntryCmd struct {
	Text string `json:"text"`
}

// upgrader promotes an HTTP request to a WebSocket. CheckOrigin is permissive because the
// frontend is served from the same origin as this binary (ADR 0001, single process, no
// CORS); origin hardening is deferred until the game is exposed beyond a trusted network.
var upgrader = websocket.Upgrader{
	CheckOrigin: func(*http.Request) bool { return true },
}

// wsConn is a single client connection: the underlying socket plus a buffered outbound
// queue drained by one writer goroutine (gorilla allows only one concurrent writer).
// seatedPlayerIDs and activePlayerID support shared-device multi-seat (issue 10); until
// addPlayer lands, join seats exactly one Player via seatPlayer.
type wsConn struct {
	ws              *websocket.Conn
	send            chan envelope
	playerID        string
	seatedPlayerIDs []string
	activePlayerID  string
	closeOnce       sync.Once
}

// close shuts the outbound queue exactly once; the writer goroutine then closes the socket.
func (c *wsConn) close() {
	c.closeOnce.Do(func() { close(c.send) })
}

// Hub tracks live connections grouped by Game and owns each Game's monotonic sequence
// counter. It is the fan-out point for server→client events and is safe for concurrent use.
type Hub struct {
	mu    sync.Mutex
	conns map[string]map[*wsConn]struct{}
	seq   map[string]uint64
	// seatOwner maps a Player ID to the connection currently holding its seat. It guards the
	// reconnect race: when a client drops and auto-reconnects, a fresher connection reclaims
	// the seat here, so the stale connection's cleanup knows it was superseded and must not
	// mark the (now reconnected) seat disconnected. Player IDs are globally unique.
	seatOwner map[string]*wsConn
}

// NewHub returns an empty Hub.
func NewHub() *Hub {
	return &Hub{
		conns:     make(map[string]map[*wsConn]struct{}),
		seq:       make(map[string]uint64),
		seatOwner: make(map[string]*wsConn),
	}
}

// GameEnded tells every client watching g that the Game is gone, then closes their
// connections. It is wired to Reaper.OnReap so reaping a Game pushes the terminal event.
func (h *Hub) GameEnded(game Game) {
	h.broadcast(game.ID, eventGameEnded, nil)
	h.mu.Lock()
	set := h.conns[game.ID]
	conns := make([]*wsConn, 0, len(set))
	for conn := range set {
		conns = append(conns, conn)
	}
	h.mu.Unlock()
	for _, conn := range conns {
		conn.close()
	}
}

// HostChanged broadcasts a finalized Host hand-off (the grace window lapsed) to everyone
// watching the Game. It is wired to Reaper.OnHostChanged.
func (h *Hub) HostChanged(change hostChange) {
	h.broadcast(change.GameID, eventHostChanged, map[string]string{"hostId": change.HostID})
}

// TurnEnded broadcasts a Turn the server clock ended on its own (the deadline lapsed) to
// everyone watching the Game. The payload is Entry-free (the next Turn awaits Start), so it
// fans out unscoped. It is wired to the turn clock (main.go).
func (h *Hub) TurnEnded(transition turnTransition) {
	h.broadcast(transition.GameID, eventTurnEnded, transition.Payload)
}

// RoundStarted broadcasts the next Round the server clock auto-advanced (the intermission lapsed)
// to everyone watching the Game. The payload is Entry-free (the opening Turn awaits Start), so it
// fans out unscoped. It is wired to the turn clock (main.go).
func (h *Hub) RoundStarted(transition roundTransition) {
	h.broadcast(transition.GameID, eventRoundStarted, transition.Payload)
}

// handleWS upgrades a request and attaches it to an existing Game named by the ?game=<id>
// query parameter. The client receives a scoped snapshot immediately, then the live stream.
func (h *Hub) handleWS(registry *Registry) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		gameID := request.URL.Query().Get("game")
		if registry.Get(gameID) == nil {
			http.Error(writer, "unknown game", http.StatusNotFound)
			return
		}

		socket, err := upgrader.Upgrade(writer, request, nil)
		if err != nil {
			return // Upgrade already wrote the error response.
		}

		conn := &wsConn{ws: socket, send: make(chan envelope, sendBuffer)}
		h.register(gameID, conn)

		// Register before snapshotting so a join landing right now is queued as a delta rather
		// than lost. sendSnapshot then reads the roster and the sequence cursor under a single
		// hub-lock hold, so the snapshot's roster and seq can never disagree — a client joining
		// mid-stream gets a consistent baseline and folds subsequent events without a false gap.
		if !h.sendSnapshot(registry, gameID, conn) {
			h.unregister(gameID, conn)
			_ = socket.Close()
			return
		}

		go h.writePump(conn)
		go h.readPump(registry, gameID, conn)
	}
}

func (h *Hub) register(gameID string, conn *wsConn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set := h.conns[gameID]
	if set == nil {
		set = make(map[*wsConn]struct{})
		h.conns[gameID] = set
	}
	set[conn] = struct{}{}
}

func (h *Hub) unregister(gameID string, conn *wsConn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if set := h.conns[gameID]; set != nil {
		delete(set, conn)
		if len(set) == 0 {
			delete(h.conns, gameID)
			delete(h.seq, gameID) // a Game with no listeners needs no sequence continuity
		}
	}
	conn.close()
}

// broadcast stamps the next per-Game sequence number onto an event and queues it for every
// connection watching that Game with identical payloads. Prefer scopedBroadcast when secret
// state requires per-recipient views (ADR 0002).
func (h *Hub) broadcast(gameID, eventType string, payload any) {
	h.scopedBroadcast(gameID, eventType, nil, func(RecipientView) any { return payload })
}

// scopedBroadcast builds a per-connection payload from each recipient's Active Player and
// perspective before fan-out (ADR 0002). Pass a scope (captured under the registry lock via
// Registry.ScopeOf) when scoping depends on turn/submission state; nil is safe for roster-only
// events. The scope is an immutable copy so this fan-out never reads the live Game.
func (h *Hub) scopedBroadcast(gameID, eventType string, scope *gameScope, build func(RecipientView) any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set := h.conns[gameID]
	if len(set) == 0 {
		return
	}
	h.seq[gameID]++
	seq := h.seq[gameID]
	for conn := range set {
		view := recipientView(conn, scope)
		payload := build(view)
		if scope != nil {
			payload = scopeEventPayload(payload, scope, view)
		}
		conn.enqueue(envelope{Seq: seq, Type: eventType, Payload: payload})
	}
}

// seatLocked records a Player on a connection and makes this connection the seat's current owner,
// superseding any prior connection so a stale drop can't disconnect a seat this client has just
// reclaimed. The caller must hold the hub lock so the reclaim that produced playerID and this
// ownership claim are atomic against a concurrent releaseSeat, and so the seat fields a fan-out
// reads (via recipientView) are never written without that lock.
func (h *Hub) seatLocked(conn *wsConn, playerID string) {
	conn.seatPlayer(playerID)
	h.seatOwner[playerID] = conn
}

// enqueue queues a single message to one connection, dropping the peer if its buffer is full.
func (c *wsConn) enqueue(msg envelope) {
	select {
	case c.send <- msg:
	default:
		c.close()
	}
}

// sendSnapshot delivers a full scoped snapshot to one connection stamped with the Game's
// current sequence high-water mark. Unlike broadcast it does not advance the counter: a
// snapshot is a resync baseline, not a new ordered event. It is used on connect and to answer
// a client's resnapshot request after a detected gap (ADR 0002). It reports false when the
// Game no longer exists (reaped between the existence check and here).
//
// The roster and the sequence cursor are read under one hub-lock hold so no broadcast can
// interleave between them: the stamped seq always reflects the captured roster. (A roster that
// races slightly ahead of the seq is reconciled by the client's per-id fold; a roster behind
// the seq would silently drop a player, so the two must be captured together.)
func (h *Hub) sendSnapshot(registry *Registry, gameID string, conn *wsConn) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	scoped, ok := registry.ScopedSnapshot(gameID, conn.recipientPlayerID())
	if !ok {
		return false
	}
	conn.enqueue(envelope{Seq: h.seq[gameID], Type: eventSnapshot, Payload: scoped})
	return true
}

// sendDirect delivers a per-recipient message (e.g. the private welcome ack or an error) to a
// single connection. Like a snapshot it carries the current sequence value without advancing
// it, so it never shifts the ordered event stream the client folds.
func (h *Hub) sendDirect(gameID string, conn *wsConn, eventType string, payload any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	conn.enqueue(envelope{Seq: h.seq[gameID], Type: eventType, Payload: payload})
}

// readPump reads inbound commands until the peer goes away, dispatching each one. On exit it
// releases the connection's seat — holding it disconnected rather than removing it — and then
// unregisters the connection (ADR 0002: a dropped seat survives and is reclaimed by its token).
func (h *Hub) readPump(registry *Registry, gameID string, conn *wsConn) {
	defer func() {
		if conn.playerID != "" {
			h.releaseSeat(registry, gameID, conn)
		}
		h.unregister(gameID, conn)
	}()
	if err := conn.ws.SetReadDeadline(time.Now().Add(pongWait)); err != nil {
		return
	}
	conn.ws.SetPongHandler(func(string) error {
		return conn.ws.SetReadDeadline(time.Now().Add(pongWait))
	})
	for {
		_, data, err := conn.ws.ReadMessage()
		if err != nil {
			return
		}
		h.handleCommand(registry, gameID, conn, data)
	}
}

// releaseSeat holds this connection's seat disconnected when the connection drops, unless a
// fresher connection has already reclaimed it (the auto-reconnect race). The supersession check
// AND the Disconnect run under one hub-lock hold, so they cannot interleave with a concurrent
// reclaim (handleJoin claims ownership and reconnects the seat under the same lock): the seat is
// only marked disconnected when this connection is still its owner. Lock order is hub→registry,
// matching sendSnapshot; the broadcast runs after the lock to avoid re-entering it.
func (h *Hub) releaseSeat(registry *Registry, gameID string, conn *wsConn) {
	h.mu.Lock()
	if h.seatOwner[conn.playerID] != conn {
		h.mu.Unlock()
		return // a newer connection owns this seat now; leave it connected
	}
	delete(h.seatOwner, conn.playerID)
	dropped := registry.Disconnect(gameID, conn.playerID)
	h.mu.Unlock()
	if dropped {
		h.broadcast(gameID, eventPlayerDisconnected, map[string]string{"playerId": conn.playerID})
	}
}

// handleCommand validates and dispatches one inbound command. Unparseable frames and unknown
// types are answered with a stable error code rather than dropping the connection.
//
//nolint:cyclop // wire-command router dispatches one handler per command type
func (h *Hub) handleCommand(registry *Registry, gameID string, conn *wsConn, data []byte) {
	var cmd command
	if err := json.Unmarshal(data, &cmd); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	switch cmd.Type {
	case "join":
		h.handleJoin(registry, gameID, conn, cmd.Payload)
	case "requestSnapshot":
		h.sendSnapshot(registry, gameID, conn)
	case "pickTeam":
		h.handlePickTeam(registry, gameID, conn, cmd.Payload)
	case "assignTeam":
		h.handleAssignTeam(registry, gameID, conn, cmd.Payload)
	case "renameTeam":
		h.handleRenameTeam(registry, gameID, conn, cmd.Payload)
	case "addTeam":
		h.handleAddTeam(registry, gameID, conn, cmd.Payload)
	case "removeTeam":
		h.handleRemoveTeam(registry, gameID, conn, cmd.Payload)
	case "lockRoster":
		h.handleLockRoster(registry, gameID, conn)
	case "submitEntry":
		h.handleSubmitEntry(registry, gameID, conn, cmd.Payload)
	case "startPlay":
		h.handleStartPlay(registry, gameID, conn)
	case "startTurn":
		h.handleStartTurn(registry, gameID, conn)
	case "gotIt":
		h.handleGotIt(registry, gameID, conn)
	default:
		h.sendError(gameID, conn, "UNKNOWN_COMMAND")
	}
}

// sendError delivers a per-recipient error carrying a stable wire code (ADR 0004).
func (h *Hub) sendError(gameID string, conn *wsConn, code string) {
	h.sendDirect(gameID, conn, eventError, map[string]string{"code": code})
}

// handleJoin seats the connection's Player, privately relays its identity + rejoin token, and
// broadcasts the roster addition. A connection may join only once; a domain rejection comes
// back as a stable error code.
func (h *Hub) handleJoin(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if conn.playerID != "" {
		h.sendError(gameID, conn, "ALREADY_JOINED")
		return
	}
	var body joinCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	// The reclaim (which may flip a held seat back to connected) and the seatOwner ownership
	// claim run under one hub-lock hold so a stale connection's releaseSeat can never observe the
	// old owner *after* this connection has reconnected the seat — which would otherwise mark the
	// live seat disconnected. Lock order is hub→registry, matching sendSnapshot.
	h.mu.Lock()
	result, err := registry.Join(gameID, body.Nickname, body.RejoinToken)
	if err == nil {
		h.seatLocked(conn, result.Player.ID)
	}
	h.mu.Unlock()
	if err != nil {
		var cmdErr commandError
		if errors.As(err, &cmdErr) {
			h.sendError(gameID, conn, cmdErr.Code)
			return
		}
		h.sendError(gameID, conn, "JOIN_FAILED")
		return
	}
	// The welcome carries the secret rejoin token, so it goes only to this connection — never
	// through broadcast (ADR 0002: scoping is the protocol's job, not an edge filter).
	h.sendDirect(gameID, conn, eventWelcome, map[string]string{"playerId": result.Player.ID, "rejoinToken": result.Token})
	h.broadcast(gameID, eventPlayerJoined, map[string]any{"player": result.Player, "hostId": result.HostID})
}

func (h *Hub) requireJoined(gameID string, conn *wsConn) bool {
	if conn.playerID == "" {
		h.sendError(gameID, conn, "NOT_JOINED")
		return false
	}
	return true
}

func (h *Hub) requireHost(registry *Registry, gameID string, conn *wsConn) (*Game, bool) {
	if !h.requireJoined(gameID, conn) {
		return nil, false
	}
	game := registry.Get(gameID)
	if game == nil {
		h.sendError(gameID, conn, "GAME_NOT_FOUND")
		return nil, false
	}
	if !mayExecuteHostCommand(conn, game.HostID) {
		h.sendError(gameID, conn, "NOT_HOST")
		return nil, false
	}
	return game, true
}

func (h *Hub) handleDomainError(gameID string, conn *wsConn, err error) bool {
	if err == nil {
		return true
	}
	var cmdErr commandError
	if errors.As(err, &cmdErr) {
		h.sendError(gameID, conn, cmdErr.Code)
		return false
	}
	h.sendError(gameID, conn, "COMMAND_FAILED")
	return false
}

func (h *Hub) handlePickTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	if !mayExecuteAsPlayer(conn, playerID) {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	var body teamIDCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.PickTeam(gameID, playerID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": playerID, "teamId": body.TeamID})
}

func (h *Hub) handleAssignTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	game, ok := h.requireHost(registry, gameID, conn)
	if !ok {
		return
	}
	var body assignTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if game.playerByID(body.PlayerID) == nil {
		h.sendError(gameID, conn, "PLAYER_NOT_FOUND")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.AssignTeam(gameID, body.PlayerID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": body.PlayerID, "teamId": body.TeamID})
}

func (h *Hub) handleRenameTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body renameTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	name, err := registry.RenameTeam(gameID, body.TeamID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventTeamRenamed, map[string]string{"teamId": body.TeamID, "name": name})
}

func (h *Hub) handleAddTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body addTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	team, err := registry.AddTeam(gameID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventTeamAdded, map[string]any{"team": team})
}

func (h *Hub) handleRemoveTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body removeTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.RemoveTeam(gameID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventTeamRemoved, map[string]string{"teamId": body.TeamID})
}

func (h *Hub) handleLockRoster(registry *Registry, gameID string, conn *wsConn) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	stage, entriesPerPlayer, err := registry.LockRoster(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventStageChanged, map[string]any{"stage": stage, "entriesPerPlayer": entriesPerPlayer})
}

func (h *Hub) handleSubmitEntry(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	if !mayExecuteAsPlayer(conn, playerID) {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	var body submitEntryCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	result, err := registry.SubmitEntry(gameID, playerID, body.Text)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := registry.ScopeOf(gameID)
	if !ok {
		return // Game reaped between the submit and the broadcast; nothing to fan out.
	}
	h.scopedBroadcast(gameID, eventEntrySubmitted, &scope, func(view RecipientView) any {
		payload := map[string]any{
			"playerId": playerID,
			"count":    result.Count,
			"done":     result.Done,
		}
		if view.RecipientPlayerID == playerID {
			payload["entry"] = entryWire{ID: result.EntryID, Text: strings.TrimSpace(body.Text)}
		}
		return payload
	})
}

func (h *Hub) handleStartPlay(registry *Registry, gameID string, conn *wsConn) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	result, err := registry.StartPlay(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	// The opening Turn is awaiting Start, so it carries no Entry and is safe to broadcast to all.
	h.broadcast(gameID, eventStageChanged, map[string]any{
		"stage":   result.Stage,
		"hatSize": result.HatSize,
		"round":   result.Round,
		"scores":  result.Scores,
		"turn":    result.Turn,
	})
}

// handleStartTurn begins the active Describer's Turn. The drawn Entry rides the turnStarted
// event to the Describer alone (ADR 0002); every other recipient gets the Turn without it.
func (h *Hub) handleStartTurn(registry *Registry, gameID string, conn *wsConn) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := registry.StartTurn(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.scopedBroadcast(gameID, eventTurnStarted, nil, func(view RecipientView) any {
		return turnEventPayload(result.Turn, result.HatSize, nil, &result.Entry, playerID, view)
	})
}

// handleGotIt scores the in-hand Entry and draws the next. While the Turn continues it fans out
// entryGuessed (the next Entry reaching the Describer only). When the Hat empties the Round is
// complete: a non-final Round fans out roundEnded (the scoreboard intermission); the final Round
// finishes the Game and fans out the stage change with the final scoreboard.
func (h *Hub) handleGotIt(registry *Registry, gameID string, conn *wsConn) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := registry.GotIt(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	switch result.Boundary {
	case boundaryFinished:
		h.broadcast(gameID, eventStageChanged, map[string]any{
			"stage":      StageFinished.String(),
			"scores":     result.Scores,
			"scoreboard": result.Scoreboard,
		})
	case boundaryRoundEnded:
		h.broadcast(gameID, eventRoundEnded, map[string]any{
			"round":                result.Round,
			"scores":               result.Scores,
			"roundScores":          result.RoundScores,
			"intermissionDeadline": result.IntermissionDeadline,
		})
	default:
		h.scopedBroadcast(gameID, eventEntryGuessed, nil, func(view RecipientView) any {
			return turnEventPayload(result.Turn, result.HatSize, result.Scores, result.NextEntry, playerID, view)
		})
	}
}

// turnEventPayload builds a per-recipient Turn event body. The Entry is nested inside the Turn
// (mirroring the snapshot) only when this recipient is the Describer (describerID), upholding the
// Entry-secrecy invariant (ADR 0002); everyone else gets the Turn without it. The turn argument
// is taken by value, so attaching the Entry mutates only this recipient's copy. A nil scores map
// is omitted (turnStarted carries no score change).
func turnEventPayload(
	turn turnWire, hatSize int, scores map[string]int, entry *entryWire, describerID string, view RecipientView,
) any {
	if entry != nil && view.RecipientPlayerID != "" && view.RecipientPlayerID == describerID {
		turn.Entry = entry
	}
	payload := map[string]any{"turn": turn, "hatSize": hatSize}
	if scores != nil {
		payload["scores"] = scores
	}
	return payload
}

// writePump is the sole writer for a connection: it serializes queued envelopes and sends
// periodic pings. It returns (closing the socket) when the send channel is closed.
func (h *Hub) writePump(conn *wsConn) {
	ticker := time.NewTicker(pingInterval)
	defer func() {
		ticker.Stop()
		if err := conn.ws.Close(); err != nil {
			log.Printf("ws close: %v", err)
		}
	}()
	for {
		select {
		case msg, ok := <-conn.send:
			if err := conn.ws.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
				return
			}
			if !ok {
				_ = conn.ws.WriteMessage(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""))
				return
			}
			if err := conn.ws.WriteJSON(msg); err != nil {
				return
			}
		case <-ticker.C:
			if err := conn.ws.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
				return
			}
			if err := conn.ws.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
