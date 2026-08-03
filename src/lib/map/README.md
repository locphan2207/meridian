# `src/lib/map/`

The Market map — 60 large caps as a cap-weighted heat map, nine sector columns.

| File | Role |
| --- | --- |
| `SectorColumn.svelte` | One sector: header with its weighted average, then stacked tiles. |
| `HeatTile.svelte` | One name: cap-weighted box, heat fill, symbol and percentage. |

Colour and grouping maths live in `$lib/domain/heat.ts`; the page assembles them
in `src/routes/(app)/map/`.

## Size and colour are independent

**Size is flex-grow.** Columns grow by sector market cap; tiles grow by their
share of their sector, floored at 5% so a small name never collapses to nothing.
No absolute positioning and no treemap algorithm — nested flexbox does it.

**Colour is the move.** `heatColor()` ramps lightness *and* chroma with
`|move|`, saturating at ±3%. Hue is the only thing encoding direction: 158 for
green, 25 for red. That's what keeps a +0.1% and a −0.1% tile distinguishable
when both are nearly background.

## Labels appear conditionally

The percentage renders only when a tile holds more than 11% of its sector —
below that there isn't room, and a clipped number is worse than none. The symbol
always renders.

Labels are vertically centred in the tile, matching the reference. Top-aligning
them looks wrong on the large tiles and was a bug caught by comparison.

## Covered names are the interactive ones

Tiles for symbols the terminal has full data for get an inset hairline, a
pointer cursor and a click handler that loads them in the terminal. The rest
render as plain `<div>`s — no hairline, no cursor, no handler.

Rather than toggling `role` and `tabindex` with a ternary — which produces a
focusable element with nothing to activate — the two cases are separate branches
sharing a `{#snippet}` for the tile contents.

That distinction is what the footnote means by *"outlined tiles are covered by
the terminal — click one to load it."*

## Below 768

Columns stack and the map scrolls vertically instead of packing horizontally.
Nine columns in 390px would be nine unreadable slivers.
