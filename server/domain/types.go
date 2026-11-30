// Package domain is the pure game model: the Game aggregate, its stage/format/phase
// vocabulary, and the rules that move it — hat, rotation, scoring, recap, flow, canvas and
// telemetry. It is the bottom of the server's dependency chain (ADR 0013): nothing here
// imports transport, HTTP, logging or the store, so the rules can be read and tested without
// a Registry, a socket or a clock of their own.
//
// The file layout mirrors web/src/local/engine/ module for module (types, lifecycle, hat,
// rotation, scoring, recap, flow, telemetry), because the two rule engines are mirrored by hand
// and held together by the parity harness (issue 86). A rule that applies to both engines should
// be findable under the same name on both sides. roster.go and canvas.go have no TS counterpart:
// the Local game has no reconnect and folds its canvas into the command module.
//
// Lock contract: the Game aggregate is guarded by the store's single RWMutex (issue 09,
// registry/registry_mutate.go), which lives in the package above. Every method on Game and
// Player therefore requires that lock already held -- write for a mutator, at least read for
// an accessor. See the Game doc comment.
//
// types.go holds the declarations the rest of the package is written against: the Game
// aggregate, the five enums and their wire spellings, and the rejection type.
package domain

import (
	"errors"
	"time"
)

// Stage is the lifecycle stage of a Game. Stages are strict and advance in order
// (see CLAUDE.md): Configuration -> Submission -> Play -> Finished. The one way back is a
// Rematch, Finished -> Configuration (ADR 0020, Game.ResetForRematch).
type Stage int

const (
	StageConfiguration Stage = iota
	StageSubmission
	StagePlay
	StageFinished
)

// Wire strings for Stage values on the JSON/event stream.
const (
	stageConfiguration = "configuration"
	stageSubmission    = "submission"
	stagePlay          = "play"
	stageFinished      = "finished"
	stageUnknown       = "unknown"
)

func (s Stage) String() string {
	switch s {
	case StageConfiguration:
		return stageConfiguration
	case StageSubmission:
		return stageSubmission
	case StagePlay:
		return stagePlay
	case StageFinished:
		return stageFinished
	default:
		return stageUnknown
	}
}

// PlayFormat is how Players are grouped during Play (ADR 0008). The Host picks during
// Configuration; frozen when the roster locks.
type PlayFormat int

const (
	PlayFormatTeams PlayFormat = iota
	PlayFormatFreeForAll
)

const (
	playFormatTeams      = "teams"
	playFormatFreeForAll = "freeForAll"
	NotTeamsFormatCode   = "NOT_TEAMS_FORMAT"
	// InvalidCreditCode is returned when a Free-for-all "Got it" names no Guesser, names the
	// Describer, or names a Player who is not in the Game (issue 17).
	InvalidCreditCode = "INVALID_CREDIT"
)

func (f PlayFormat) String() string {
	switch f {
	case PlayFormatTeams:
		return playFormatTeams
	case PlayFormatFreeForAll:
		return playFormatFreeForAll
	default:
		return playFormatTeams
	}
}

func ParsePlayFormat(s string) (PlayFormat, error) {
	switch s {
	case playFormatTeams:
		return PlayFormatTeams, nil
	case playFormatFreeForAll:
		return PlayFormatFreeForAll, nil
	default:
		return 0, CommandError{Code: SettingsBoundsCode}
	}
}

// Round2Mode is the Host-configurable conveyance for Round 2 (issue 11): Charades (gestures
// only) or Drawing (default; skribbl-style shared canvas, ADR 0005). The zero value is Charades,
// so a new Game sets Drawing explicitly (Registry.Create). Round 2 is the only Round
// affected; Rounds 1 and 3 are always Alias. Frozen when the roster locks, like the other
// Game settings.
type Round2Mode int

const (
	Round2ModeCharades Round2Mode = iota
	Round2ModeDrawing
)

const (
	round2ModeCharades = "charades"
	round2ModeDrawing  = "drawing"

	// DrawingRound is the Round number the Drawing variant applies to (Round 2).
	DrawingRound = 2

	// TotalRounds is the number of Rounds in a Game (Alias → Charades/drawing → one-word Alias).
	TotalRounds = 3
)

