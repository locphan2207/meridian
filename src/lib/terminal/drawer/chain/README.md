# `src/lib/terminal/drawer/chain/`

The option chain — the most intricate screen in the product.

| File | Role |
| --- | --- |
| `OptionChainTab.svelte` | Composes the two pieces below, and the loading / empty / error states. |
| `ContextStrip.svelte` | Expiry chips plus expected move, IV & rank, put/call OI, max pain. |
| `ChainGrid.svelte` | The mirrored strike grid. |

## It reads, it doesn't trade

The panel is a viewing surface. Quotes are text, not controls: there is no
ticket, no leg selection and no order path, and none of `$lib/domain/options.ts`
prices a position. Fetching the chain and rendering it is the whole job.

## The mirrored grid

Calls run outward to the **left** of a 74px centre strike column, puts to the
**right**. Greeks sit on the far outside of each side and render only when
`terminal.showGreeks` is on — the tab itself always renders.

```
[IV vega theta gamma delta] [vol OI bid ask] ‖ STRIKE ‖ [bid ask OI vol] [delta gamma theta vega IV]
←──────────────── calls ────────────────       ────────────────── puts ──────────────────→
```

The column template is built in the component because it changes with
`showGreeks`; row heights are a fixed 24px.

## Spot is between rows, not on one

The dashed accent rule is rendered *after* the last strike at or below spot —
`data.spotIndex`, computed in `$lib/domain/options.ts`. It sits between the two
straddling strikes rather than highlighting a row, because spot almost never
equals a strike.

That's separate from the ATM row, which is the nearest strike within half a step
of spot and carries an accent 0.06 background. Both can be visible at once.

## Reading the emphasis

Three signals layer up, and they're all information:

- **Out-of-the-money cells drop to ink 0.5**, so the in-the-money side reads
  first.
- **Open-interest cells carry a gradient bar** sized by OI ÷ max OI, growing
  *toward* the strike column — so the two sides mirror.
- **Bid cells are up-coloured**, asks neutral, so the two halves of the market
  separate at a glance.

A missing quote prints `—` rather than a zero: far strikes genuinely have no
two-sided market.

## It scrolls rather than shrinks

Below 1280 the grid gets `overflow-x: auto` with a 900px minimum. Twenty-two
columns of numbers can't usefully compress; crushing them produces an unreadable
table rather than a smaller one.
