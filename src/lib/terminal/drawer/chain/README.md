# `src/lib/terminal/drawer/chain/`

The option chain — the most intricate screen in the product.

| File | Role |
| --- | --- |
| `OptionChainTab.svelte` | Composes the three pieces below. |
| `ContextStrip.svelte` | Expiry chips plus expected move, IV & rank, put/call OI, max pain. |
| `ChainGrid.svelte` | The mirrored strike grid. |
| `Ticket.svelte` | The 52px pricing bar under the table. |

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
- **Bid cells are up-coloured** because clicking one sells; asks are neutral
  because clicking one buys.

## Clicking builds a position

Ask → buy a leg. Bid → sell one. Clicking the same cell again removes it. Four
legs maximum; past that the oldest drops off. Buy legs highlight accent 0.28,
sell legs down 0.22.

State is in `$lib/state/ticket.svelte.ts` and survives tab switches.

## The ticket declines to guess

`priceTicket()` computes single legs and verticals **exactly** — net debit or
credit, max gain, max loss, breakeven. Every other combination reports `—`.

That's deliberate. A wrong max-loss figure on an options position is worse than
no figure, and the design says so explicitly. If you add butterflies or straddles
later, add them as exact cases rather than approximating.

## It scrolls rather than shrinks

Below 1280 the grid gets `overflow-x: auto` with a 900px minimum. Twenty-two
columns of numbers can't usefully compress; crushing them produces an unreadable
table rather than a smaller one.
