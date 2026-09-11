package registry

import (
	"crypto/rand"
)

const (
	joinCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // no easily-confused I/O/0/1
	joinCodeLength   = 6
	idAlphabet       = "abcdefghijklmnopqrstuvwxyz0123456789"
	idLength         = 12
	rejoinTokenLen   = 32
)

// newJoinCode returns a short, human-shareable join code.
func newJoinCode() string {
	return randString(joinCodeAlphabet, joinCodeLength)
}

// newID returns an opaque, hard-to-guess game identifier.
func newID() string {
	return randString(idAlphabet, idLength)
}

// newPlayerID returns an opaque identifier for a Player within a Game. It shares the game-ID
// generator so the two never drift in entropy or alphabet.
func newPlayerID() string {
	return newID()
}

// newTeamID returns an opaque identifier for a Team within a Game.
func newTeamID() string {
	return newID()
}

// newEntryID returns an opaque identifier for an Entry within a Game.
func newEntryID() string {
	return newID()
}

// newRejoinToken returns a long, secret token a client stores to reclaim its seat. The token
// is issued in this slice and honored in issue 02.
func newRejoinToken() string {
	return randString(idAlphabet, rejoinTokenLen)
}

func randString(alphabet string, n int) string {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		// crypto/rand should never fail; if it does there is nothing sensible to recover to.
		panic(err)
	}
	for i := range buf {
		buf[i] = alphabet[int(buf[i])%len(alphabet)]
	}
	return string(buf)
}
