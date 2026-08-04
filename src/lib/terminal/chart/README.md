# `src/lib/terminal/chart/`

The price chart. One component — `TradingViewChart.svelte` — embedding
TradingView's free Advanced Real-Time Chart widget.

## Why a widget

The previous `PriceChart.svelte` hand-rolled four stacked SVG panes. It matched
the design exactly and had no interaction: no pan, no zoom, no crosshair. The
widget brings all three plus real-time data, for free and with the exchange
licensing already handled — which is the whole reason for the swap. Rebuilding
candles, a crosshair and a live feed to arrive somewhere the widget already is
was not a good trade.

The cost is that the chart no longer speaks Meridian's design language. That was
an accepted trade, not an oversight.

## What the widget does *not* do

**It cannot hand back numbers.** It's an iframe, so nothing inside it is
readable from the page. That matters because three of the seven checks in
`$lib/domain/checks.ts` read indicator *values*:

```
Trend · MA20        → geometry.macdNow, geometry.c
Momentum · RSI 14   → geometry.rsiNow
MACD 12/26/9        → geometry.macdNow
```

So `$lib/domain/chart.ts` stays, and is still called on every render — the
toolbar's OHLC readout reads it too. The chart you see and the numbers The read
is computed from are now two separate derivations of the same symbol. Keeping
them consistent is a live concern: when the feed goes real, `chart()` must read
the same bars TradingView draws, or the sentence can contradict the picture
directly above it.

## Timeframe is still ours

`TIMEFRAME` maps Meridian's seven ranges onto the widget's two timeframe params
(`range` = visible span, `interval` = bar size). The toolbar's segmented control
stays authoritative, which preserves the invariant in the parent README: symbol
and `terminal.range` derive the whole view.

`allow_symbol_change` and the widget's *top* toolbar are off for the same
reason: an in-widget symbol change would desync `selection.symbol` from every
other panel, and the top toolbar would duplicate the range control directly
above it.

The **side** toolbar stays on. It's the drawing tools, and when the SVG chart
went so did the toolbar's drawing row — those buttons were presentational, and
keeping dead copies of controls the widget actually implements made no sense.
The indicator chips went with them for the same reason; the studies are
configured here now.

## Re-injection, not reactivity

The widget has no reactive API. The only way to re-render it is to blank the
container and append a freshly configured `<script>` — so symbol and range
changes tear down and rebuild. That's what the `$effect` does, and why it
returns a cleanup that empties the host.

`$effect` also serves as the SSR guard: it never runs during prerender, so
`document` is always defined by the time the body executes.

## Known rough edges

- **326px is tight.** The design's chart block was sized for four panes drawn to
  spec. Three widget studies plus the price pane inside 326px is cramped — raise
  the height here if the price pane reads as squashed.
- **Bare symbols.** `Quote` has no exchange field, so the symbol is passed
  unqualified and TradingView resolves it. Fine for 60 US large caps; anything
  ambiguous would need an exchange prefix (`NASDAQ:AAPL`).
- **Dead geometry.** `chart()` still computes the path strings the old SVG
  consumed — `upBodies`, `gridPath`, `ma`, `rsiLine` and the rest. Nothing reads
  them now. They're left in place because the scalars the checks need are
  computed in the same pass; splitting the two is a separate cleanup.
