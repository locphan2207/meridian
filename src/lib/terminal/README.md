# `src/lib/terminal/`

The Terminal view — the product's main screen, and the only place The read
appears.

## Composition, top to bottom

```
QuoteHeader        symbol, price, change, stat strip, Trade / Alert
TheRead            the signature band + ConvictionMeter
Toolbar            range segments, drawing tools, indicator chips, OHLC readout
chart/TradingViewChart   the embedded TradingView Advanced Chart widget
drawer/Drawer      five tabs
```

…with `RightRail` alongside at ≥1600.

| File | Role |
| --- | --- |
| `QuoteHeader.svelte` | 23px symbol, 32px price, the four-column stat strip. |
| `TheRead.svelte` | Accent eyebrow over the 25px generated sentence. |
| `ConvictionMeter.svelte` | Seven cells, one per check, plus for/against/flat counts. |
| `Toolbar.svelte` | 32px control strip above the chart. |
| `RightRail.svelte` | 300px sentiment summary + news list. Collapses into drawer tabs below 1600. |
| `chart/` | The embedded TradingView chart. See its README. |
| `drawer/` | The five tabs. See its README. |

## Everything derives from two values

The page holds no view state of its own. `symbol` and `terminal.range` produce
everything on screen:

```
quoteView(symbol)        → the header
read(symbol, range)      → the sentence, conviction, and the seven checks
chart(symbol, range)     → every path in the chart
```

Change either and the whole view re-renders consistently, because there's no
second copy of anything to fall out of sync. The seven checks computed for The
read are the same array the Signals tab renders — passed down, not recomputed.

## The conviction meter animates; almost nothing else does

Cells scale in from the left over 420ms with a 50ms stagger. That's one of the
few sanctioned animations — the design forbids animating price digits, table
rows on sort, the watchlist on reorder, or the chart on range change. Under
`prefers-reduced-motion` the meter animation drops entirely.

## Width owned by CSS

`ConvictionMeter` takes no width prop. The design gives it three sizes — 250px,
170px at 1280–1599, full width below 768 — and a prop would have to be fought
with `!important` in each media query. CSS owns it outright instead.
