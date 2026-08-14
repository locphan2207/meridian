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
| `chart.ts` | The last bar → the toolbar's OHLC readout. |
| `indicators.ts` | EMA, RSI, MACD. Array maths with no geometry. |
| `sentiment.ts` | Consensus, fear/greed, crowd, positioning, social buzz. |
| `quote.ts` | Quote-header view model and the key-statistics list. |
| `heat.ts` | Market-map colour scale, sector grouping, headline sentence. |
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

## Nothing is generated

`series.ts`, `random.ts` and `symbolHash.ts` are gone, and their absence is the
point of this directory now.

`series.ts` produced a **seeded random walk** rescaled to end on a hand-written
price, and `chart.ts` computed the RSI and MACD that three of the seven checks
turned into verdicts — so The read stated opinions derived from a pseudo-random
number generator. `symbolHash.ts` derived a P/E, a yield, an RSI and an analyst
consensus from a hash of the ticker string, which is what let the screener show
those columns for sixty names at once: they cost nothing because they meant
nothing.

Real bars come from `state/bars.svelte.ts` and real fundamentals from
`state/company.svelte.ts`. Everything here takes them as arguments.

## Everything is a pure function of its arguments

Which was not true before: several modules reached into the state layer and the
fixture behind it, so they could not be tested without it. Now `quoteView(view)`,
`checksFor({...})`, `read(checks, view)`, `chainView(api)`, `heatGroups(overview)`
and `toRow(row, detail)` are all pure — the components read the stores and pass
what they got.

## Memoisation moved

`series()` and `chart()` cached in unbounded module-level `Map`s with no
invalidation. That was harmless while their input was a deterministic function of
a seed, and would be a bug now: the readout would freeze at whatever the first
render saw. Caching belongs to the store that owns the fetch, and
`state/bars.svelte.ts` has it with a TTL.

## Where to start reading

`theRead.ts` → `checks.ts`. Between them they're under 200 lines and they
explain what the product is for: seven independent reads on a name, reduced to a
sentence with a stance. Adding an eighth check changes the sentence, the
conviction meter and the signal board at once.

## Honest limits

`options.ts` no longer models anything: Cboe publishes the greeks and the implied
volatility it marks each contract at, so the module only reshapes a real chain
into the grid's mirrored layout. What survives from the old file is the ticket
payoff maths, which was always real arithmetic applied to invented leg prices.

The remaining approximation is named rather than hidden: implied vol is ranked
against a year of *realised* vol, because no free source carries an implied-vol
time series. That is a real, comparable statistic and a different one, so the UI
labels it as what it is.

The ticket still declines to guess. Single legs and verticals are computed
exactly; every other combination reports `—`, because the design is explicit that
refusing to state a number beats stating a wrong one.
