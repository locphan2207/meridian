# `src/routes/(app)/map/`

The Market map view at `/map` — 60 large caps across 9 sectors as a
cap-weighted heat map.

## What the page does

Everything here is computed once at module scope, not per render: the universe
is static, so `heatGroups()`, the total cap and the headline sentence don't need
to be reactive.

```
sectors     → heatGroups()        cap-weighted sectors, each with its tiles
sentence    → mapSentence()       "The tape is broadly higher — 37 of 60…"
legend      → 21 samples of the heat ramp, as a CSS gradient
```

It renders `ViewHeader` (the same eyebrow-over-sentence pattern The read
established), then one `SectorColumn` per sector, then the footnote.

## The legend is the scale itself

Rather than hard-coding a gradient, the ±3% legend samples `heatColor()` at 21
points. If the heat formula changes, the legend follows automatically and can't
drift out of sync with the tiles.

## Cross-view selection

Clicking a covered tile sets the symbol **and** navigates to the terminal —
the design's cross-view rule. Only names the terminal has full data for are
clickable; the rest render as plain divs with no hairline and no pointer, which
is what the footnote means by "outlined tiles are covered by the terminal".

Layout logic lives in `$lib/map/`; the colour and grouping maths in
`$lib/domain/heat.ts`.
