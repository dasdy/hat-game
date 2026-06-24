# 12 — Drawing round v2 (deferred canvas features)

## What to build

Follow-up polish for the Drawing round (issue 11). Not required for the first playable
Drawing slice.

| Feature | Notes |
| ------- | ----- |
| Stroke flood protection | Server-side rate cap on draw commands; drop or coalesce excess |
| Eraser | Standard drawing tool |
| Fill bucket | Area fill |
| Undo | Stroke undo stack (beyond eraser) |
| Brush size picker | Multiple sizes beyond the single medium brush |

## Acceptance criteria

- [ ] Server throttles stroke commands from the Describer; excess strokes dropped or coalesced without affecting legitimate drawing
- [ ] Eraser, fill bucket, and undo available to the Describer during Drawing Turns
- [ ] At least one additional brush size beyond medium
- [ ] Tests cover throttling under flood, tool switching, and that undo/eraser do not leak Entry text

## Blocked by

- 11 — Drawing round (Round 2 variant)
