package main

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"strings"
)

//go:embed static/*
var staticFS embed.FS

func newServer(registry *Registry, hub *Hub) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", handleHealth)
	mux.HandleFunc("POST /api/games", handleCreateGame(registry))
	mux.HandleFunc("GET /api/games", handleResolveCode(registry))
	mux.HandleFunc("GET /ws", hub.handleWS(registry))

	static, err := fs.Sub(staticFS, "static")
	if err != nil {
		panic(err)
	}
	fileServer := http.FileServer(http.FS(static))

	mux.HandleFunc("/", func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/" && !strings.HasPrefix(request.URL.Path, "/index.html") {
			if f, err := static.Open(strings.TrimPrefix(request.URL.Path, "/")); err == nil {
				if closeErr := f.Close(); closeErr != nil {
					http.Error(writer, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
					return
				}
				fileServer.ServeHTTP(writer, request)
				return
			}
		}
		request.URL.Path = "/"
		fileServer.ServeHTTP(writer, request)
	})

	return mux
}

func handleHealth(writer http.ResponseWriter, _ *http.Request) {
	writeJSON(writer, http.StatusOK, map[string]string{"status": "ok"})
}

// handleCreateGame creates a Game and returns its id, join code, and a shareable link that
// embeds the join code. The creator becomes the Host when it joins over /ws (the first joiner
// is the Host). Create is a one-shot bootstrap that precedes any sync stream, so it is a plain
// HTTP request/response; everything inside a game flows over /ws (ADR 0002).
type createGameRequest struct {
	TurnDurationSec         *int `json:"turnDurationSec"`
	IntermissionDurationSec *int `json:"intermissionDurationSec"`
}

func handleCreateGame(registry *Registry) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		params, err := parseCreateGameRequest(request)
		if err != nil {
			var cmdErr commandError
			if errors.As(err, &cmdErr) {
				writeJSON(writer, http.StatusBadRequest, map[string]string{"code": cmdErr.Code})
				return
			}
			writeJSON(writer, http.StatusBadRequest, map[string]string{"code": "BAD_REQUEST"})
			return
		}
		game := registry.Create(params)
		writeJSON(writer, http.StatusOK, map[string]string{
			"id":       game.ID,
			"joinCode": game.JoinCode,
			"link":     shareLink(request, game.JoinCode),
		})
	}
}

func parseCreateGameRequest(request *http.Request) (GameParams, error) {
	if request.Body == nil {
		return GameParams{}, nil
	}
	body, err := io.ReadAll(request.Body)
	if err != nil {
		return GameParams{}, fmt.Errorf("read create body: %w", err)
	}
	if len(body) == 0 {
		return GameParams{}, nil
	}
	var req createGameRequest
	if err := json.Unmarshal(body, &req); err != nil {
		return GameParams{}, fmt.Errorf("parse create body: %w", err)
	}
	return gameParamsFromSeconds(req.TurnDurationSec, req.IntermissionDurationSec)
}

// handleResolveCode maps a human-entered join code (?code=) to its Game id so a second client
// can open /ws?game=<id>. It also returns the canonical share link so the link format lives
// only here, never re-derived on the client. An unknown code returns 404 with a stable error
// code the client translates (ADR 0004).
func handleResolveCode(registry *Registry) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		code := request.URL.Query().Get("code")
		gameID, ok := registry.GetByJoinCode(code)
		if !ok {
			writeJSON(writer, http.StatusNotFound, map[string]string{"code": "GAME_NOT_FOUND"})
			return
		}
		writeJSON(writer, http.StatusOK, map[string]string{
			"id":   gameID,
			"link": shareLink(request, strings.ToUpper(strings.TrimSpace(code))),
		})
	}
}

// shareLink builds the player-facing join URL embedding the join code, e.g.
// https://host/?code=HATX7. The scheme honors a reverse proxy's X-Forwarded-Proto.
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
		http.Error(writer, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
	}
}
