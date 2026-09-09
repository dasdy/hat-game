package main

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dasdy/hat-game/server/registry"
)

//nolint:paralleltest // captures the package logger; parallel runs race on the global and lose log lines
func TestWSCommandRejectionsAreLogged(t *testing.T) {
	reg := registry.NewRegistry()
	hub := NewHub()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	game := mustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, _ := joinPlayer(t, srv, game.ID, "Theo", host)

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
				stageGame := mustCreate(t, reg)
				players := joinPlayers(t, reg, stageGame.ID, "Ava", "Ben", "Cara", "Dan")
				teamA, teamB := reg.Get(stageGame.ID).Teams[0].ID, reg.Get(stageGame.ID).Teams[1].ID
				assignAllToTeams(t, reg, stageGame.ID, teamA, teamB, players)
				lockRosterOK(t, reg, stageGame.ID)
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

	for _, testCase := range cases {
		//nolint:paralleltest // subtests share one httptest server and live connections
		t.Run(testCase.name, func(t *testing.T) {
			buf, restore := testLogBuffer(t)
			defer restore()
			testCase.run()
			if !strings.Contains(buf.String(), testCase.wantCode) {
				t.Fatalf("log = %q, want error_code %s", buf.String(), testCase.wantCode)
			}
		})
	}
}
