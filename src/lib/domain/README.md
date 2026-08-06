# `src/lib/domain/`

Pure TypeScript, and nothing here holds state.

**Two files read one:** `quote.ts` and `search.ts` import
`state/live.svelte.ts` for live prices. Nothing here writes to it, and nothing
here awaits — a live price is read the same way a `DB` field is, just from a
store that ticks. The alternative, threading a price map through every call
site, buys purity that no caller was asking for. Everything else in this
directory imports nothing outside `domain/` and `data/`.

This is where the product actually lives. Every module is a set of functions you
can call from a test, a REPL or a future non-Svelte client. Components read from
these; they never reimplement them.

## Modules

| File | Purpose |
| --- | --- |
| `theRead.ts` | The signature: seven verdicts in, one English sentence out, plus conviction. |
| `checks.ts` | The seven checks themselves — trend, momentum, MACD, consensus, options, retail, relative strength. |
| `options.ts` | Chain generation, expected move, max pain, and ticket pricing. |
| `screenerQuery.ts` | Universe assembly, filter predicates, sort, and the no-matches diagnosis. |
| `search.ts` | Query parsing and grouped results for the search overlay, local and remote merged. |
| `chart.ts` | Bar series → the toolbar's OHLC readout and the latest RSI / MACD. |
| `indicators.ts` | EMA, RSI, MACD. Array maths with no geometry. |
| `series.ts` | Deterministic OHLC bar generation, memoised by `(symbol, range)`. |
| `sentiment.ts` | Consensus, fear/greed, crowd, positioning, social buzz. |
| `quote.ts` | Quote-header view model and the key-statistics list. |
| `heat.ts` | Market-map colour scale, sector grouping, headline sentence. |
| `symbolHash.ts` | Stable per-symbol metrics for names without modelled data. |
| `random.ts` | Seeded hash + PRNG. Everything generated derives from these. |
| `format.ts` | Number, percentage and range formatting. |

## Results describe, they don't act

`search.ts` returns an `action` per row — `{ to: 'sector', sector }` — rather
than a callback that navigates. Keeping the verb declarative is what lets the
module stay navigation-free: `SearchOverlay` maps an action onto state writes
and a `goto`, so `$app/navigation` never reaches down here.

A row with **no** action is the same idea from the other side: the Try hints
teach syntax, and a listing is a name the terminal has no data for. Neither can
be run, so neither carries a verb, and the overlay renders both as text rather
than as a button.

## The network is an argument

`searchModel(query, recents, remote)` takes whatever the provider has answered
so far — listings, headlines, whether a lookup is still in flight — as its third
argument, and never awaits. That's what keeps it total: it renders what has
arrived by the time a keystroke re-derives it, and renders again when more
lands. `state/lookup.svelte.ts` does the awaiting.

## Nothing is random

`Math.random()` appears nowhere. Every generated value is seeded from a hash of
its own key, so NVDA's 3M chart is identical on every render and across reloads.
A market that reshuffled on each keystroke would read as broken.

Two hashes exist deliberately: `random.ts` (FNV-1a) seeds the generators, while
`symbolHash.ts` uses a different function for screener metrics. They're separate
so changing one can't silently shift the other.

## Memoisation

`series()` and `chart()` cache in a module-level `Map`, keyed exactly as the
design doc specifies — `(symbol, range)`. When a real feed replaces the mock
data, those keys become query keys and the Maps go away.

## Where to start reading

`theRead.ts` → `checks.ts`. Between them they're under 200 lines and they
explain what the product is for: seven independent reads on a name, reduced to a
sentence with a stance. Adding an eighth check changes the sentence, the
conviction meter and the signal board at once.

## Honest limits

`options.ts` is a caricature of Black-Scholes — a bell curve around moneyness,
not a real solver. It's enough to make the surface behave (smile, decay, a delta
ramp) and it is not a pricing model. Single legs and verticals are computed
exactly; every other combination reports `—` rather than guessing.
