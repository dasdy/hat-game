package hub

import (
	"encoding/json"
	"net/http"
	"runtime/debug"
	"sync"
	"time"

	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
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
	// seatEpochs records the SeatEpoch claimed for each seated Player so play commands can
	// re-validate the connection under the registry lock after supersession.
	seatEpochs map[string]uint64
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

// Hub tracks live WebSocket connections grouped by Game and owns each Game's monotonic sequence
// counter. Domain game-event fan-out lives on Broadcaster (issue 88); Hub exposes the transport
// send surface (broadcast, scopedBroadcast, closeGameConnections) and connection lifecycle.
//
// Hub.mu is the outermost lock domain; see the ordering rule in registry_mutate.go.
type Hub struct {
	mu    sync.Mutex
	conns map[string]map[*wsConn]struct{}
	seq   map[string]uint64
	// seatOwner maps a Player ID to the connection currently holding its seat. It guards the
	// reconnect race: when a client drops and auto-reconnects, a fresher connection reclaims
	// the seat here, so the stale connection's cleanup knows it was superseded and must not
	// mark the (now reconnected) seat disconnected. Player IDs are globally unique.
	seatOwner map[string]*wsConn
	// devEnabled gates developer-mode commands (issue 78, ADR 0017). Off by default; main turns it
	// on with WithDevMode from HAT_DEV_MODE. When false, dev command types are treated as unknown
	// (see handleCommand), so a production server never honors them.
	devEnabled bool
	// events fans domain game events out through this Hub as transport.
	events *Broadcaster
}

// Option configures a Hub at construction. It mirrors registry.RegistryOption: the seams a
// process wires from the environment are set here, not by assigning fields afterwards, so they
// keep working now that main is a different package.
type Option func(*Hub)

// WithDevMode enables developer-mode commands (issue 78, ADR 0017). main passes HAT_DEV_MODE.
func WithDevMode(enabled bool) Option {
	return func(h *Hub) { h.devEnabled = enabled }
}

// New returns an empty Hub wired to a Broadcaster that sends through it.
func New(opts ...Option) *Hub {
	hub := &Hub{
		conns:     make(map[string]map[*wsConn]struct{}),
		seq:       make(map[string]uint64),
		seatOwner: make(map[string]*wsConn),
	}
	hub.events = NewBroadcaster(hub)
	for _, opt := range opts {
		opt(hub)
	}
	return hub
}

// Events exposes the Broadcaster this Hub sends domain game events through. main wires the
// reaper and the turn clock to its methods; the Hub itself stays the transport underneath
// (issue 88).
func (h *Hub) Events() *Broadcaster { return h.events }

// Upgrader is the WebSocket handshake this Hub needs, narrowed to the one method it calls.
// Keeping it an interface is what lets Security stay in main with the HTTP middleware that owns
// its rate limiters, instead of being dragged below the transport (ADR 0013).
type Upgrader interface {
	Upgrade(writer http.ResponseWriter, request *http.Request, responseHeader http.Header) (*websocket.Conn, error)
}

// HandleWS upgrades a request and attaches it to an existing Game named by the ?game=<id>
// query parameter. The client receives a scoped snapshot immediately, then the live stream.
func (h *Hub) HandleWS(reg *registry.Registry, upgrader Upgrader) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		gameID := request.URL.Query().Get("game")
		if !reg.Exists(gameID) {
			logging.Current().Warn("ws connect rejected", "game_id", gameID, "reason", "unknown_game")
			http.Error(writer, "unknown game", http.StatusNotFound)
			return
		}

		socket, err := upgrader.Upgrade(writer, request, nil)
		if err != nil {
			logging.WithGame(gameID).Warn("ws upgrade failed", "err", err)
			return // Upgrade already wrote the error response.
		}

		conn := &wsConn{ws: socket, send: make(chan envelope, sendBuffer)}
		h.register(gameID, conn)
		logging.WithGame(gameID).Info("ws connected")

		// Register before snapshotting so a join landing right now is queued as a delta rather
		// than lost. sendSnapshot then reads the roster and the sequence cursor under a single
		// hub-lock hold, so the snapshot's roster and seq can never disagree — a client joining
		// mid-stream gets a consistent baseline and folds subsequent events without a false gap.
		if !h.sendSnapshot(reg, gameID, conn) {
			h.unregister(gameID, conn)
			_ = socket.Close()
			return
		}

		go h.writePump(conn)
		go h.readPump(reg, gameID, conn)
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

// closeGameConnections closes every connection watching gameID. Used by Broadcaster.GameEnded
// after the terminal event is queued.
func (h *Hub) closeGameConnections(gameID string) {
	h.mu.Lock()
	set := h.conns[gameID]
	conns := make([]*wsConn, 0, len(set))
	for conn := range set {
		conns = append(conns, conn)
	}
	h.mu.Unlock()
	for _, conn := range conns {
		conn.close()
	}
}

// broadcast stamps a mutation-time sequence number onto an event and queues it for every
// connection watching that Game with identical payloads. Prefer scopedBroadcast when secret
// state requires per-recipient views (ADR 0002). seq must come from the Game's EventSeq bump
// under the registry lock at mutation time — this method never allocates sequence numbers.
func (h *Hub) broadcast(gameID string, seq uint64, eventType string, payload any) {
	h.scopedBroadcast(gameID, seq, eventType, nil, func(registry.RecipientView) any { return payload })
}

// scopedBroadcast builds a per-connection payload from each recipient's Active Player and
// perspective before fan-out (ADR 0002). Pass a scope (captured under the registry lock via
// Registry.ScopeOf) when scoping depends on turn/submission state; nil is safe for roster-only
// events. The scope is an immutable copy so this fan-out never reads the live Game.
// seq is the EventSeq allocated under the registry lock with the mutation; broadcast order may
// still invert, but clients then see a gap and resync rather than silently folding inverted state.
func (h *Hub) scopedBroadcast(
	gameID string, seq uint64, eventType string, scope *registry.GameScope, build func(registry.RecipientView) any,
) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set := h.conns[gameID]
	if len(set) == 0 {
		if seq > h.seq[gameID] {
			h.seq[gameID] = seq // keep high-water even with no listeners
		}
		return
	}
	if seq > h.seq[gameID] {
		h.seq[gameID] = seq
	}
	for conn := range set {
		view := recipientView(conn, scope)
		payload := build(view)
		if scope != nil {
			payload = registry.ScopeEventPayload(payload, scope, view)
		}
		env := envelope{Seq: seq, Type: eventType, Payload: payload}
		if eventType == eventGameEnded {
			conn.enqueueTerminal(env)
		} else {
			conn.enqueue(env)
		}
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
func (h *Hub) seatLocked(gameID string, conn *wsConn, playerID string, epoch uint64) {
	h.claimSeatLocked(gameID, conn, playerID, epoch)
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
func (h *Hub) claimSeatLocked(gameID string, conn *wsConn, playerID string, epoch uint64) {
	if old := h.seatOwner[playerID]; old != nil && old != conn {
		old.removeSeatedPlayer(playerID)
		if len(old.seatedPlayers()) == 0 {
			old.enqueueTerminal(envelope{Seq: h.seq[gameID], Type: eventError, Payload: errorPayload{Code: supersededCode}})
			delete(h.conns[gameID], old)
			old.close()
		}
	}
	conn.seatPlayer(playerID)
	conn.setSeatEpoch(playerID, epoch)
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
		victim.enqueueTerminal(envelope{Seq: h.seq[gameID], Type: eventError, Payload: errorPayload{Code: kickedCode}})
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

// enqueueTerminal queues a must-deliver frame (SUPERSEDED, KICKED, gameEnded). When the ordinary
// buffer is full it drops one queued frame to make room rather than closing without inserting the
// terminal code — otherwise a slow tab misses supersession and keeps reconnecting.
func (c *wsConn) enqueueTerminal(msg envelope) {
	c.sendMu.Lock()
	defer c.sendMu.Unlock()
	if c.closed {
		return
	}
	select {
	case c.send <- msg:
		return
	default:
	}
	// Make room: discard one buffered frame, then insert the terminal message.
	select {
	case <-c.send:
	default:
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
func (h *Hub) sendSnapshot(reg *registry.Registry, gameID string, conn *wsConn) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.sendSnapshotLocked(reg, gameID, conn)
}

// resnapshotGame pushes a fresh scoped snapshot to every connection watching the Game, under one
// hub-lock hold so no broadcast interleaves between two recipients. It is for a mutation that
// replaces most of the view at once (a rematch), where a snapshot is the honest fold: each client
// adopts it as its new baseline, and any older delta still queued behind it is dropped by the
// client's seq check.
func (h *Hub) resnapshotGame(reg *registry.Registry, gameID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for conn := range h.conns[gameID] {
		if !h.sendSnapshotLocked(reg, gameID, conn) {
			return
		}
	}
}

// sendSnapshotLocked is sendSnapshot's body; the caller holds h.mu.
func (h *Hub) sendSnapshotLocked(reg *registry.Registry, gameID string, conn *wsConn) bool {
	scoped, seq, ok := reg.ScopedSnapshot(gameID, conn.recipientPlayerID())
	if !ok {
		return false
	}
	if seq > h.seq[gameID] {
		h.seq[gameID] = seq
	}
	conn.enqueue(envelope{Seq: seq, Type: eventSnapshot, Payload: scoped})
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
func (h *Hub) readPump(reg *registry.Registry, gameID string, conn *wsConn) {
	defer func() {
		// Recover here, before teardown, so a panic in any command handler degrades exactly
		// this one socket instead of crashing the whole process and every live game (ADR 0001).
		// The recover falls through to the same seat-release/unregister path as a clean drop.
		if r := recover(); r != nil {
			logging.WithGame(gameID).Error("readPump panic recovered", "panic", r, "stack", string(debug.Stack()))
		}
		if len(conn.seatedPlayers()) > 0 {
			h.releaseSeat(reg, gameID, conn)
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
		h.handleCommand(reg, gameID, conn, data)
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
		logging.WithGame(gameID).Warn("command rate limit exceeded",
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
func (h *Hub) releaseSeat(reg *registry.Registry, gameID string, conn *wsConn) {
	h.mu.Lock()
	type drop struct {
		playerID string
		seq      uint64
	}
	var dropped []drop
	for _, playerID := range conn.seatedPlayers() {
		if h.seatOwner[playerID] != conn {
			continue
		}
		delete(h.seatOwner, playerID)
		if seq, ok := reg.Disconnect(gameID, playerID); ok {
			dropped = append(dropped, drop{playerID: playerID, seq: seq})
		}
	}
	h.mu.Unlock()
	for _, d := range dropped {
		logging.WithGame(gameID).Info("ws disconnected", "player_id", d.playerID)
		h.broadcast(gameID, d.seq, eventPlayerDisconnected, registry.PlayerRefWire{PlayerID: d.playerID})
	}
}

// writePump is the sole writer for a connection: it serializes queued envelopes and sends
// periodic pings. It returns (closing the socket) when the send channel is closed.
func (h *Hub) writePump(conn *wsConn) {
	ticker := time.NewTicker(pingInterval)
	defer func() {
		ticker.Stop()
		if err := conn.ws.Close(); err != nil {
			logging.Current().Warn("ws close", "err", err)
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
