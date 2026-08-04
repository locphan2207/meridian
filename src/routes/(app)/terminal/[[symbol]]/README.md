# `src/routes/(app)/terminal/[[symbol]]/`

The Terminal view — the product's main screen. Serves both `/terminal` and
`/terminal/NVDA`.

## The double bracket

`[[symbol]]` is an **optional** parameter. `[symbol]` would require one, so
`/terminal` alone would 404. The double bracket lets the same page serve both,
which matters because the top-bar nav links to `/terminal/{selected}` while the
root redirect (`/` → `/terminal`) has no symbol to offer yet.

Read it with `page.params.symbol` from `$app/state` — `undefined` when absent.

## What the page does

It's a composition layer. It derives four values and hands them to components:

```
symbol    → selection.symbol
q         → quoteView(symbol)          the header's numbers
geometry  → chart(symbol, range)       the toolbar's OHLC readout
theRead   → read(symbol, range)        sentence, conviction, seven checks
```

`geometry` no longer draws anything — the chart is a TradingView widget that
renders from its own feed. It survives because the toolbar's OHLC readout and
three of the seven checks still read its scalars.

…then stacks `QuoteHeader`, `TheRead`, `Toolbar`, `TradingViewChart` and `Drawer`,
with `RightRail` alongside when the viewport is ≥1600.

## The one `$effect`

```svelte
$effect(() => {
  const symbol = page.params.symbol?.toUpperCase();
  if (symbol && isCovered(symbol) && symbol !== selection.symbol) {
    selection.select(symbol);
  }
});
```

This is the legitimate use of `$effect`: synchronising an **outside system**
(the URL) into local state. It is not a pattern to copy for deriving values —
everything else on this page is `$derived`, because a value computed from other
state has nothing to write back.

The guard matters. Without the `!==` check it would loop, and without
`isCovered` a hand-typed `/terminal/FAKE` would select a symbol with no data.

Selection is deliberately *not* read straight from the URL: the watchlist rail
keeps showing a selection on `/map` and `/screener`, where the route carries no
symbol. See `$lib/state/selection.svelte.ts`.
