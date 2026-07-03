# 60 — Single source of truth for Secret Entry / log scoping

## Context

The Secret Entry text invariant (Describer text never broadcast or logged — ADR 0002/0012) is
correctly enforced today; review verified it holds in snapshots and events. However the
per-recipient stripping is applied in **two** layers: handlers strip fields in their build
closures (e.g. `server/ws_handlers_play.go` ~195-208 and `server/hub.go` ~86-93) and
`scopeEventPayload` (`server/scoping.go:149-176`) reapplies the same filtering by `Perspective`.

## Problem

The duplication is currently safe (idempotent deletes on cloned maps) but is a latent foot-gun:
a future change to one layer and not the other could leak Describer-only fields (`log`, entry
`text`) to Guessers/Watchers — a violation of a core invariant. Defense-in-depth is fine, but the
authoritative filter should be unambiguous and tested as the single gate.

## Acceptance criteria

- [x] `scopeEventPayload` is the single authoritative per-recipient filter for scoped fields
- [x] Handler-level ad-hoc field deletes are removed or reduced to a clearly-labeled redundant
      safety net (with a comment stating `scopeEventPayload` is authoritative)
- [x] A test asserts that for every scoped event, a non-author/non-Describer recipient never
      receives `text`/`log`, exercising the single gate
- [x] No change to what each perspective receives on the wire (protocol contract test stays green)

## Blocked by

- None

## Notes

- Do not weaken the invariant; this is a consolidation, not a relaxation.
- Relates to backend layering work ([51](done/51-backend-layering-and-robustness.md)).