func (m Round2Mode) String() string {
	switch m {
	case Round2ModeCharades:
		return round2ModeCharades
	case Round2ModeDrawing:
		return round2ModeDrawing
	default:
		return round2ModeCharades
	}
}

func ParseRound2Mode(s string) (Round2Mode, error) {
	switch s {
	case round2ModeCharades:
		return Round2ModeCharades, nil
	case round2ModeDrawing:
		return Round2ModeDrawing, nil
	default:
		return 0, CommandError{Code: SettingsBoundsCode}
	}
}

// PenaltyMode is the Host-configurable penalty ruleset (issue 69, ADR 0014, amends 0009):
// Easy (default) or Hard. In Easy the Describer's discard action deducts nothing and returns
// the Entry to the Hat immediately, redrawable this Turn — no Penalty hold, no draw
// restriction. Hard keeps ADR 0009: −1, Penalty hold until Turn close, then re-entry with draw
// restrictions. Frozen when the roster locks, like the other Game settings. PenaltyModeEasy is
// the iota zero value so a freshly created Game defaults to Easy.
type PenaltyMode int

const (
	PenaltyModeEasy PenaltyMode = iota
	PenaltyModeHard
)

const (
	penaltyModeEasy = "easy"
	penaltyModeHard = "hard"
)

func (m PenaltyMode) String() string {
	switch m {
	case PenaltyModeEasy:
		return penaltyModeEasy
	case PenaltyModeHard:
		return penaltyModeHard
	default:
		return penaltyModeEasy
	}
}

func ParsePenaltyMode(s string) (PenaltyMode, error) {
	switch s {
	case penaltyModeEasy:
		return PenaltyModeEasy, nil
	case penaltyModeHard:
		return PenaltyModeHard, nil
	default:
		return 0, CommandError{Code: SettingsBoundsCode}
	}
}

