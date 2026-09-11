package hub

import (
	"github.com/dasdy/hat-game/server/registry"

	"github.com/dasdy/hat-game/server/domain"
)

// gameEventTransport is the hub's outbound send surface for sequenced events. Broadcaster
// composes it rather than owning connection lifecycle (issue 88). Lock order: callers must not
// hold the registry lock while invoking broadcast/scopedBroadcast; the hub acquires its registry
// lock internally and never re-enters the registry from a fan-out (matching releaseSeat and
// sendSnapshot — hub lock only, then enqueue under sendMu).
type gameEventTransport interface {
	broadcast(gameID string, seq uint64, eventType string, payload any)
	scopedBroadcast(
		gameID string, seq uint64, eventType string, scope *registry.GameScope,
		build func(registry.RecipientView) any,
	)
	closeGameConnections(gameID string)
}

// Broadcaster fans domain game events out to connected clients. It knows about play boundaries,
// recap transitions, and scored Entry outcomes; the transport Hub owns sockets and pumps.
type Broadcaster struct {
	transport gameEventTransport
}

// NewBroadcaster returns a Broadcaster that sends through transport.
func NewBroadcaster(transport gameEventTransport) *Broadcaster {
	return &Broadcaster{transport: transport}
}

// GameEnded tells every client watching g that the Game is gone, then closes their connections.
// It is wired to Reaper.OnReap so reaping a Game pushes the terminal event. Uses the reaped
// Game's EventSeq high-water (no further mutation is possible).
func (b *Broadcaster) GameEnded(game domain.Game) {
	// Finished TTL reap is silent cleanup (issue 43): clients already saw the final board, so
	// skip gameEnded but still close Hub maps so they cannot outlive the Game.
	if game.Stage != domain.StageFinished {
		b.transport.broadcast(game.ID, game.EventSeq+1, eventGameEnded, nil)
	}
	b.transport.closeGameConnections(game.ID)
}

// HostChanged broadcasts a finalized Host hand-off (the grace window lapsed) to everyone watching
// the Game. It is wired to Reaper.OnHostChanged.
func (b *Broadcaster) HostChanged(change registry.HostChange) {
	b.transport.broadcast(change.GameID, change.Seq, eventHostChanged, registry.HostChangedWire{HostID: change.HostID})
}

// TurnRecap broadcasts a Turn entering recap to everyone watching the Game. The log with Entry
// text reaches the Describer alone (ADR 0010). Wired to ExpireTurns and GotIt/Penalty boundaries.
func (b *Broadcaster) TurnRecap(transition registry.RecapTransition) {
	scope := transition.Scope
	if scope.DescriberID() == "" {
		scope = registry.PlayScopeFor(transition.DescriberID)
	}
	// scopeEventPayload is the single authoritative gate: it strips the recap `log` for every
	// non-Describer recipient (ADR 0002/0010), so this fan-out carries the payload unchanged.
	b.transport.scopedBroadcast(
		transition.GameID, transition.Seq, eventTurnRecap, &scope,
		func(registry.RecipientView) any {
			return transition.Payload
		},
	)
}

// RecapConfirmed broadcasts the outcome of a confirmed (or timed-out) Turn recap.
func (b *Broadcaster) RecapConfirmed(transition registry.RecapConfirmTransition) {
	result := transition.Result
	switch result.Boundary {
	case domain.GotItFinished:
		b.transport.broadcast(transition.GameID, result.Seq, eventTurnRecapConfirmed, transition.Payload)
		b.finished(transition.GameID, result.FollowupSeq, result.Scores, result.Scoreboard, nil)
	case domain.GotItRoundEnded:
		// Carry the intermission fields on the confirm event itself (RecapConfirmPayload includes
		// round/roundScores/intermissionDeadline) so clients land on the scoreboard directly and
		// never flash the next Describer's awaitingStart handoff between the two events.
		b.transport.broadcast(transition.GameID, result.Seq, eventTurnRecapConfirmed, transition.Payload)
		b.roundEnded(
			transition.GameID, result.FollowupSeq, result.Round, result.Scores,
			result.RoundScores, result.IntermissionDeadline,
		)
	case domain.GotItRoundCarry, domain.GotItContinue, domain.GotItEnterRecap, domain.GotItTurnEnded:
		fallthrough
	default:
		// gotItRoundCarry lands here too: the single turnRecapConfirmed carries the new Round, its
		// zeroed subtotal, and the same unit's awaitingStart Turn (carryRemainingMs), so clients move
		// straight to the resume splash with no intermission and no rotation (issue 75, ADR 0016).
		b.transport.broadcast(transition.GameID, result.Seq, eventTurnRecapConfirmed, transition.Payload)
	}
}

