package hub

import (
	"encoding/json"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

func TestRecipientPlayerID(t *testing.T) {
	t.Parallel()
	conn := &wsConn{playerID: "p1"}
	if got := conn.recipientPlayerID(); got != "p1" {
		t.Fatalf("recipientPlayerID() = %q, want p1", got)
	}
	conn.activePlayerID = "p2"
	if got := conn.recipientPlayerID(); got != "p2" {
		t.Fatalf("recipientPlayerID() with active = %q, want p2", got)
	}
}

func TestSeatedPlayers(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	if got := conn.seatedPlayers(); got != nil {
		t.Fatalf("empty conn seatedPlayers = %v, want nil", got)
	}
	conn.seatPlayer("a")
	conn.seatPlayer("b")
	got := conn.seatedPlayers()
	if len(got) != 2 || got[0] != "a" || got[1] != "b" {
		t.Fatalf("seatedPlayers = %v, want [a b]", got)
	}
}

func TestMayExecuteHostCommand(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("host")
	if !mayExecuteHostCommand(conn, "host") {
		t.Fatal("expected host seat on client to allow Host commands")
	}
	if mayExecuteHostCommand(conn, "other") {
		t.Fatal("expected non-host id to be rejected")
	}
	conn.activePlayerID = "guest"
	if !mayExecuteHostCommand(conn, "host") {
		t.Fatal("expected Host commands while guest is Active when Host is seated (ADR 0007)")
	}
	// Guard branch: a nil connection or an empty Host id is never authorized.
	if mayExecuteHostCommand(nil, "host") {
		t.Fatal("expected nil conn to be rejected")
	}
	if mayExecuteHostCommand(conn, "") {
		t.Fatal("expected empty hostID to be rejected")
	}
}

func TestMayExecuteAsPlayer(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("alice")
	conn.seatPlayer("bob")
	conn.activePlayerID = "bob"
	if !mayExecuteAsPlayer(conn, "bob") {
		t.Fatal("expected Active Player to act as self")
	}
	if mayExecuteAsPlayer(conn, "alice") {
		t.Fatal("expected non-Active seated Player to be rejected")
	}
	// Guard branch: a nil connection or an empty Player id is never authorized.
	if mayExecuteAsPlayer(nil, "bob") {
		t.Fatal("expected nil conn to be rejected")
	}
	if mayExecuteAsPlayer(conn, "") {
		t.Fatal("expected empty playerID to be rejected")
	}
}

func TestSeatPlayerDoesNotDuplicateIDs(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("alice")
	conn.seatPlayer("alice")
	got := conn.seatedPlayers()
	if len(got) != 1 || got[0] != "alice" {
		t.Fatalf("seatedPlayers = %v, want [alice]", got)
	}
}

// The event vocabulary lives with the transport, so the gate's coverage of every scoped
// event is asserted here rather than in the registry's own scoping tests.

var unauthorizedRecipients = []registry.RecipientView{
	{RecipientPlayerID: "g1", Perspective: registry.PerspectiveGuesser},
	{RecipientPlayerID: "w1", Perspective: registry.PerspectiveWatcher},
	{RecipientPlayerID: "", Perspective: registry.PerspectiveWatcher},
}

// wireKeys scopes a payload and reports the top-level keys the client actually receives, by
// marshalling it the way writePump does. Asserting on the JSON rather than on the Go value is
// what makes this test catch a missing `omitempty` as well as a missing strip: a field the gate
// cleared but that still serializes its key has still changed the wire contract, and a
// non-pointer secret would ship its zero value rather than disappearing.
func wireKeys(
	t *testing.T, payload any, scope *registry.GameScope, view registry.RecipientView,
) map[string]json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(registry.ScopeEventPayload(payload, scope, view))
	if err != nil {
		t.Fatalf("marshal scoped payload: %v", err)
	}
	var keys map[string]json.RawMessage
	if err := json.Unmarshal(raw, &keys); err != nil {
		t.Fatalf("unmarshal scoped payload %s: %v", raw, err)
	}
	return keys
}

// assertNoSecretLeak runs a scoped event payload through the gate for every unauthorized
// recipient and fails if any of them receives an entry or log key on the wire.
func assertNoSecretLeak(t *testing.T, event string, scope *registry.GameScope, payload any) {
	t.Helper()
	for _, view := range unauthorizedRecipients {
		scoped := wireKeys(t, payload, scope, view)
		for _, secret := range []string{"entry", "log"} {
			if _, leaked := scoped[secret]; leaked {
				t.Fatalf("%s: recipient %+v leaked %q: %+v", event, view, secret, scoped)
			}
		}
	}
}

// TestScopeEventPayloadIsSingleGateForScopedEvents exercises registry.ScopeEventPayload as the single
// authoritative per-recipient filter (issue 60): every scoped event that carries a top-level
// secret is fed through the gate with the secret included, and no non-author / non-Describer
// recipient may ever receive `entry` (Entry text) or `log` (ADR 0002/0012, 0010). The authorized
// recipient keeps the secret, so the wire contract per perspective is unchanged. (The nested
// turn.Entry overlay on turnStarted/entryGuessed is scoped at construction in
// registry.TurnEventPayload, covered by the ws_play tests, not by this top-level gate.)
func TestScopeEventPayloadIsSingleGateForScopedEvents(t *testing.T) {
	t.Parallel()
	const describer = "d1"
	submissionScopeValue := registry.NewGameScope(domain.StageSubmission, "", domain.PlayFormatTeams, "", nil)
	submissionScope := &submissionScopeValue
	playScopeValue := registry.NewGameScope(domain.StagePlay, describer, domain.PlayFormatFreeForAll, "", nil)
	playScope := &playScopeValue

	entryEvent := registry.EntryProgressWire{
		PlayerID: "author",
		Entry:    &registry.EntryWire{ID: "e1", Text: "secret"},
	}
	logEvent := registry.TurnRecapWire{
		Log: []registry.TurnLogEntryWire{{EntryID: "e1", Outcome: "guessed", Text: "secret"}},
	}

	cases := []struct {
		event      string
		scope      *registry.GameScope
		payload    any
		secret     string                 // the key the authorized recipient keeps
		authorized registry.RecipientView // the sole recipient allowed to receive the secret
	}{
		{eventEntrySubmitted, submissionScope, entryEvent, "entry",
			registry.RecipientView{RecipientPlayerID: "author", Perspective: registry.PerspectiveAuthor}},
		{eventEntryEdited, submissionScope, entryEvent, "entry",
			registry.RecipientView{RecipientPlayerID: "author", Perspective: registry.PerspectiveAuthor}},
		{eventTurnRecap, playScope, logEvent, "log",
			registry.RecipientView{RecipientPlayerID: describer, Perspective: registry.PerspectiveDescriber}},
		{eventTurnRecapRevised, playScope, logEvent, "log",
			registry.RecipientView{RecipientPlayerID: describer, Perspective: registry.PerspectiveDescriber}},
	}
	for _, testCase := range cases {
		t.Run(testCase.event, func(t *testing.T) {
			t.Parallel()
			// The intended recipient keeps the secret: no over-stripping, wire contract intact.
			kept := wireKeys(t, testCase.payload, testCase.scope, testCase.authorized)
			if _, ok := kept[testCase.secret]; !ok {
				t.Fatalf("%s: authorized recipient lost %q: %+v", testCase.event, testCase.secret, kept)
			}
			assertNoSecretLeak(t, testCase.event, testCase.scope, testCase.payload)
		})
	}
}