// Game is the in-memory, process-local state for a single game. There is no persistence
// (ADR 0001): a server restart drops every Game.
//
// Lock contract: this package declares no mutex. One RWMutex in the package above guards the
// games map and every Game's contents alike (issue 09, registry/registry_mutate.go), so *every*
// method on Game and Player requires that lock already held -- write for a mutator, at least read
// for an accessor. Callers reach them from inside mutateLocked, drawingMutate, or an RLock
// region, never through a *Game obtained from Registry.Get and read afterwards. The rule is
// stated here rather than repeated as a ...Locked suffix on ninety-odd methods, which would say
// the same thing ninety times and name a lock this package cannot see. Registry's own unexported
// helpers do carry the suffix: there, the distinction between "takes the lock" and "expects it"
// is real and per-method.
type Game struct {
	ID       string
	JoinCode string
	Stage    Stage

	// EventSeq is the per-Game sequenced event counter. It advances under Registry.mu at
	// mutation time so broadcast order cannot invert mutation order (ADR 0002). Snapshots and
	// stroke relays carry the current value without advancing it.
	EventSeq uint64
	// CanvasGen increments whenever the per-Entry drawing buffer is wiped (new Entry, timeout,
	// recap, or an explicit clear). Stroke relays and snapshots carry it so a delayed frame
	// after Got it / timeout cannot resurrect pixels, and a snapshot-plus-relay of the same
	// generation can ignore already-loaded stroke ids.
	CanvasGen uint64

	// Players is the lobby roster, in join order. A seat survives a dropped WebSocket: the
	// Player stays in the roster marked disconnected (identity, team, score held) and is
	// reclaimed by its rejoin token, or — for the Host — handed off once the grace window
	// expires (Disconnect, Join reclaim, SweepGrace).
	Players []*Player
	// Teams are the named groups Players join during Configuration. Frozen when the roster
	// locks (LockRoster). Used only in the Teams Play format.
	Teams []Team
	// PlayFormat is the Host-configurable lobby setting: Teams (default) or Free-for-all
	// (ADR 0008). Frozen when the roster locks.
	PlayFormat PlayFormat
	// Round2Mode is the Host-configurable conveyance for Round 2: Charades or Drawing (default)
	// (issue 11, ADR 0005). Frozen when the roster locks.
	Round2Mode Round2Mode
	// PenaltyMode is the Host-configurable penalty ruleset: Easy (default, zero value) or Hard
	// (issue 69, ADR 0014). Frozen when the roster locks. Read during Play by Registry.Penalty.
	PenaltyMode PenaltyMode
	// HostID is the ID of the Host Player (the creator, or the first to join), or "" when
	// no Player is present. The Host has lobby authority; the role passes to the next
	// connected Player only after the Host's grace window expires (SweepGrace).
	HostID string

	// CreatedAt drives the pre-play reaper (must reach Play within 15 minutes).
	CreatedAt time.Time
	// LastProgressAt drives the in-play no-progress reaper (5 minutes). It is set at
	// creation and bumped by every progress event via Registry.RecordProgress.
	LastProgressAt time.Time
	// FinishedAt is set when the Game enters Finished; it drives the post-finished reaper
	// (issue 43). Zero while the Game is not Finished.
	FinishedAt time.Time

	// TurnDurations is the timed window for one Turn once the Describer taps Start, one per
	// Round (issue 85): index 0 is Round 1. Set at creation from game parameters (default 60s
	// each) and tuned by the Host in the lobby until roster lock.
	TurnDurations TurnDurations
	// RecapDuration is the server-owned backstop for Turn recap confirmation (ADR 0010, issue 38).
	RecapDuration time.Duration
	// IntermissionDuration is the scoreboard pause between Rounds before the next Round
	// auto-advances. Set at creation from game parameters (default 8s).
	IntermissionDuration time.Duration
	// EntriesPerPlayer is how many Entries each Player may author during Submission (issue 08
	// makes this Host-configurable; default 5 here).
	EntriesPerPlayer int
	// Submissions holds author-private Entry drafts keyed by Player ID during Submission.
	Submissions map[string][]EntryDraft
	// Hat is the sealed, anonymized pool of Entries built when Play starts (partial seal).
	Hat []HatEntry

	// --- Play state (issue 05). Zero until StartPlay seals the Hat and sets up Round 1. ---

	// Round is the current Round number within Play (1..3): Alias, then Charades/drawing, then
	// one-word Alias. The Finished transition follows the final Round (issue 06).
	Round int
	// TeamOrder is the round-robin order of rotation-unit IDs, frozen at StartPlay from
	// rotationUnitIDs (Team IDs in Teams format, Player IDs in Free-for-all, ADR 0008).
	// The field name predates Free-for-all; see CONTEXT.md "Rotation unit".
	TeamOrder []string
	// ActiveTeamIdx points at the rotation unit in TeamOrder whose Turn is current.
	ActiveTeamIdx int
	// TeamTurns counts how many Turns each rotation unit has begun, keyed by unit ID. In
	// Teams format the key is a Team ID and drives Describer rotation within the Team.
	TeamTurns map[string]int
	// MemberOrder is each Team's frozen Describer rotation order (Team ID → member Player IDs),
	// shuffled once at StartPlay (issue 71, ADR 0015) and carried forward across Rounds. Teams
	// format only; empty in Free-for-all, where the rotation unit is itself the Describer.
	MemberOrder map[string][]string
	// Scores is each rotation unit's cumulative Score, keyed by unit ID (+1 per guessed Entry).
	Scores map[string]int
	// DescriberID is the Player describing the current Turn, chosen when the Turn becomes ready.
	// "" marks a held Turn (no member to describe) — the Turn waits (see CLAUDE.md).
	DescriberID string
	// Phase is the explicit Turn lifecycle phase (issue 39): awaitingStart → inProgress → recap.
	Phase TurnPhase
	// Deadline is the server-owned Turn deadline; clients only render the countdown to it (ADR
	// 0002). Meaningful only while Phase is inProgress.
	Deadline time.Time
	// CurrentEntry is the in-hand Entry, revealed to the Describer alone (hard invariant, ADR
	// 0002). nil before Start and between Turns.
	CurrentEntry *HatEntry
	// CarryRemaining is the leftover Turn time carried into the next Round when the active unit
	// empties the Hat mid-Turn (issue 75, ADR 0016): the same unit keeps describing under the new
	// Round's rules with only the time it had left. Captured (from Deadline − now) when a Turn
	// enters recap having emptied the Hat while the clock ran, and consumed by the next
	// startTurnProgress, which uses it as the deadline offset instead of the Round's full Turn
	// duration and then clears it. Zero outside a carry-over — a fresh Turn gets the full clock.
	CarryRemaining time.Duration

	// Strokes and LiveStroke are the per-Entry drawing canvas for a Round 2 Drawing Turn (ADR
	// 0005). Strokes holds the Describer's completed strokes for the in-hand Entry; LiveStroke is
	// the one being drawn. They are relayed live (not sequenced) and replayed from the snapshot on
	// reconnect, and are wiped whenever the in-hand Entry leaves play (Got it, timeout, Turn end).
	Strokes    []CanvasStroke
	LiveStroke *CanvasStroke
	// StrokePointTokens and StrokePointLastRefill implement the issue 12 flood-protection bucket.
	StrokePointTokens     float64
	StrokePointLastRefill time.Time

	// SealedEntries is the immutable pool sealed at StartPlay. Each Round refills the Hat from
	// it (the same Entries, same IDs) so Rounds replay the identical set (issue 06).
	SealedEntries []HatEntry
	// RoundScores holds each Round's per-Team subtotal, indexed by Round-1 (so RoundScores[0]
	// is Round 1). Cumulative Scores is the running total; this is the per-Round breakdown the
	// Finished scoreboard shows (issue 06).
	RoundScores []map[string]int
	// IntermissionUntil is the deadline of the between-Rounds scoreboard pause; the next Round
	// auto-advances once it lapses (server-owned, like the Turn clock). Zero outside an
	// intermission (issue 06).
	IntermissionUntil time.Time
	// PenaltyHold holds Entries penalized during the active Turn, outside the Hat until the Turn
	// closes (ADR 0009, issue 37).
	PenaltyHold []HatEntry

	// --- Turn recap (ADR 0010, issue 38). Active while Phase is recap; cleared on confirm. ---

	// TurnLog is the provisional per-Entry outcome list for the Turn being recapped.
	TurnLog []TurnLogEntry
	// RecapDeadline is the server-owned auto-confirm deadline during recap.
	RecapDeadline time.Time
	// RecapPendingBoundary is what happens after recap confirm (rotation, intermission, or finish).
	RecapPendingBoundary GotItBoundary
	// ScoresAtTurnStart and RoundScoresAtTurnStart snapshot cumulative state at StartTurn for
	// score recompute on confirm.
	ScoresAtTurnStart      map[string]int
	RoundScoresAtTurnStart map[string]int
	// RecapReason labels why recap started ("timeout" or "hatEmpty") for the client UI.
	RecapReason string

	// --- Fun-stats telemetry (issues 79, 80). Server-owned, in-memory only (ADR 0001). ---

	// DrawnAt is when the current in-hand Entry was drawn (server clock, ADR 0002), used to measure
	// its in-hand interval at the outcome. Zero between draws. Transient — not on the wire.
	DrawnAt time.Time
	// telemetry holds fun-stats accumulators (issues 79, 80); rule-engine code interacts through
	// hook methods only — see telemetry.go.
	telemetry gameTelemetry
}

