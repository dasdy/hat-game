package main

import (
	"log"
	"net/http"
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

// envelope is the wire format for every server→client message. Seq is the per-Game
// monotonic sequence number clients use for gap detection (ADR 0002); on a detected gap a
// client re-requests a snapshot (that request path lands with issue 01).
type envelope struct {
	Seq     uint64 `json:"seq"`
	Type    string `json:"type"` // "snapshot" | "gameEnded"
	Payload any    `json:"payload,omitempty"`
}

// snapshotPayload is the minimal scoped view sent on connect. It will grow into the full
// per-recipient game state (roster, teams, turn, and—only for the Describer—the secret
// Entry) as the domain is built; see snapshotFor for the scoping seam.
type snapshotPayload struct {
	ID       string `json:"id"`
	JoinCode string `json:"joinCode"`
	Stage    string `json:"stage"`
}

// upgrader promotes an HTTP request to a WebSocket. CheckOrigin is permissive because the
// frontend is served from the same origin as this binary (ADR 0001, single process, no
// CORS); origin hardening is revisited with the auth/reconnect work in issue 02.
var upgrader = websocket.Upgrader{
	CheckOrigin: func(*http.Request) bool { return true },
}

// wsConn is a single client connection: the underlying socket plus a buffered outbound
// queue drained by one writer goroutine (gorilla allows only one concurrent writer).
type wsConn struct {
	ws        *websocket.Conn
	send      chan envelope
	closeOnce sync.Once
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
}

// NewHub returns an empty Hub.
func NewHub() *Hub {
	return &Hub{
		conns: make(map[string]map[*wsConn]struct{}),
		seq:   make(map[string]uint64),
	}
}

// GameEnded tells every client watching g that the Game is gone, then closes their
// connections. It is wired to Reaper.OnReap so reaping a Game pushes the terminal event.
func (h *Hub) GameEnded(game Game) {
	h.broadcast(game.ID, "gameEnded", nil)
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

// handleWS upgrades a request and attaches it to an existing Game named by the ?game=<id>
// query parameter. The client receives a scoped snapshot immediately, then the live stream.
func (h *Hub) handleWS(registry *Registry) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		gameID := request.URL.Query().Get("game")
		game := registry.Get(gameID)
		if game == nil {
			http.Error(writer, "unknown game", http.StatusNotFound)
			return
		}

		ws, err := upgrader.Upgrade(writer, request, nil)
		if err != nil {
			return // Upgrade already wrote the error response.
		}

		conn := &wsConn{ws: ws, send: make(chan envelope, sendBuffer)}
		h.register(gameID, conn)

		// Snapshot first so the connection has a baseline before any live event arrives.
		conn.send <- envelope{Seq: 0, Type: "snapshot", Payload: snapshotFor(*game)}

		go h.writePump(conn)
		go h.readPump(gameID, conn)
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
// connection watching that Game.
//
// Scoping seam (ADR 0002 invariant): today every recipient gets an identical payload. When
// secret state exists this is where a per-recipient payload must be built so the Describer's
// Entry never reaches Guessers/watchers — scoping belongs to the protocol, not an edge filter.
func (h *Hub) broadcast(gameID, eventType string, payload any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set := h.conns[gameID]
	if len(set) == 0 {
		return
	}
	h.seq[gameID]++
	msg := envelope{Seq: h.seq[gameID], Type: eventType, Payload: payload}
	for conn := range set {
		select {
		case conn.send <- msg:
		default:
			// Peer is too far behind; drop it. It will reconnect and re-snapshot.
			conn.close()
		}
	}
}

// readPump drains inbound frames until the peer goes away. There are no client commands in
// the skeleton, so frames are discarded; the loop exists to service pongs and detect close.
func (h *Hub) readPump(gameID string, conn *wsConn) {
	defer h.unregister(gameID, conn)
	if err := conn.ws.SetReadDeadline(time.Now().Add(pongWait)); err != nil {
		return
	}
	conn.ws.SetPongHandler(func(string) error {
		return conn.ws.SetReadDeadline(time.Now().Add(pongWait))
	})
	for {
		if _, _, err := conn.ws.ReadMessage(); err != nil {
			return
		}
	}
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

// snapshotFor builds the scoped initial view for a connection. Like broadcast, this is a
// per-recipient scoping seam: it currently returns the same minimal view to everyone.
func snapshotFor(game Game) snapshotPayload {
	return snapshotPayload{ID: game.ID, JoinCode: game.JoinCode, Stage: game.Stage.String()}
}
