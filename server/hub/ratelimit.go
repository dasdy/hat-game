package hub

import "time"

// Per-connection command rate limit (issue 81). Once a WebSocket is past the handshake, the
// connect limiter in main no longer applies, so a single open socket could stream commands as
// fast as it can write — each taking the per-Game lock, decoding JSON, and running guard checks.
// This token bucket throttles that flood on the readPump goroutine before dispatch. The IP-level
// limiters that guard the HTTP handshake stay with the HTTP middleware (server/ratelimit.go).
//
// Stroke commands are EXEMPT: one stroke *message* batches many points (~30–60 msg/s during a
// drawing Round, roughly one per animation frame) and already has its own per-Game point bucket
// (server/registry/strokes.go). A tight command cap must never touch the drawing Round, so the
// bucket below covers only non-stroke commands, which are genuinely low-rate (a few/sec — Got it,
// Penalty, Handoff, settings). 20/s with burst 40 gives real protection with wide headroom.
const (
	commandRatePerSec = 20.0
	commandBurst      = 40.0
	// commandStrikeLimit closes the socket after this many *dropped* commands. On breach we drop
	// (never error-reply — a reply invites amplification); a persistent flooder trips the strike
	// counter and the socket is closed, releasing its seat as on any disconnect.
	commandStrikeLimit = 10
	// commandWarnInterval is the minimum gap between per-connection breach warn logs, so a flood
	// cannot turn logging itself into the cost.
	commandWarnInterval = time.Second
)
