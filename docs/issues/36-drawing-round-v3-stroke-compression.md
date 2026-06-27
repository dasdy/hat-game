# 36 — Drawing round v3 (stroke compression)

## What to build

Follow-up for the Drawing round (issues 11 and 12). Issue 11 ships full-fidelity stroke
relay; issue 12 adds canvas tools and **reactive** server-side flood protection (rate cap;
drop or coalesce excess under abuse). This slice reduces **legitimate** stroke traffic
proactively — complementary to v2 throttling, not a substitute for it.

Today the Describer client caps pointer samples to one per animation frame (~60 Hz) in
`useDrawingSurface`, but each sample still becomes its own WebSocket `strokePoints` frame.
A 30-second scribble can mean ~1,800 outbound messages plus fan-out to every watcher, and
the server per-Entry buffer stores every sample verbatim. The protocol already supports
batched points (`strokePoints` carries a `points` array); that capability is unused.

Reduce stroke-channel bandwidth and server buffer size while keeping the canvas visually
indistinguishable at game resolution. Compression is **lossy but bounded** — acceptable
for a party-game sketch pad, not for archival vector art.

**In scope (layered; implement what gives the best ratio for least complexity):**

| Technique | Notes |
| --------- | ----- |
| Outbound batching | Accumulate points over a short window (e.g. one rAF tick or ~33–50 ms) and send one `strokePoints` message per batch instead of one per sample |
| Redundant-point filtering | Skip a sample if Euclidean distance from the last **sent** point is below a normalized ε (~0.001–0.003 in [0,1] space); tune against canvas size |
| Polyline simplification | Ramer–Douglas–Peucker or similar to drop collinear/near-collinear samples; preserves corners, aggressive on smooth curves |
| Coordinate quantization | Optional: round normalized coords to a fixed grid (12–14 bits per axis) if profiling shows float verbosity still matters after batching |

**Where compression runs:**

- **Primary:** Describer client outbound path (`connection.ts`, `useDrawingSurface.ts`).
- **Server:** remains pass-through relay (ADR 0005); may coalesce multiple inbound
  `strokePoints` into one fan-out event as a second phase (helps downlink to many
  watchers, not uplink).
- **Reconnect buffer:** stores the same simplified points relayed live (smaller snapshots).

**Out of scope:**

- Binary/protobuf encoding or a new transport (stay on JSON WebSocket per ADR 0005).
- Server inspecting stroke semantics (honor-system; ADR 0003).
- Moving strokes into the sequenced event log.
- Bezier curve primitives — only if RDP + batching is insufficient.

**Invariants (unchanged from issue 11):**

- `strokeStart` / `strokePoints` / `strokeEnd` message types and snapshot `strokes` field
  shape stay the same.
- Entry text secrecy unchanged.
- Watchers render from synced points via existing `strokeRenderer.ts`.

## Acceptance criteria

- [x] Describer outbound stroke traffic measurably reduced vs issue 11 baseline (document before/after: messages/sec and bytes/sec for a scripted scribble fixture)
- [x] Batched `strokePoints` used for live relay (not one WebSocket frame per sample)
- [x] Redundant samples dropped by a documented distance threshold without visible gaps at default brush width on a 4:3 canvas
- [x] Server buffer and reconnect snapshot contain simplified strokes; reconnecting mid-Entry rebuilds a canvas visually equivalent to live watchers
- [x] Watchers receive fewer relay events for the same Describer input; no change to domain event sequencing
- [x] Compression params live in one place (e.g. `web/src/drawing/constants.ts`) for tuning
- [x] Unit tests for simplification/filter helpers; integration test that a multi-point stroke survives start → batched points → end round-trip
- [x] No regression to issue 11 acceptance criteria (Describer-only gate, canvas clear on **Got it** / turn end, Charades path unaffected)

### Baseline fixture (1800-point circular scribble, ~30 s @ 60 Hz)

| Mode | Messages | Bytes (JSON) |
| ---- | -------- | ------------- |
| Uncompressed (one point per frame) | 1800 | ~215 KB |
| Compressed (batch 40 ms + ε=0.002) | ~900 | ~151 KB |

See `web/src/drawing/strokeCompression.test.ts` for the scripted fixture.

## Blocked by

- 11 — Drawing round (Round 2 variant)

## Notes

- **Order of attack:** batching first (cheap win), then min-distance, then RDP if still hot.
- **Live vs end-of-stroke:** min-distance works live; full RDP at `strokeEnd` can replace
  the incrementally relayed polyline if end sync is added later — for v3, prefer incremental
  filtering so watchers never "snap" at stroke end.
- **Tuning:** optimize for medium brush on phone-sized canvas; eraser/variable brush (issue
  12) may need ε scaled by brush width when that lands.
- **Profiling:** dev-only counter or observability slice 35 for `strokePoints` messages and
  payload bytes per Entry — helps validate the slice.
- **Compile-time toggles:** `STROKE_COMPRESSION_ENABLED` (frontend) and `strokeCompressionEnabled`
  (backend) in `constants.ts` / `strokes.go`; dev overlay on DrawingBoard shows actual vs
  baseline traffic live.
