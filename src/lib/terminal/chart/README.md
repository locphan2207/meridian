# `src/lib/terminal/chart/`

The price chart. One component — `PriceChart.svelte` — rendering four stacked
panes.

## Why hand-rolled SVG

The design specifies no pan, no zoom and no crosshair; the chart re-renders only
on symbol or range change. A charting library would mostly be fought for the
bespoke look — candle colours, the accent MA line, the dashed last-price rule,
the sub-band layout — with no interaction payoff. `{#each}` over bars emitting
`<path>` is more direct and smaller.

If crosshair and zoom are ever wanted on the price pane specifically,
TradingView's `lightweight-charts` is the drop-in.

## The panes

| Pane | viewBox | Contents |
| --- | --- | --- |
| Price | `0 0 1000 400` | Grid, MA polyline, wicks, bodies, dashed last-price line |
| Volume | `0 0 1000 62` | Up/down bars at 45% opacity |
| RSI | `0 0 1000 60` | Line with dashed 30/70 guides |
| MACD | `0 0 1000 60` | Histogram, MACD line, signal line |

Each has `preserveAspectRatio="none"` and stretches to its container. That's
what lets `$lib/domain/chart.ts` work in pane units and never know the rendered
pixel size — the component is pure markup over path strings it receives.

## The split

**No geometry is computed here.** `domain/chart.ts` turns bars into path
strings; this component decides where panes sit and what colour they are.
Keeping scale maths out of the component is what makes it testable — you can
assert on a path string without a browser.

## Two layout details that matter

**The x-axis lives outside the fixed-height block.** The chart is 326px, and the
price pane is `flex: 1` of whatever remains after volume, RSI and MACD. Putting
the 14px axis row inside that block silently steals height from the candles —
a real bug, visible as a squashed price pane.

**Price labels need reserved space.** The axis labels are absolutely positioned
HTML at `right: -52px`, so `.panes` carries `padding-right: 56px`. They're HTML
rather than SVG `<text>` because non-uniform scaling would distort text.
