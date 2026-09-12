package hub

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

func TestWSSnapshotIncludesTeams(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	conn := dialGame(t, srv, game.ID)
	payload := payloadMap(t, expect(t, conn, eventSnapshot))
	teams, isArray := payload["teams"].([]any)
	if !isArray || len(teams) != 2 {
		t.Fatalf("snapshot teams = %v, want 2 teams", payload["teams"])
	}
	if payload["hostId"] != "" {
		t.Fatalf("snapshot hostId = %v, want empty before join", payload["hostId"])
	}
}

func TestWSPickTeamBroadcast(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, guest, eventPlayerJoined)
	expect(t, host, eventPlayerJoined)

	teamID := game.Teams[0].ID
	sendCommand(t, guest, "pickTeam", teamIDCmd{TeamID: teamID})
	changed := payloadMap(t, expect(t, host, eventPlayerTeamChanged))
	if changed["playerId"] != guestID || changed["teamId"] != teamID {
		t.Fatalf("playerTeamChanged = %v, want player %v team %v", changed, guestID, teamID)
	}
}

func TestWSTeamRenameAddRemove(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	teamID := game.Teams[0].ID
	sendCommand(t, host, "renameTeam", renameTeamCmd{TeamID: teamID, Name: testutil.RenamedTeamName})
	renamed := payloadMap(t, expect(t, host, eventTeamRenamed))
	if renamed["teamId"] != teamID || renamed["name"] != testutil.RenamedTeamName {
		t.Fatalf("teamRenamed = %v, want team %s name %s", renamed, teamID, testutil.RenamedTeamName)
	}

	sendCommand(t, host, "addTeam", addTeamCmd{Name: "Greens"})
	added := payloadMap(t, expect(t, host, eventTeamAdded))
	team := asObject(t, added["team"])
	newTeamID := asString(t, team["id"])
	if asString(t, team["name"]) != "Greens" {
		t.Fatalf("added team name = %v, want Greens", team["name"])
	}

	sendCommand(t, host, "removeTeam", removeTeamCmd{TeamID: newTeamID})
	removed := payloadMap(t, expect(t, host, eventTeamRemoved))
	if removed["teamId"] != newTeamID {
		t.Fatalf("teamRemoved = %v, want %s", removed, newTeamID)
	}
}

func TestWSAssignTeamRequiresHostOrSeatedPlayer(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	hostID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, guest, eventPlayerJoined)
	expect(t, host, eventPlayerJoined)

	sendCommand(t, guest, "assignTeam", assignTeamCmd{PlayerID: hostID, TeamID: game.Teams[0].ID})
	if payload := payloadMap(t, expect(t, guest, eventError)); payload["code"] != "NOT_YOUR_PLAYER" {
		t.Fatalf("error code = %v, want NOT_YOUR_PLAYER", payload["code"])
	}

	sendCommand(t, guest, "addPlayer", addPlayerCmd{Nickname: "Iris"})
	irisID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, guest, eventPlayerJoined)

	sendCommand(t, guest, "assignTeam", assignTeamCmd{PlayerID: irisID, TeamID: game.Teams[1].ID})
	expect(t, guest, eventPlayerTeamChanged)
	if reg.Get(game.ID).PlayerByID(irisID).TeamID != game.Teams[1].ID {
		t.Fatalf("Iris should be seated on guest's team")
	}

	sendCommand(t, guest, "assignTeam", assignTeamCmd{PlayerID: guestID, TeamID: game.Teams[0].ID})
	expect(t, guest, eventPlayerTeamChanged)
	if reg.Get(game.ID).PlayerByID(guestID).TeamID != game.Teams[0].ID {
		t.Fatalf("guest should pick their own team via assignTeam on a seated seat")
	}
	_ = hostID
}

