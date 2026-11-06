package main

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"strings"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/hub"
	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
)

//go:embed static/*
var staticFS embed.FS

// indexHTML is the SPA entry point; unmatched routes fall back to it.
const indexHTML = "index.html"

func newServer(reg *registry.Registry, events *hub.Hub, sec *Security) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", handleHealth)
	mux.HandleFunc("POST /api/games", handleCreateGame(reg))
	mux.HandleFunc("GET /api/games", handleResolveCode(reg, sec))
	mux.HandleFunc("POST /api/client-error", handleClientError())
	mux.HandleFunc("GET /ws", events.HandleWS(reg, sec.WSUpgrader()))

	static, err := fs.Sub(staticFS, "static")
	if err != nil {
		panic(err)
	}
	etags := buildETags(static)
	fileServer := http.FileServer(http.FS(static))

	mux.HandleFunc("/", func(writer http.ResponseWriter, request *http.Request) {
		reqPath := strings.TrimPrefix(request.URL.Path, "/")
		// Serve the requested file only when it exists and isn't the SPA entry
		// point; everything else falls back to index.html for client routing.
		servePath := indexHTML
		if reqPath != "" && reqPath != indexHTML {
			if f, openErr := static.Open(reqPath); openErr == nil {
				if closeErr := f.Close(); closeErr != nil {
					http.Error(writer, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
					return
				}
				servePath = reqPath
			}
		}
		if servePath == indexHTML {
			request.URL.Path = "/"
		}
		setCacheHeaders(writer, servePath, etags)
		fileServer.ServeHTTP(writer, request)
	})

	return withRateLimit(sec, mux)
}

// buildETags precomputes a strong ETag (content SHA-256) for every embedded
// static file, keyed by its slash path relative to the static root. The files
// are fixed at build time, so hashing once at startup is enough.
func buildETags(static fs.FS) map[string]string {
	etags := make(map[string]string)
	err := fs.WalkDir(static, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		data, readErr := fs.ReadFile(static, path)
		if readErr != nil {
			return fmt.Errorf("read embedded static file %s: %w", path, readErr)
		}
		sum := sha256.Sum256(data)
		etags[path] = `"` + hex.EncodeToString(sum[:]) + `"`
		return nil
	})
	if err != nil {
		panic(err)
	}
	return etags
}

// setCacheHeaders applies caching policy by asset type. Content-hashed bundles
// (Vite's assets/ and the Workbox runtime) never change under a given name, so
// they are immutable and cached for a year. The SPA entry point and the service
// worker keep stable names, so they must be revalidated on every load, otherwise
// browsers can silently pin an old build. The ETag makes those revalidations a
// cheap 304. http.ServeContent reads the pre-set ETag header to answer
// If-None-Match, so setting it here is enough.
func setCacheHeaders(writer http.ResponseWriter, servePath string, etags map[string]string) {
	if strings.HasPrefix(servePath, "assets/") || strings.HasPrefix(servePath, "workbox-") {
		writer.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		writer.Header().Set("Cache-Control", "no-cache")
	}
	if etag, ok := etags[servePath]; ok {
		writer.Header().Set("ETag", etag)
	}
}

func withRateLimit(sec *Security, next http.Handler) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		clientIP := sec.ClientIP(request)
		switch {
		case request.Method == http.MethodPost && request.URL.Path == "/api/games":
			if !sec.Limiter.AllowCreate(clientIP) {
				sec.WriteRateLimited(writer)
				return
			}
		case request.Method == http.MethodGet && request.URL.Path == "/api/games":
			if !sec.Limiter.AllowResolve(clientIP) {
				sec.WriteRateLimited(writer)
				return
			}
		case request.Method == http.MethodGet && request.URL.Path == "/ws":
			if !sec.Limiter.AllowWSConnect(clientIP) {
				sec.WriteRateLimited(writer)
				return
			}
		}
		next.ServeHTTP(writer, request)
	})
}

func handleHealth(writer http.ResponseWriter, _ *http.Request) {
	writeJSON(writer, http.StatusOK, map[string]string{"status": "ok"})
}

// handleCreateGame creates a Game and returns its id, join code, and a shareable link that
// embeds the join code. The creator becomes the Host when it joins over /ws (the first joiner
// is the Host). Create is a one-shot bootstrap that precedes any sync stream, so it is a plain
// HTTP request/response; everything inside a game flows over /ws (ADR 0002).
type createGameRequest struct {
	TurnDurationsSec        []int `json:"turnDurationsSec"`
	IntermissionDurationSec *int  `json:"intermissionDurationSec"`
}

func handleCreateGame(reg *registry.Registry) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		params, err := parseCreateGameRequest(request)
		if err != nil {
			if code, ok := domain.ErrorCode(err); ok {
				logging.Current().Warn("create game rejected", "error_code", code)
				writeJSON(writer, http.StatusBadRequest, map[string]string{"code": code})
				return
			}
			logging.Current().Error("create game failed", "err", err)
			writeJSON(writer, http.StatusBadRequest, map[string]string{"code": "BAD_REQUEST"})
			return
		}
		game, err := reg.Create(params)
		if err != nil {
			if code, ok := domain.ErrorCode(err); ok {
				// The admission cap (issue 82) is capacity exhaustion, not a bad request: answer 503
				// so it is distinct from the per-IP RATE_LIMITED 429. Other command errors (e.g.
				// out-of-bounds timing overrides) stay 400.
				status := http.StatusBadRequest
				if code == registry.RegistryFullCode {
					status = http.StatusServiceUnavailable
				}
				logging.Current().Warn("create game rejected", "error_code", code)
				writeJSON(writer, status, map[string]string{"code": code})
				return
			}
			logging.Current().Error("create game failed", "err", err)
			writeJSON(writer, http.StatusBadRequest, map[string]string{"code": "BAD_REQUEST"})
			return
		}
		logging.WithGame(game.ID).Info("game created", "join_code", game.JoinCode)
		writeJSON(writer, http.StatusOK, map[string]string{
			"id":       game.ID,
			"joinCode": game.JoinCode,
			"link":     shareLink(request, game.JoinCode),
		})
	}
}