// RoundStarted broadcasts the next Round the server clock auto-advanced (the intermission lapsed)
// to everyone watching the Game. The payload is Entry-free (the opening Turn awaits Start), so it
// fans out unscoped. It is wired to the turn clock (main.go).
func (b *Broadcaster) RoundStarted(transition registry.RoundTransition) {
	b.transport.broadcast(transition.GameID, transition.Seq, eventRoundStarted, transition.Payload)
}

// GotItScored fans out the outcome of a scored Entry to every client watching the Game.
func (b *Broadcaster) GotItScored(gameID, describerID string, result registry.GotItResult, scope registry.GameScope) {
	b.fanOutScoredEntry(gameID, describerID, eventEntryGuessed, result, scope)
}

// PenaltyScored fans out the outcome of a penalized Entry to every client watching the Game.
func (b *Broadcaster) PenaltyScored(gameID, describerID string, result registry.GotItResult, scope registry.GameScope) {
	b.fanOutScoredEntry(gameID, describerID, eventEntryPenalized, result, scope)
}

// DevFinished fans out the Finished stageChanged for dev jump/demo commands, carrying the
// scoreboard and (when present) the fun-stats payload (issues 79, 80).
func (b *Broadcaster) DevFinished(gameID string, result registry.DevFinishResult) {
	b.finished(gameID, result.Seq, result.Scores, result.Scoreboard, result.Stats)
}

// finished is the one Finished stageChanged, shared by the three paths that end a Game: a recap
// confirm, a live Got it that empties the final Hat, and the dev jump. They built it separately
// before, which is how the dev path came to carry stats the other two silently dropped.
func (b *Broadcaster) finished(
	gameID string, seq uint64, scores map[string]int, scoreboard *registry.ScoreboardWire, stats *registry.GameStatsWire,
) {
	b.transport.broadcast(gameID, seq, eventStageChanged, registry.FinishedStagePayload(scores, scoreboard, stats))
}

// roundEnded is the one roundEnded, shared by the recap-confirm and live Got it paths.
func (b *Broadcaster) roundEnded(
	gameID string, seq uint64, round int, scores map[string]int, roundScores []map[string]int, deadline int64,
) {
	b.transport.broadcast(gameID, seq, eventRoundEnded, registry.RoundEndedWire{
		Round:                round,
		Scores:               scores,
		RoundScores:          roundScores,
		IntermissionDeadline: deadline,
	})
}

func (b *Broadcaster) fanOutScoredEntry(
	gameID, describerID, continueEvent string, result registry.GotItResult, scope registry.GameScope,
) {
	switch result.Boundary {
	case domain.GotItEnterRecap:
		if scope.DescriberID() == "" {
			scope = registry.PlayScopeFor(describerID)
		}
		b.TurnRecap(registry.RecapTransition{
			GameID:      gameID,
			DescriberID: describerID,
			Scope:       scope,
			Payload:     gotItRecapPayload(result),
			Seq:         result.Seq,
		})
	case domain.GotItFinished:
		b.finished(gameID, result.Seq, result.Scores, result.Scoreboard, nil)
	case domain.GotItTurnEnded:
		b.transport.broadcast(gameID, result.Seq, eventTurnEnded, registry.TurnEndedWire{
			Reason:  domain.TurnEndHatExhausted,
			Scores:  result.Scores,
			HatSize: result.HatSize,
			Turn:    result.Turn,
		})
	case domain.GotItRoundEnded:
		b.roundEnded(gameID, result.Seq, result.Round, result.Scores, result.RoundScores, result.IntermissionDeadline)
	case domain.GotItContinue:
		if scope.DescriberID() == "" {
			scope = registry.PlayScopeFor(describerID)
		}
		b.transport.scopedBroadcast(gameID, result.Seq, continueEvent, &scope, func(view registry.RecipientView) any {
			return registry.TurnEventPayload(
				result.Turn, result.HatSize, result.Scores, result.TurnScore,
				result.NextEntry, result.GuessedText, result.CanvasGen, view,
			)
		})
	case domain.GotItRoundCarry:
		// Unreachable here: a Round carry-over is a recap-confirm boundary (confirmTurnClose), never a
		// live Got it / Penalty outcome — those enter recap (gotItEnterRecap) when the Hat empties.
	}
}

// gotItRecapPayload projects the recap a live Got it or Penalty entered. It is the same shape
// registry.buildTurnRecapPayload produces from a Game, reached from the other direction: this
// path has a GotItResult in hand rather than the Game. The Log rides unconditionally and
// ScopeEventPayload withholds it from non-Describers (ADR 0010).
func gotItRecapPayload(result registry.GotItResult) registry.TurnRecapWire {
	return registry.TurnRecapWire{
		Reason:         result.Reason,
		Turn:           result.Turn,
		Scores:         result.Scores,
		HatSize:        result.HatSize,
		TurnScore:      result.TurnScore,
		WordsReturning: result.WordsReturning,
		RecapDeadline:  result.RecapDeadline,
		Log:            result.Log,
	}
}
