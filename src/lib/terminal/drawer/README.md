# `src/lib/terminal/drawer/`

The tabbed drawer below the chart. Five tabs, one visible at a time.

## Components

| File | Role |
| --- | --- |
| `Drawer.svelte` | The 31px tab bar and the body that swaps between tabs. |
| `OverviewTab.svelte` | Three columns: key statistics, analyst ratings, performance/valuation. |
| `SignalsTab.svelte` | The signal board — all seven checks — plus social buzz and the target scale. |
| `SentimentTab.svelte` | Coverage, crowd and positioning. |
| `NewsTab.svelte` | Headline list beside a reading pane. |
| `chain/` | The option chain. See its README. |
| `StatGrid.svelte` | Shared label/value grid. |
| `AnalystRatings.svelte` | Verdict, distribution bar, 12-month target scale. |
| `FearGreedDial.svelte` | Semicircular gauge, SVG. |

## Tabs are `{#if}`, not hidden panels

Only the active tab is in the DOM. Chain rows and news bodies are the expensive
content, and there's no state worth preserving across a tab switch — what the
tabs read lives in `$lib/state/`, so remounting one costs a render, not data.

## The signal board doesn't recompute anything

`SignalsTab` receives the `Read` object the page already built and renders
`read.checks`. It never calls `checks()` itself. One computation, two consumers
— the sentence in `TheRead` and the board here — so they can't disagree about
what's bullish.

## `StatGrid` and the specificity problem

Column count comes in as a prop, but it also has to change at breakpoints. An
inline `style:grid-template-columns` would win over any media query, forcing
`!important`. So the prop becomes a `data-columns` attribute matched by CSS:

```css
.grid[data-columns='2'] { grid-template-columns: repeat(2, 1fr auto); }

@media (max-width: 767px) {
  .grid[data-columns] { grid-template-columns: 1fr auto; }
}
```

Same specificity, declared later, so it wins cleanly. Worth copying whenever a
prop-driven style needs to be responsive.

## Guarding the news index

`terminal.newsIndex` persists across symbol changes, and not every symbol has
the same number of articles. `NewsTab` falls back to the first item rather than
indexing past the end.

## Below 768

The three-column tabs stack to one, the news reading pane drops to just the
list, the contextual hint goes, and the tab bar scrolls horizontally rather than
wrapping — a wrapped tab bar would change the drawer's height.

The drawer also stops competing for height. At desk widths it is `flex: 1`
inside a frame the height of the window and each tab scrolls its own body; in
the single column the *page* scrolls, so the drawer goes `flex: none` and its
tab takes the height its content needs (`.drawer .body > :global(*)`).

Without that the drawer kept its `flex: 1` share of a viewport-height frame
after the quote block, the read, the chips and a 326px chart had spent it —
about fifty pixels on a phone, with the whole board scrolling inside them. It
never tripped an overflow check, because nothing was unreachable: it was all
there, through a slot.
