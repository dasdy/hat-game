package main

import (
	"net"
	"net/http"
	"os"
	"slices"
	"strings"

	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/gorilla/websocket"
)

const rateLimitedCode = "RATE_LIMITED"

// SecurityConfig holds transport-layer hardening knobs loaded from the environment.
type SecurityConfig struct {
	// AllowedOrigins lists permitted Origin header values for WebSocket upgrades. Empty
	// allows all origins (dev/local default).
	AllowedOrigins []string
	// TrustProxy derives client IP from CF-Connecting-IP or X-Forwarded-For when true.
	TrustProxy bool
}

// LoadSecurityConfig reads security settings from the environment.
func LoadSecurityConfig() SecurityConfig {
	cfg := SecurityConfig{
		TrustProxy: strings.EqualFold(os.Getenv("HAT_TRUST_PROXY"), "true"),
	}
	if raw := strings.TrimSpace(os.Getenv("HAT_ALLOWED_ORIGINS")); raw != "" {
		for part := range strings.SplitSeq(raw, ",") {
			if origin := strings.TrimSpace(part); origin != "" {
				cfg.AllowedOrigins = append(cfg.AllowedOrigins, origin)
			}
		}
	}
	return cfg
}

// Security bundles config with rate limiting and join-failure tracking.
type Security struct {
	Config       SecurityConfig
	Limiter      *RateLimiter
	JoinFailures *JoinFailureTracker
	wsUpgrader   websocket.Upgrader
}

// NewSecurity returns a Security instance with default in-process limiters.
func NewSecurity(cfg SecurityConfig) *Security {
	sec := &Security{
		Config:       cfg,
		Limiter:      NewRateLimiter(),
		JoinFailures: NewJoinFailureTracker(),
	}
	sec.wsUpgrader = websocket.Upgrader{
		CheckOrigin: func(request *http.Request) bool { return sec.AllowOrigin(request) },
	}
	return sec
}

// ClientIP returns the remote address used for per-IP limits.
func (s *Security) ClientIP(request *http.Request) string {
	if s.Config.TrustProxy {
		if ip := strings.TrimSpace(request.Header.Get("Cf-Connecting-Ip")); ip != "" {
			return ip
		}
		if forwarded := request.Header.Get("X-Forwarded-For"); forwarded != "" {
			if ip := rightmostForwardedIP(forwarded); ip != "" {
				return ip
			}
		}
	}
	host, _, err := net.SplitHostPort(request.RemoteAddr)
	if err != nil {
		return request.RemoteAddr
	}
	return host
}

// rightmostForwardedIP returns the last X-Forwarded-For hop. A trusted reverse proxy must
// append the connecting client (e.g. nginx $proxy_add_x_forwarded_for) so spoofed leftmost
// values from the client are ignored.
func rightmostForwardedIP(forwarded string) string {
	parts := strings.Split(forwarded, ",")
	for _, part := range slices.Backward(parts) {
		if ip := strings.TrimSpace(part); ip != "" {
			return ip
		}
	}
	return ""
}

// WSUpgrader returns the WebSocket upgrader this Security configured, satisfying hub.Upgrader.
// The hub needs the handshake and nothing else from Security, so it takes this narrow value and
// the rate limiters stay here with the HTTP middleware that applies them (ADR 0013).
func (s *Security) WSUpgrader() *websocket.Upgrader { return &s.wsUpgrader }

// AllowOrigin reports whether the request Origin is permitted for WebSocket upgrades.
func (s *Security) AllowOrigin(request *http.Request) bool {
	if len(s.Config.AllowedOrigins) == 0 {
		return true
	}
	origin := request.Header.Get("Origin")
	if origin == "" {
		// Same-origin navigations may omit Origin; allow when no policy is violated.
		return true
	}
	return slices.Contains(s.Config.AllowedOrigins, origin)
}

// WriteRateLimited responds with HTTP 429 and the stable RATE_LIMITED code (ADR 0004).
func (s *Security) WriteRateLimited(writer http.ResponseWriter) {
	logging.Current().Warn("request rate limited", "error_code", rateLimitedCode)
	writeJSON(writer, http.StatusTooManyRequests, map[string]string{"code": rateLimitedCode})
}