func TestWSLockRosterAdvancesStage(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	_, thirdID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest)

	stored := reg.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamA},
		{PlayerID: thirdID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
		expect(t, guest, eventPlayerTeamChanged)
	}

	sendCommand(t, host, "lockRoster", struct{}{})
	changed := payloadMap(t, expect(t, host, eventStageChanged))
	if changed["stage"] != domain.StageSubmission.String() {
		t.Fatalf("stageChanged = %v, want %s", changed, domain.StageSubmission)
	}
	// The Entry quota rides the stage delta so clients never flash a 0-entry writer view while
	// they wait for the follow-up snapshot.
	if quota, ok := changed["entriesPerPlayer"].(float64); !ok || int(quota) != domain.DefaultEntriesPerPlayer {
		t.Fatalf("stageChanged entriesPerPlayer = %v, want %d", changed["entriesPerPlayer"], domain.DefaultEntriesPerPlayer)
	}
	expect(t, guest, eventStageChanged)
}

func TestWSTurnStartedScopesEntryToDescriber(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	other, otherID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest, other)

	stored := reg.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	// hostID + guestID describe-team A so the Describer (host) and a guesser (guest) share a Team;
	// otherID/fourthID watch from Team B.
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamA},
		{PlayerID: otherID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
		expect(t, guest, eventPlayerTeamChanged)
		expect(t, other, eventPlayerTeamChanged)
	}

	// Lock the roster into Submission, then seed one Entry and start Play; everyone drains each
	// stage delta in turn.
	sendCommand(t, host, "lockRoster", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)
	expect(t, other, eventStageChanged)

	sendCommand(t, host, "submitEntry", submitEntryCmd{Text: "Marie Curie"})
	expect(t, host, eventEntrySubmitted)
	expect(t, guest, eventEntrySubmitted)
	expect(t, other, eventEntrySubmitted)
	sendCommand(t, host, "startPlay", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)
	expect(t, other, eventStageChanged)

	// The host is the opening Describer; tapping Start reveals the Entry to the host alone.
	sendCommand(t, host, "startTurn", struct{}{})
	describerTurn := asObject(t, payloadMap(t, expect(t, host, eventTurnStarted))["turn"])
	if describerTurn["entry"] == nil {
		t.Fatalf("describer turnStarted missing the Entry: %v", describerTurn)
	}
	entry := asObject(t, describerTurn["entry"])
	if entry["text"] != "Marie Curie" {
		t.Fatalf("describer Entry text = %v, want Marie Curie", entry["text"])
	}

	// The guesser and watcher must receive the Turn without the Entry — the hard invariant.
	for _, observer := range []*websocket.Conn{guest, other} {
		turn := asObject(t, payloadMap(t, expect(t, observer, eventTurnStarted))["turn"])
		if _, leaked := turn["entry"]; leaked {
			t.Fatalf("Entry leaked to a non-describer: %v", turn)
		}
	}
}

// reachSubmissionWS joins four players over WS, assigns them to two teams, locks the roster into
// Submission, and returns the host plus two observing sockets (fourth is left disconnected).
func reachSubmissionWS(
	t *testing.T, srv *httptest.Server, reg *registry.Registry,
) (*websocket.Conn, *websocket.Conn, *websocket.Conn) {
	t.Helper()
	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	other, otherID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest, other)

	stored := reg.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamA},
		{PlayerID: otherID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
		expect(t, guest, eventPlayerTeamChanged)
		expect(t, other, eventPlayerTeamChanged)
	}

	sendCommand(t, host, "lockRoster", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)
	expect(t, other, eventStageChanged)
	return host, guest, other
}

