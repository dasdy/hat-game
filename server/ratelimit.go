package main

import (
	"sync"
	"time"
)

const (
	createRatePerMin  = 10
	createBurst       = 3
	resolveRatePerMin = 30
	resolveBurst      = 10
	wsConnectRateMin  = 20
	wsConnectBurst    = 5
	limiterStaleAfter = 10 * time.Minute

	joinFailureThreshold   = 5
	joinFailureWindow      = 2 * time.Minute
	joinLockoutDuration    = 60 * time.Second
	joinLockoutEscalated   = 5 * time.Minute
	joinLockoutEscalateGap = time.Hour

	// Per-connection command rate limit (issue 81). Once a WebSocket is past the handshake, the
	// connect limiter no longer applies, so a single open socket could stream commands as fast as it
	// can write — each taking the per-Game lock, decoding JSON, and running guard checks. This token
	// bucket throttles that flood on the readPump goroutine before dispatch.
	//
	// Stroke commands are EXEMPT: one stroke *message* batches many points (~30–60 msg/s during a
	// drawing Round, roughly one per animation frame) and already has its own per-Game point bucket
	// (server/registry/strokes.go). A tight command cap must never touch the drawing Round, so the bucket
	// below covers only non-stroke commands, which are genuinely low-rate (a few/sec — Got it,
	// Penalty, Handoff, settings). 20/s with burst 40 gives real protection with wide headroom.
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

type ipLimiter struct {
	tokens     float64
	lastRefill time.Time
	ratePerSec float64
	burst      float64
	lastSeen   time.Time
}

func (limiter *ipLimiter) allow(now time.Time) bool {
	if limiter.lastRefill.IsZero() {
		limiter.lastRefill = now
		limiter.tokens = limiter.burst
	}
	elapsed := now.Sub(limiter.lastRefill).Seconds()
	limiter.lastRefill = now
	limiter.tokens += elapsed * limiter.ratePerSec
	if limiter.tokens > limiter.burst {
		limiter.tokens = limiter.burst
	}
	if limiter.tokens < 1 {
		return false
	}
	limiter.tokens--
	return true
}

// RateLimiter applies per-IP token buckets to HTTP and WebSocket connect endpoints.
type RateLimiter struct {
	mu      sync.Mutex
	create  map[string]*ipLimiter
	resolve map[string]*ipLimiter
	ws      map[string]*ipLimiter
	now     func() time.Time
}

// NewRateLimiter returns an empty RateLimiter using the wall clock.
func NewRateLimiter() *RateLimiter {
	return &RateLimiter{
		create:  make(map[string]*ipLimiter),
		resolve: make(map[string]*ipLimiter),
		ws:      make(map[string]*ipLimiter),
		now:     time.Now,
	}
}

func (rl *RateLimiter) AllowCreate(clientIP string) bool {
	return rl.allow(rl.create, clientIP, createRatePerMin, createBurst)
}

func (rl *RateLimiter) AllowResolve(clientIP string) bool {
	return rl.allow(rl.resolve, clientIP, resolveRatePerMin, resolveBurst)
}

func (rl *RateLimiter) AllowWSConnect(clientIP string) bool {
	return rl.allow(rl.ws, clientIP, wsConnectRateMin, wsConnectBurst)
}

func (rl *RateLimiter) allow(store map[string]*ipLimiter, clientIP string, perMin, burst int) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := rl.now()
	rl.evictStaleLocked(store, now)
	entry := store[clientIP]
	if entry == nil {
		entry = &ipLimiter{
			ratePerSec: float64(perMin) / float64(time.Minute/time.Second),
			burst:      float64(burst),
		}
		store[clientIP] = entry
	}
	entry.lastSeen = now
	return entry.allow(now)
}

func (rl *RateLimiter) evictStaleLocked(store map[string]*ipLimiter, now time.Time) {
	for clientIP, entry := range store {
		if now.Sub(entry.lastSeen) > limiterStaleAfter {
			delete(store, clientIP)
		}
	}
}

type joinFailureEntry struct {
	failures     int
	windowStart  time.Time
	lockedUntil  time.Time
	lastLockout  time.Time
	lockoutCount int
	lastSeen     time.Time
}

// JoinFailureTracker throttles repeated failed join-code lookups per IP and code.
type JoinFailureTracker struct {
	mu      sync.Mutex
	entries map[string]*joinFailureEntry
	now     func() time.Time
}

// NewJoinFailureTracker returns an empty JoinFailureTracker using the wall clock.
func NewJoinFailureTracker() *JoinFailureTracker {
	return &JoinFailureTracker{
		entries: make(map[string]*joinFailureEntry),
		now:     time.Now,
	}
}

func joinFailureKey(clientIP, code string) string {
	return clientIP + ":" + code
}

// IsLockedOut reports whether the IP/code pair is in a backoff window.
func (jt *JoinFailureTracker) IsLockedOut(clientIP, code string) bool {
	jt.mu.Lock()
	defer jt.mu.Unlock()
	now := jt.now()
	jt.evictStaleLocked(now)
	key := joinFailureKey(clientIP, code)
	entry := jt.entries[key]
	if entry == nil {
		return false
	}
	entry.lastSeen = now
	return now.Before(entry.lockedUntil)
}

// RecordFailure increments the failure count and may start a lockout.
func (jt *JoinFailureTracker) RecordFailure(clientIP, code string) {
	jt.mu.Lock()
	defer jt.mu.Unlock()
	now := jt.now()
	jt.evictStaleLocked(now)
	key := joinFailureKey(clientIP, code)
	entry := jt.entries[key]
	if entry == nil {
		entry = &joinFailureEntry{windowStart: now, lastSeen: now}
		jt.entries[key] = entry
	}
	entry.lastSeen = now
	if now.Sub(entry.windowStart) > joinFailureWindow {
		entry.failures = 0
		entry.windowStart = now
	}
	entry.failures++
	if entry.failures >= joinFailureThreshold {
		lockout := joinLockoutDuration
		if entry.lockoutCount > 0 && now.Sub(entry.lastLockout) < joinLockoutEscalateGap {
			lockout = joinLockoutEscalated
		}
		entry.lockedUntil = now.Add(lockout)
		entry.lastLockout = now
		entry.lockoutCount++
		entry.failures = 0
		entry.windowStart = now
	}
}

// RecordSuccess clears failure state for a successful resolve.
func (jt *JoinFailureTracker) RecordSuccess(clientIP, code string) {
	jt.mu.Lock()
	defer jt.mu.Unlock()
	now := jt.now()
	jt.evictStaleLocked(now)
	delete(jt.entries, joinFailureKey(clientIP, code))
}

func (jt *JoinFailureTracker) evictStaleLocked(now time.Time) {
	for key, entry := range jt.entries {
		if now.Sub(entry.lastSeen) > limiterStaleAfter {
			delete(jt.entries, key)
		}
	}
}