func parseCreateGameRequest(request *http.Request) (domain.GameParams, error) {
	if request.Body == nil {
		return domain.GameParams{}, nil
	}
	body, err := io.ReadAll(request.Body)
	if err != nil {
		return domain.GameParams{}, fmt.Errorf("read create body: %w", err)
	}
	if len(body) == 0 {
		return domain.GameParams{}, nil
	}
	var req createGameRequest
	if err := json.Unmarshal(body, &req); err != nil {
		return domain.GameParams{}, fmt.Errorf("parse create body: %w", err)
	}
	params, paramsErr := domain.GameParamsFromSeconds(req.TurnDurationsSec, req.IntermissionDurationSec)
	if paramsErr != nil {
		return domain.GameParams{}, fmt.Errorf("create params: %w", paramsErr)
	}
	return params, nil
}

// handleResolveCode maps a human-entered join code (?code=) to its Game id so a second client
// can open /ws?game=<id>. It also returns the canonical share link so the link format lives
// only here, never re-derived on the client. An unknown code returns 404 with a stable error
// code the client translates (ADR 0004).
func handleResolveCode(reg *registry.Registry, sec *Security) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		code := request.URL.Query().Get("code")
		normalized := strings.ToUpper(strings.TrimSpace(code))
		clientIP := sec.ClientIP(request)
		if sec.JoinFailures.IsLockedOut(clientIP, normalized) {
			sec.WriteRateLimited(writer)
			return
		}
		gameID, ok := reg.GetByJoinCode(code)
		if !ok {
			sec.JoinFailures.RecordFailure(clientIP, normalized)
			logging.Current().Warn("resolve code rejected", "error_code", "GAME_NOT_FOUND")
			writeJSON(writer, http.StatusNotFound, map[string]string{"code": "GAME_NOT_FOUND"})
			return
		}
		sec.JoinFailures.RecordSuccess(clientIP, normalized)
		writeJSON(writer, http.StatusOK, map[string]string{
			"id":   gameID,
			"link": shareLink(request, normalized),
		})
	}
}

// shareLink builds the player-facing join URL embedding the join code, e.g.
// https://host/?code=HATX7K. The scheme honors a reverse proxy's X-Forwarded-Proto.
func shareLink(request *http.Request, joinCode string) string {
	scheme := "http"
	if request.TLS != nil {
		scheme = "https"
	}
	if forwarded := request.Header.Get("X-Forwarded-Proto"); forwarded != "" {
		scheme = forwarded
	}
	return scheme + "://" + request.Host + "/?code=" + joinCode
}

// writeJSON writes a JSON body with the given status, falling back to a 500 on encode failure.
func writeJSON(writer http.ResponseWriter, status int, body any) {
	writer.Header().Set("Content-Type", "application/json")
	writer.WriteHeader(status)
	if err := json.NewEncoder(writer).Encode(body); err != nil {
		logging.Current().Error("json encode failed", "err", err)
		http.Error(writer, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
	}
}

const maxClientErrorBody = 4096

type clientErrorRequest struct {
	Message string  `json:"message"`
	Stack   *string `json:"stack,omitempty"`
	URL     *string `json:"url,omitempty"`
	GameID  *string `json:"gameId,omitempty"`
}

// handleClientError accepts a client-reported error and logs it at Error. The body is capped to
// limit abuse; nothing is stored beyond the log line (issue 34).
func handleClientError() http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		body, err := io.ReadAll(io.LimitReader(request.Body, maxClientErrorBody+1))
		if err != nil {
			logging.Current().Error("client error read failed", "err", err)
			http.Error(writer, http.StatusText(http.StatusBadRequest), http.StatusBadRequest)
			return
		}
		if len(body) > maxClientErrorBody {
			logging.Current().Warn("client error body too large", "size", len(body))
			http.Error(writer, http.StatusText(http.StatusRequestEntityTooLarge), http.StatusRequestEntityTooLarge)
			return
		}
		if len(body) == 0 {
			http.Error(writer, http.StatusText(http.StatusBadRequest), http.StatusBadRequest)
			return
		}
		var req clientErrorRequest
		if err := json.Unmarshal(body, &req); err != nil {
			logging.Current().Warn("client error invalid json", "err", err)
			http.Error(writer, http.StatusText(http.StatusBadRequest), http.StatusBadRequest)
			return
		}
		if strings.TrimSpace(req.Message) == "" {
			http.Error(writer, http.StatusText(http.StatusBadRequest), http.StatusBadRequest)
			return
		}
		attrs := []any{"message", req.Message}
		if req.Stack != nil {
			attrs = append(attrs, "stack", *req.Stack)
		}
		if req.URL != nil {
			attrs = append(attrs, "url", *req.URL)
		}
		if req.GameID != nil && *req.GameID != "" {
			logging.WithGame(*req.GameID).Error("client error", attrs...)
		} else {
			logging.Current().Error("client error", attrs...)
		}
		writer.WriteHeader(http.StatusNoContent)
	}
}