func TestWSEditAndRemoveEntryScopeAndFanOut(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	host, guest, other := reachSubmissionWS(t, srv, reg)

	// The host authors an Entry; the id it returns is the handle for edit/remove.
	sendCommand(t, host, "submitEntry", submitEntryCmd{Text: "typo word"})
	submitted := payloadMap(t, expect(t, host, eventEntrySubmitted))
	expect(t, guest, eventEntrySubmitted)
	expect(t, other, eventEntrySubmitted)
	entryID, _ := asObject(t, submitted["entry"])["id"].(string)
	if entryID == "" {
		t.Fatalf("entrySubmitted missing entry id: %v", submitted)
	}

	// Edit: the author sees the corrected text; the others get the event without the secret.
	const corrected = "corrected word"
	sendCommand(t, host, "editEntry", editEntryCmd{ID: entryID, Text: corrected})
	edited := payloadMap(t, expect(t, host, eventEntryEdited))
	if got := asObject(t, edited["entry"])["text"]; got != corrected {
		t.Fatalf("author entryEdited text = %v, want %q", got, corrected)
	}
	for _, observer := range []*websocket.Conn{guest, other} {
		p := payloadMap(t, expect(t, observer, eventEntryEdited))
		if _, leaked := p["entry"]; leaked {
			t.Fatalf("edited Entry leaked to a non-author: %v", p)
		}
	}

	// Remove: fans out to everyone with the opaque id + recomputed progress, no secret text.
	sendCommand(t, host, "removeEntry", removeEntryCmd{ID: entryID})
	removed := payloadMap(t, expect(t, host, eventEntryRemoved))
	if removed["id"] != entryID {
		t.Fatalf("entryRemoved id = %v, want %v", removed["id"], entryID)
	}
	if got, _ := removed["count"].(float64); got != 0 {
		t.Fatalf("entryRemoved count = %v, want 0", removed["count"])
	}
	for _, observer := range []*websocket.Conn{guest, other} {
		p := payloadMap(t, expect(t, observer, eventEntryRemoved))
		if p["id"] != entryID {
			t.Fatalf("non-author entryRemoved id = %v, want %v", p["id"], entryID)
		}
	}
}

func assertWSFinishedScoreboard(t *testing.T, finished map[string]any) {
	t.Helper()
	if finished["stage"] != domain.StageFinished.String() {
		t.Fatalf("final stageChanged stage = %v, want finished", finished["stage"])
	}
	board := asObject(t, finished["scoreboard"])
	winners, ok := board["winners"].([]any)
	if !ok || len(winners) == 0 {
		t.Fatalf("scoreboard winners = %v, want at least one", board["winners"])
	}
	perRound, ok := board["perRound"].([]any)
	if !ok || len(perRound) != domain.TotalRounds {
		t.Fatalf("scoreboard perRound = %v, want %d Rounds", board["perRound"], domain.TotalRounds)
	}
}

func TestWSTurnEndedOnClockSweep(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	gameID, players, _, _ := testutil.ReachPlay(t, reg, "Marie Curie")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	conn := dialGame(t, srv, gameID)
	expect(t, conn, eventSnapshot)

	expireTurnsInto(reg, hub, now.Add(domain.DefaultTurnDuration+time.Second))

	recap := payloadMap(t, expect(t, conn, eventTurnRecap))
	if recap["reason"] != domain.RecapReasonTimeout {
		t.Fatalf("turnRecap reason = %v, want %q", recap["reason"], domain.RecapReasonTimeout)
	}
	turn := asObject(t, recap["turn"])
	if _, leaked := turn["entry"]; leaked {
		t.Fatal("turnRecap leaked Entry text to a late joiner")
	}
	if _, leaked := recap["log"]; leaked {
		t.Fatal("turnRecap leaked log to a non-describer joiner")
	}
}

func TestWSPlaysThroughRoundsToFinished(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachPlayWS(t, srv, reg)

	// Each Round is emptied mid-Turn, so the same Describer carries their leftover time into the
	// next Round with no intermission (issue 75, ADR 0016): Rounds 1–2 carry over, Round 3 finishes.
	for round := 1; round <= 2; round++ {
		confirmed := wsGuessActiveTurn(t, reg, gameID, conns, all)
		assertWSRoundCarry(t, round+1, confirmed)
	}

	// Round 3: the final Entry ends the Game with no trailing intermission.
	wsGuessActiveTurn(t, reg, gameID, conns, all)
	assertWSFinishedScoreboard(t, drainAll(t, eventStageChanged, all...))
}

func TestWSStartNextRoundAfterIntermission(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	gameID, _, all := reachPlayWS(t, srv, reg)
	// Play-through tests empty the Hat mid-Turn and carry leftover time, so they never open an
	// intermission or send startNextRound.
	res := testutil.ReachRoundIntermission(t, reg, gameID, "", now)
	if res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}

	sendCommand(t, all[0], "startNextRound", struct{}{})
	started := drainAll(t, eventRoundStarted, all...)
	if got, _ := started["round"].(float64); int(got) != 2 {
		t.Fatalf("roundStarted round = %v, want 2", started["round"])
	}
	if stored := reg.Get(gameID); stored.Round != 2 {
		t.Fatalf("registry round = %d, want 2", stored.Round)
	}
}

