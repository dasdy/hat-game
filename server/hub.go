package main

import (
	"encoding/json"
	"net/http"
	"runtime/debug"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// wsConn is a single client connection: the underlying socket plus a buffered outbound
// queue drained by one writer goroutine (gorilla allows only one concurrent writer).
// seatedPlayerIDs and activePlayerID support shared-device multi-seat (issue 10); until
// addPlayer lands, join seats exactly one Player via seatPlayer.
type wsConn struct {
	ws   *websocket.Conn
	send chan envelope
	// seatMu guards playerID, seatedPlayerIDs, and activePlayerID. These are written under the
	// hub lock (claimSeatLocked/releaseSeat), but a connection may have a seat evicted by another
	// connection's reclaim, so its own readPump goroutine cannot read them lock-free. seatMu makes
	// every accessor safe regardless of the hub lock; lock order is always hub→seatMu.
	seatMu          sync.RWMutex
	playerID        string
	seatedPlayerIDs []string
	activePlayerID  string
	// sendMu guards send and closed so enqueue and close are mutually exclusive: a flood that
	// overflows the buffer closes the channel, and any later enqueue (a concurrent broadcast, or
	// the disconnect broadcast in readPump's own teardown) must see closed and no-op instead of
	// panicking on a send to a closed channel (issue 81 — throttling must not itself crash the hub).
	sendMu sync.Mutex
	closed bool
	// cmdTokens/cmdLastRefill/cmdStrikes/cmdLastWarn drive the per-connection command rate limit
	// (issue 81). They are touched only by this connection's single readPump goroutine, so they
	// need no lock; keep every access on that goroutine.
	cmdTokens     float64
	cmdLastRefill time.Time
	cmdStrikes    int
	cmdLastWarn   time.Time
}

// allowCommand applies the per-connection token bucket for non-stroke commands (issue 81) and
// reports whether this command may be dispatched. It mirrors ipLimiter.allow's refill math and is
// safe to call lock-free because only the readPump goroutine touches these fields.
func (c *wsConn) allowCommand(now time.Time) bool {
	if c.cmdLastRefill.IsZero() {
		c.cmdLastRefill = now
		c.cmdTokens = commandBurst
	}
	elapsed := now.Sub(c.cmdLastRefill).Seconds()
	c.cmdLastRefill = now
	c.cmdTokens += elapsed * commandRatePerSec
	if c.cmdTokens > commandBurst {
		c.cmdTokens = commandBurst
	}
	if c.cmdTokens < 1 {
		return false
	}
	c.cmdTokens--
	return true
}

// close shuts the outbound queue exactly once; the writer goroutine then closes the socket. It is
// safe to call concurrently with enqueue: both take sendMu, so a close never races a send.
func (c *wsConn) close() {
	c.sendMu.Lock()
	defer c.sendMu.Unlock()
	c.closeLocked()
}

// closeLocked closes the send channel once. The caller must hold sendMu.
func (c *wsConn) closeLocked() {
	if !c.closed {
		c.closed = true
		close(c.send)
	}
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
	// devEnabled gates developer-mode commands (issue 78, ADR 0017). Off by default; main sets it
	// from HAT_DEV_MODE. When false, dev command types are treated as unknown (see handleCommand),
	// so a production server never honors them.
	devEnabled bool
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

// TurnRecap broadcasts a Turn entering recap to everyone watching the Game. The log with Entry
// text reaches the Describer alone (ADR 0010). Wired to ExpireTurns and GotIt/Penalty boundaries.
func (h *Hub) TurnRecap(transition recapTransition) {
	scope := transition.Scope
	if scope.describerID == "" {
		scope = gameScope{stage: StagePlay, describerID: transition.DescriberID}
	}
	// scopeEventPayload is the single authoritative gate: it strips the recap `log` for every
	// non-Describer recipient (ADR 0002/0010), so this fan-out carries the payload unchanged.
	h.scopedBroadcast(transition.GameID, eventTurnRecap, &scope, func(RecipientView) any {
		return transition.Payload
	})
}

// RecapConfirmed broadcasts the outcome of a confirmed (or timed-out) Turn recap.
func (h *Hub) RecapConfirmed(transition recapConfirmTransition) {
	result := transition.Result
	switch result.Boundary {
	case gotItFinished:
		h.broadcast(transition.GameID, eventTurnRecapConfirmed, transition.Payload)
		h.broadcast(transition.GameID, eventStageChanged, map[string]any{
			"stage":      StageFinished.String(),
			"scores":     result.Scores,
			"scoreboard": result.Scoreboard,
		})
	case gotItRoundEnded:
		// Carry the intermission fields on the confirm event itself (recapConfirmPayload includes
		// round/roundScores/intermissionDeadline) so clients land on the scoreboard directly and
		// never flash the next Describer's awaitingStart handoff between the two events.
		h.broadcast(transition.GameID, eventTurnRecapConfirmed, transition.Payload)
		h.broadcast(transition.GameID, eventRoundEnded, map[string]any{
			"round":                result.Round,
			"scores":               result.Scores,
			"roundScores":          result.RoundScores,
			"intermissionDeadline": result.IntermissionDeadline,
		})
	case gotItRoundCarry, gotItContinue, gotItEnterRecap, gotItTurnEnded:
		fallthrough
	default:
		// gotItRoundCarry lands here too: the single turnRecapConfirmed carries the new Round, its
		// zeroed subtotal, and the same unit's awaitingStart Turn (carryRemainingMs), so clients move
		// straight to the resume splash with no intermission and no rotation (issue 75, ADR 0016).
		h.broadcast(transition.GameID, eventTurnRecapConfirmed, transition.Payload)
	}
}

// RoundStarted broadcasts the next Round the server clock auto-advanced (the intermission lapsed)
// to everyone watching the Game. The payload is Entry-free (the opening Turn awaits Start), so it
// fans out unscoped. It is wired to the turn clock (main.go).
func (h *Hub) RoundStarted(transition roundTransition) {
	h.broadcast(transition.GameID, eventRoundStarted, transition.Payload)
}

// GotItScored fans out the outcome of a scored Entry to every client watching the Game.
func (h *Hub) GotItScored(gameID, describerID string, result gotItResult, scope gameScope) {
	h.fanOutScoredEntry(gameID, describerID, eventEntryGuessed, result, scope)
}

// PenaltyScored fans out the outcome of a penalized Entry to every client watching the Game.
func (h *Hub) PenaltyScored(gameID, describerID string, result gotItResult, scope gameScope) {
	h.fanOutScoredEntry(gameID, describerID, eventEntryPenalized, result, scope)
}

func (h *Hub) fanOutScoredEntry(gameID, describerID, continueEvent string, result gotItResult, scope gameScope) {
	switch result.Boundary {
	case gotItEnterRecap:
		if scope.describerID == "" {
			scope = gameScope{stage: StagePlay, describerID: describerID}
		}
		h.TurnRecap(recapTransition{
			GameID:      gameID,
			DescriberID: describerID,
			Scope:       scope,
			Payload:     gotItRecapPayload(result),
		})
	case gotItFinished:
		h.broadcast(gameID, eventStageChanged, map[string]any{
			"stage":      StageFinished.String(),
			"scores":     result.Scores,
			"scoreboard": result.Scoreboard,
		})
	case gotItTurnEnded:
		h.broadcast(gameID, eventTurnEnded, map[string]any{
			"reason":  turnEndHatExhausted,
			"scores":  result.Scores,
			"hatSize": result.HatSize,
			"turn":    result.Turn,
		})
	case gotItRoundEnded:
		h.broadcast(gameID, eventRoundEnded, map[string]any{
			"round":                result.Round,
			"scores":               result.Scores,
			"roundScores":          result.RoundScores,
			"intermissionDeadline": result.IntermissionDeadline,
		})
	case gotItContinue:
		if scope.describerID == "" {
			scope = gameScope{stage: StagePlay, describerID: describerID}
		}
		h.scopedBroadcast(gameID, continueEvent, &scope, func(view RecipientView) any {
			return turnEventPayload(
				result.Turn, result.HatSize, result.Scores, result.TurnScore,
				result.NextEntry, result.GuessedText, view,
			)
		})
	case gotItRoundCarry:
		// Unreachable here: a Round carry-over is a recap-confirm boundary (confirmTurnClose), never a
		// live Got it / Penalty outcome — those enter recap (gotItEnterRecap) when the Hat empties.
	}
}

func gotItRecapPayload(result gotItResult) map[string]any {
	payload := map[string]any{
		"reason":         result.Reason,
		"turn":           result.Turn,
		"scores":         result.Scores,
		"hatSize":        result.HatSize,
		"turnScore":      result.TurnScore,
		"wordsReturning": result.WordsReturning,
		"recapDeadline":  result.RecapDeadline,
	}
	if len(result.Log) > 0 {
		payload["log"] = result.Log
	}
	return payload
}

// handleWS upgrades a request and attaches it to an existing Game named by the ?game=<id>
// query parameter. The client receives a scoped snapshot immediately, then the live stream.
func (h *Hub) handleWS(registry *Registry, sec *Security) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		gameID := request.URL.Query().Get("game")
		if !registry.Exists(gameID) {
			logger.Warn("ws connect rejected", "game_id", gameID, "reason", "unknown_game")
			http.Error(writer, "unknown game", http.StatusNotFound)
			return
		}

		socket, err := sec.wsUpgrader.Upgrade(writer, request, nil)
		if err != nil {
			withGame(gameID).Warn("ws upgrade failed", "err", err)
			return // Upgrade already wrote the error response.
		}

		conn := &wsConn{ws: socket, send: make(chan envelope, sendBuffer)}
		h.register(gameID, conn)
		withGame(gameID).Info("ws connected")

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

// relayStroke fans a drawing-canvas message out to every connection watching the Game except the
// sender (whose own canvas already rendered the stroke locally). Like a snapshot it carries the
// current sequence value without advancing it, so strokes stay off the sequenced event log and
// never trip gap detection (ADR 0005). The payload is identical for every recipient — the canvas
// is public (only the Entry text is Describer-private), so no per-recipient scoping is needed.
func (h *Hub) relayStroke(gameID string, sender *wsConn, eventType string, payload any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set := h.conns[gameID]
	if len(set) == 0 {
		return
	}
	seq := h.seq[gameID]
	for conn := range set {
		if conn == sender {
			continue
		}
		conn.enqueue(envelope{Seq: seq, Type: eventType, Payload: payload})
	}
}

// seatLocked records a Player on a connection and makes this connection the seat's current owner,
// superseding any prior connection so a stale drop can't disconnect a seat this client has just
// reclaimed. The caller must hold the hub lock so the reclaim that produced playerID and this
// ownership claim are atomic against a concurrent releaseSeat, and so the seat fields a fan-out
// reads (via recipientView) are never written without that lock.
func (h *Hub) seatLocked(gameID string, conn *wsConn, playerID string) {
	h.claimSeatLocked(gameID, conn, playerID)
}

// claimSeatLocked binds playerID to conn, evicting the seat from any other connection. The caller
// must hold the hub lock.
//
// Multi-tab supersession (issue 19): a second tab shares localStorage, so it reclaims the same
// seat and supersedes the first. The newest connection wins. When evicting the seat leaves the old
// connection holding none, it is a stale tab for this Player alone: send it a terminal SUPERSEDED
// error and close it so it stops (rather than lingering in limbo — its socket never dropped, so it
// would never reconnect on its own — or spuriously starting the Host grace clock when later
// closed). A shared device that still holds other seats on the old connection is left open. The
// SUPERSEDED enqueue precedes removing it from the broadcast set, and that removal precedes close,
// so the message flushes (buffered sends drain before a closed channel is observed) and no later
// broadcast can enqueue onto the now-closed send channel.
func (h *Hub) claimSeatLocked(gameID string, conn *wsConn, playerID string) {
	if old := h.seatOwner[playerID]; old != nil && old != conn {
		old.removeSeatedPlayer(playerID)
		if len(old.seatedPlayers()) == 0 {
			old.enqueue(envelope{Seq: h.seq[gameID], Type: eventError, Payload: map[string]string{"code": "SUPERSEDED"}})
			delete(h.conns[gameID], old)
			old.close()
		}
	}
	conn.seatPlayer(playerID)
	h.seatOwner[playerID] = conn
}

// evictKickedSeatLocked unbinds playerID from its owning connection after a host kick (issue 84).
// The caller must hold the hub lock. When the victim holds no remaining seats, it receives a
// terminal KICKED error and is closed — same lifecycle as SUPERSEDED in claimSeatLocked.
func (h *Hub) evictKickedSeatLocked(gameID, playerID string) {
	victim := h.seatOwner[playerID]
	delete(h.seatOwner, playerID)
	if victim == nil {
		return
	}
	victim.removeSeatedPlayer(playerID)
	if len(victim.seatedPlayers()) == 0 {
		victim.enqueue(envelope{Seq: h.seq[gameID], Type: eventError, Payload: map[string]string{"code": "KICKED"}})
		delete(h.conns[gameID], victim)
		victim.close()
	}
}

// enqueue queues a single message to one connection, dropping the peer if its buffer is full. It
// holds sendMu so it never sends on a channel a concurrent close() has already closed (which would
// panic); once closed it silently no-ops, since a dropped connection has no queue to feed.
func (c *wsConn) enqueue(msg envelope) {
	c.sendMu.Lock()
	defer c.sendMu.Unlock()
	if c.closed {
		return
	}
	select {
	case c.send <- msg:
	default:
		c.closeLocked()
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
		// Recover here, before teardown, so a panic in any command handler degrades exactly
		// this one socket instead of crashing the whole process and every live game (ADR 0001).
		// The recover falls through to the same seat-release/unregister path as a clean drop.
		if r := recover(); r != nil {
			withGame(gameID).Error("readPump panic recovered", "panic", r, "stack", string(debug.Stack()))
		}
		if len(conn.seatedPlayers()) > 0 {
			h.releaseSeat(registry, gameID, conn)
		}
		h.unregister(gameID, conn)
	}()
	conn.ws.SetReadLimit(maxMessageSize)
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
		dispatch, keepOpen := h.admitCommand(gameID, conn, data)
		if !keepOpen {
			// Strike limit reached: stop reading and fall through to teardown, which releases the
			// seat exactly as on any disconnect. Dropping the read loop closes the socket.
			return
		}
		if !dispatch {
			continue
		}
		h.handleCommand(registry, gameID, conn, data)
	}
}

// admitCommand applies the per-connection command rate limit (issue 81) before dispatch. It peeks
// the command type: stroke commands are exempt (their own point bucket guards drawing), everything
// else draws from the connection's token bucket. On breach it drops the command (never replies — a
// reply invites amplification) and counts a strike; once strikes reach commandStrikeLimit it signals
// the socket should close. Breach logging is rate-limited so log spam is not itself the cost.
// It runs on the readPump goroutine, the sole owner of the bucket fields.
//
// It returns (dispatch, keepOpen): whether handleCommand should run for this frame, and whether the
// socket should stay open (false once the strike limit is reached).
func (h *Hub) admitCommand(gameID string, conn *wsConn, data []byte) (bool, bool) {
	var peek struct {
		Type string `json:"type"`
	}
	// A frame we cannot even peek (malformed JSON) is treated as non-stroke, so a malformed flood is
	// throttled too; handleCommand will answer it with BAD_COMMAND if it survives the bucket.
	_ = json.Unmarshal(data, &peek)
	if isStrokeCommand(peek.Type) {
		return true, true
	}
	now := time.Now()
	if conn.allowCommand(now) {
		return true, true
	}
	conn.cmdStrikes++
	if now.Sub(conn.cmdLastWarn) >= commandWarnInterval {
		conn.cmdLastWarn = now
		withGame(gameID).Warn("command rate limit exceeded",
			"player_id", conn.recipientPlayerID(), "strikes", conn.cmdStrikes)
	}
	if conn.cmdStrikes >= commandStrikeLimit {
		return false, false
	}
	return false, true
}

// releaseSeat holds every seat on this connection disconnected when it drops, unless a fresher
// connection has already reclaimed a seat (the auto-reconnect race). The supersession check AND
// the Disconnect run under one hub-lock hold, so they cannot interleave with a concurrent
// reclaim (handleJoin claims ownership and reconnects the seat under the same lock): a seat is
// only marked disconnected when this connection is still its owner. Lock order is hub→registry,
// matching sendSnapshot; broadcasts run after the lock to avoid re-entering it.
func (h *Hub) releaseSeat(registry *Registry, gameID string, conn *wsConn) {
	h.mu.Lock()
	var dropped []string
	for _, playerID := range conn.seatedPlayers() {
		if h.seatOwner[playerID] != conn {
			continue
		}
		delete(h.seatOwner, playerID)
		if registry.Disconnect(gameID, playerID) {
			dropped = append(dropped, playerID)
		}
	}
	h.mu.Unlock()
	for _, playerID := range dropped {
		withGame(gameID).Info("ws disconnected", "player_id", playerID)
		h.broadcast(gameID, eventPlayerDisconnected, map[string]string{"playerId": playerID})
	}
}

// writePump is the sole writer for a connection: it serializes queued envelopes and sends
// periodic pings. It returns (closing the socket) when the send channel is closed.
func (h *Hub) writePump(conn *wsConn) {
	ticker := time.NewTicker(pingInterval)
	defer func() {
		ticker.Stop()
		if err := conn.ws.Close(); err != nil {
			logger.Warn("ws close", "err", err)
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
			// Stamp the send time here (not at enqueue) so the client's derived clock offset excludes
			// any queue delay and reflects the moment this frame actually leaves the server.
			msg.ServerTime = time.Now().UnixMilli()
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
