package main

import (
	"embed"
	"encoding/json"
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
	writer.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(writer).Encode(map[string]string{"status": "ok"}); err != nil {
		http.Error(writer, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
	}
}

// handleCreateGame creates a Game and returns its id and join code.
//
// PROVISIONAL: issue 01 replaces this with ws-based create/join. It exists now only so a
// client can obtain a Game id, connect /ws?game=<id>, and exercise the transport rail
// (snapshot → … → "game ended") end to end.
func handleCreateGame(registry *Registry) http.HandlerFunc {
	return func(writer http.ResponseWriter, _ *http.Request) {
		game := registry.Create()
		writer.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(writer).Encode(map[string]string{
			"id":       game.ID,
			"joinCode": game.JoinCode,
		}); err != nil {
			http.Error(writer, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
		}
	}
}