// EntryDraft is an author-private Entry before the Hat is sealed.
type EntryDraft struct {
	ID   string
	Text string
}

// HatEntry is an anonymized Entry in the Hat — authorship is never exposed on the wire.
// A hard-mode Penalty only holds an Entry out of the Hat for the current Turn (Penalty hold);
// on Turn close it re-enters unrestricted (ADR 0018), so there is no per-Entry draw restriction.
type HatEntry struct {
	ID   string
	Text string
}

// TurnPhase is the explicit Turn lifecycle within Play (issue 39).
type TurnPhase int

const (
	PhaseAwaitingStart TurnPhase = iota
	PhaseInProgress
	PhaseRecap
)

const (
	TurnPhaseAwaitingStart = "awaitingStart"
	turnPhaseInProgress    = "inProgress"
	turnPhaseRecap         = "recap"

	TurnOutcomeGot     = "got"
	TurnOutcomePenalty = "penalty"
	TurnOutcomeMissed  = "missed"
	// TurnOutcomeNeutral (issue 67): a recap correction meaning no result — 0 Score, 0 Penalty;
	// the Entry re-enters the Hat with no draw restriction (ADR 0010, cross-ref ADR 0009).
	TurnOutcomeNeutral = "neutral"

	RecapReasonTimeout  = "timeout"
	RecapReasonHatEmpty = "hatEmpty"

	// TurnEndHatExhausted: the Hat has no drawable Entries and only Penalty hold remains; the
	// Turn ends immediately (leftover time discarded) and held Entries re-enter the Hat.
	TurnEndHatExhausted = "hatExhausted"
)

