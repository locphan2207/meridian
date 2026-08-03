# `src/routes/(app)/`

The three workspace views that live inside the app frame: Terminal, Market map,
Screener. The parentheses keep `(app)` out of the URL — these serve
`/terminal`, `/map` and `/screener`.

## `+layout.svelte`

The shell every view shares, and the reason the watchlist rail is *persistent*:
it's mounted here, not in each page, so switching views swaps only the workspace
while the rail keeps its state and scroll position.

It composes, in order:

```
AppFrame            1660×1010, radius 14, frame shadow
  TopBar            logo, search, nav, status cluster
  StaleBanner       only when the feed drops
  workspace
    WatchlistRail   inline ≥1280, an overlay below that
    main            {@render children()} — the view
  BottomTabs        only below 768
```

## Two things worth understanding

**The view transition is keyed deliberately.** `{#key viewKey}` wraps the
children with `viewKey` derived from the *first* path segment. So navigating
Terminal → Screener animates (220ms fade + 6px rise), but changing symbol within
the terminal does not. That's the design's rule: never animate the chart on
range change, rows on sort, or the watchlist on reorder.

**Reduced motion is read in JS, not CSS.** A media query can't reach a
Svelte transition, so the layout reads `prefersReducedMotion` from
`svelte/motion` and drops the rise and fade entirely. The CSS-driven animations
elsewhere (shimmer, pulse, the conviction meter) handle it with a normal
`@media (prefers-reduced-motion: reduce)` block.

## Pages

Each `+page.svelte` is thin — it derives what it needs and composes components
from `$lib`. None of them implement layout or logic directly.

| Route | Folder | Builds from |
| --- | --- | --- |
| `/terminal/:symbol?` | `terminal/[[symbol]]/` | `$lib/terminal/` |
| `/map` | `map/` | `$lib/map/` |
| `/screener` | `screener/` | `$lib/screener/` |
