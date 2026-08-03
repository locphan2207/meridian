# `src/lib/data/`

The data layer, and the seam a real market-data feed would be wired into.

## Files

- **`types.ts`** — `Quote` (a fully modelled symbol: price, fundamentals,
  ratings, chain inputs) and `NewsItem`. The shapes everything else agrees on.
- **`mock/`** — the simulated dataset that currently satisfies those shapes.

## The swap point

This folder is where a live feed goes. Note what is *not* true yet: there is no
`provider.ts` interface and no abstraction over `mock/`. Consumers import
`DB` and the accessors from `mock/db.ts` directly. Introducing a provider
module is the first step of wiring a real feed, not something already done.

Two things still make that swap smaller than it looks:

1. **The domain layer takes plain values.** `read()`, `chain()` and `screen()`
   accept numbers and return numbers; none of them know where the data came
   from.
2. **Memoisation is already keyed correctly.** `series()` and `chart()` cache by
   `(symbol, range)` — the same key a query library would use. Those Maps become
   query keys.

The realistic shape of the change is async: today's accessors are synchronous
because a `Map` lookup is instant. A real feed makes them promises, which is
what the unused `Skeleton.svelte` and `ErrorPanel.svelte` in `$lib/ui/` are
waiting for. They match the design's loading and error specs and are wired to
nothing, because nothing can currently fail.

That async change is also what forces the provider abstraction: once
`getQuote()` returns a promise, every direct `DB` import becomes a call site
that needs a loading and error state, and routing them through one module is
what keeps that from being scattered.

## Coverage is uneven, on purpose

13 symbols are fully modelled. The other 47 in the universe have only a market
cap and a daily move; everything else about them is derived deterministically
from a hash of the symbol. That asymmetry is visible in the UI and is a designed
feature, not a gap — uncovered names aren't clickable in the map or screener,
because the terminal genuinely has nothing to show for them.

## Disclosure

All figures are simulated and the top bar says so. That `SIMULATED DATA` chip
stays until this folder returns real data.