func (p TurnPhase) String() string {
	switch p {
	case PhaseAwaitingStart:
		return TurnPhaseAwaitingStart
	case PhaseInProgress:
		return turnPhaseInProgress
	case PhaseRecap:
		return turnPhaseRecap
	default:
		return TurnPhaseAwaitingStart
	}
}

// TurnLogEntry is one row in the Turn recap log. Text is Describer-only on the wire (ADR 0002).
type TurnLogEntry struct {
	EntryID   string
	Text      string
	Outcome   string
	GuesserID string
	// InHandMs is the interval (server-owned, ADR 0002) the Entry spent in the Describer's hand
	// on this draw — from drawEntry to this outcome (Got it / Penalty / timer expiry). Server-
	// internal fun-stats telemetry (issues 79, 80); it is NEVER put on the wire (turnLogWire maps
	// fields explicitly to keep it off) and never logged.
	InHandMs int64
	// RemainingMs is the Turn clock left (Deadline − now) at a LIVE Got it, for the Clutch award
	// (issue 85). Only got rows recorded during play carry a positive value; a recap-credited
	// missed→got row keeps 0. Server-internal like InHandMs — NEVER wired or logged.
	RemainingMs int64
}

// Team is a named group of Players that takes turns and accumulates a score (CONTEXT.md).
type Team struct {
	ID   string
	Name string
}

// Player is a participant identified by a nickname (CONTEXT.md). RejoinToken is issued on join,
// stored client-side, and presented to reclaim the seat after a drop. Connected is false while
// the seat is held without a live WebSocket; DisconnectedAt timestamps the drop and is only
// meaningful while !Connected (it drives the Host grace window in SweepGrace).
type Player struct {
	ID          string
	Nickname    string
	RejoinToken string
	// ClientKey is a per-browser identifier the client mints and stores synchronously before its
	// first join (issue 19). It dedupes the first-join race: two tabs opening the same game before
	// either holds a RejoinToken both present the same ClientKey, so the second join reclaims the
	// first's seat instead of minting a second roster seat. Empty for seats added on a shared
	// device (those reclaim by RejoinToken, never by a fresh join).
	ClientKey      string
	TeamID         string // "" until the Player picks or is assigned a Team
	Connected      bool
	DisconnectedAt time.Time
	// SeatEpoch increments on every join/reclaim of this seat. The hub stamps the epoch on the
	// connection that claimed it; play commands re-check it under the registry lock so an
	// already-dispatched old tab cannot act after supersession.
	SeatEpoch uint64
}

// CommandError is a domain rejection carrying a stable, language-neutral wire code (ADR 0004).
// The client maps the code to a localized message; the server never sends prose.
type CommandError struct {
	Code string
}

func (e CommandError) Error() string { return e.Code }

// ErrorCode reports the stable wire code (ADR 0004) carried by err, if any. It keeps the
// errors.AsType boilerplate out of the seven transport sites that only want the code.
//
// CommandError itself is exported, because the packages above construct it too. Note what that
// costs: the ADR 0004 scanner locates emission sites by matching the literal text
// `CommandError{Code:` (protocol_contract_scan.go), so renaming this type without updating that
// pattern would quietly shrink testdata/error_codes.json rather than fail.
// TestScanEmittedWireErrorCodesWalksSubpackages is the guard.
func ErrorCode(err error) (string, bool) {
	cmdErr, ok := errors.AsType[CommandError](err)
	if !ok {
		return "", false
	}
	return cmdErr.Code, true
}
