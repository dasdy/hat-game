package main

import (
	"net"
	"net/http"
	"os"
	"strings"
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
		for _, part := range strings.Split(raw, ",") {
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
}

// NewSecurity returns a Security instance with default in-process limiters.
func NewSecurity(cfg SecurityConfig) *Security {
	return &Security{
		Config:       cfg,
		Limiter:      NewRateLimiter(),
		JoinFailures: NewJoinFailureTracker(),
	}
}

// ClientIP returns the remote address used for per-IP limits.
func (s *Security) ClientIP(request *http.Request) string {
	if s.Config.TrustProxy {
		if ip := strings.TrimSpace(request.Header.Get("Cf-Connecting-Ip")); ip != "" {
			return ip
		}
		if forwarded := request.Header.Get("X-Forwarded-For"); forwarded != "" {
			if ip := strings.TrimSpace(strings.Split(forwarded, ",")[0]); ip != "" {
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
	for _, allowed := range s.Config.AllowedOrigins {
		if origin == allowed {
			return true
		}
	}
	return false
}

// WriteRateLimited responds with HTTP 429 and the stable RATE_LIMITED code (ADR 0004).
func (s *Security) WriteRateLimited(writer http.ResponseWriter) {
	logger.Warn("request rate limited", "error_code", rateLimitedCode)
	writeJSON(writer, http.StatusTooManyRequests, map[string]string{"code": rateLimitedCode})
}
