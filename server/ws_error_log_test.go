package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWSCommandRejectionsAreLogged(t *testing.T) {
	t.Parallel()

	registry := NewRegistry()
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	game := registry.Create()
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, _ := joinPlayer(t, srv, game.ID, "Theo", host)

	buf, restore := testLogBuffer(t)
	defer restore()

	cases := []struct {
		name     string
		run      func()
		wantCode string
	}{
		{
			name: "NOT_HOST",
			run: func() {
				sendCommand(t, guest, "lockRoster", struct{}{})
				expect(t, guest, eventError)
			},
			wantCode: "NOT_HOST",
		},
		{
			name: "WRONG_STAGE",
			run: func() {
				stageGame := registry.Create()
				players := joinPlayers(t, registry, stageGame.ID, "Ava", "Ben", "Cara", "Dan")
				teamA, teamB := registry.Get(stageGame.ID).Teams[0].ID, registry.Get(stageGame.ID).Teams[1].ID
				assignAllToTeams(t, registry, stageGame.ID, teamA, teamB, players)
				lockRosterOK(t, registry, stageGame.ID)
				conn := dialGame(t, srv, stageGame.ID)
				expect(t, conn, eventSnapshot)
				sendCommand(t, conn, "join", joinCmd{Nickname: "Late"})
				expect(t, conn, eventError)
			},
			wantCode: "WRONG_STAGE",
		},
		{
			name: "BAD_COMMAND",
			run: func() {
				conn := dialGame(t, srv, game.ID)
				expect(t, conn, eventSnapshot)
				sendCommand(t, conn, "join", 123)
				expect(t, conn, eventError)
			},
			wantCode: "BAD_COMMAND",
		},
	}

	for _, tc := range cases {
		tc.run()
		if !strings.Contains(buf.String(), tc.wantCode) {
			t.Fatalf("%s log = %q, want error_code %s", tc.name, buf.String(), tc.wantCode)
		}
	}
}