func TestWSRoundCarryOverContinuesSameDescriber(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachPlayWS(t, srv, reg)
	describerID := reg.Get(gameID).DescriberID

	// Emptying the Hat mid-Turn carries over: the same Describer keeps the Turn into Round 2 with
	// leftover time, no intermission (issue 75, ADR 0016).
	confirmed := wsGuessActiveTurn(t, reg, gameID, conns, all)
	assertWSRoundCarry(t, 2, confirmed)
	if reg.Get(gameID).DescriberID != describerID {
		t.Fatalf("carry-over changed the Describer over the wire")
	}

	// A reconnect snapshot reflects Round 2, no intermission, and the carried leftover time.
	sendCommand(t, all[0], "requestSnapshot", struct{}{})
	snap := payloadMap(t, expect(t, all[0], eventSnapshot))
	if deadline, _ := snap["intermissionDeadline"].(float64); deadline != 0 {
		t.Fatalf("snapshot intermissionDeadline = %v, want 0", snap["intermissionDeadline"])
	}
	if round, _ := snap["round"].(float64); int(round) != 2 {
		t.Fatalf("snapshot round = %v, want 2", snap["round"])
	}
	turn := asObject(t, snap["turn"])
	if turn["carryRemainingMs"] == nil {
		t.Fatalf("carry-over snapshot turn missing carryRemainingMs: %v", turn)
	}

	// The Describer resumes the carried Turn; the clock runs only the leftover time.
	sendCommand(t, all[0], "startTurn", struct{}{})
	started := asObject(t, drainAll(t, eventTurnStarted, all[0])["turn"])
	if started["carryRemainingMs"] != nil {
		t.Fatalf("resumed Turn still advertises carryRemainingMs: %v", started)
	}
	if started["deadline"] == nil {
		t.Fatalf("resumed Turn missing running deadline: %v", started)
	}
}

// TestWSPlayCommandRejectionsMapDomainCodes pins that the play-command handlers translate domain
// rejections to wire error codes for the sender alone: a non-Describer penalty maps NOT_DESCRIBER,
// and recap commands sent outside recap map NOT_IN_RECAP. These cover the error paths in
// handlePenalty, handleConfirmTurnRecap, and handleReviseTurnOutcome (issue 55).
func TestWSPlayCommandRejectionsMapDomainCodes(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachPlayWS(t, srv, reg)
	describerID := reg.Get(gameID).DescriberID
	describer := conns[describerID]
	var guest *websocket.Conn
	for id, conn := range conns {
		if id != describerID {
			guest = conn
			break
		}
	}
	if guest == nil {
		t.Fatal("expected a non-describer connection")
	}

	// Start the Turn so the in-hand Entry exists; the rejections below are about actor and phase,
	// not an inactive Turn.
	sendCommand(t, describer, "startTurn", struct{}{})
	drainAll(t, eventTurnStarted, all...)

	// A non-Describer penalty is rejected before any scoring (handlePenalty error path).
	sendCommand(t, guest, "penalty", struct{}{})
	if code := payloadMap(t, expect(t, guest, eventError))["code"]; code != "NOT_DESCRIBER" {
		t.Fatalf("penalty by non-describer error code = %v, want NOT_DESCRIBER", code)
	}

	// Recap commands during an in-progress Turn are out of phase (handleConfirmTurnRecap /
	// handleReviseTurnOutcome error paths).
	sendCommand(t, describer, "confirmTurnRecap", struct{}{})
	if code := payloadMap(t, expect(t, describer, eventError))["code"]; code != "NOT_IN_RECAP" {
		t.Fatalf("confirmTurnRecap outside recap error code = %v, want NOT_IN_RECAP", code)
	}
	sendCommand(t, describer, "reviseTurnOutcome", reviseTurnOutcomeCmd{})
	if code := payloadMap(t, expect(t, describer, eventError))["code"]; code != "NOT_IN_RECAP" {
		t.Fatalf("reviseTurnOutcome outside recap error code = %v, want NOT_IN_RECAP", code)
	}

	// No rejection mutated the live Turn.
	if stored := reg.Get(gameID); stored.Phase != domain.PhaseInProgress {
		t.Fatalf("Turn phase = %v, want still in progress after rejected commands", stored.Phase)
	}
}
