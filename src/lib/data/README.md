# `src/lib/data/`

The data layer, and the seam a real market-data feed would be wired into.

## Files

- **`types.ts`** — `Quote` (a fully modelled symbol: price, fundamentals,
  ratings, chain inputs) and `NewsItem`. The shapes everything else agrees on.
- **`provider.ts`** — the vendor-neutral seam: `Snapshot`, `Trade`,
  `SymbolMatch`, `Headline`, `Profile`, `Fundamentals`, `Ratings`,
  `EarningsEvent`, `MarketDataProvider`. Nothing above this file names a vendor.
- **`finnhub.ts`** — the one implementation, across nine endpoints. Also carries
  the tier note: which endpoints this vendor will not sell on the free tier, and
  therefore which fields can never stop being simulated.
- **`transport.ts`** — where requests are addressed and where the key lives.
- **`mock/`** — the simulated dataset, still the seed for every field no
  endpoint supplies.

## What is live, and what is not

| Endpoint | Fills | Tier |
| --- | --- | --- |
| `/quote` + websocket | Last price, day move, session open/high/low | free |
| `/search` | Symbol lookup across every US listing | free |
| `/news` | The market-wide wire behind search's News group | free |
| `/stock/profile2` | Company name, sector, market cap | free |
| `/stock/metric` | P/E, EPS, dividend yield, beta, 52-week range, average volume, trailing returns | free |
| `/stock/recommendation` | Analyst buy/hold/sell distribution and consensus | free |
| `/calendar/earnings` | Next earnings date | free |
| `/company-news` | The News tab | free |
| `/stock/price-target` | 12-month target — **stays simulated** | premium |
| `/stock/social-sentiment` | Crowd bull/bear, buzz — **stays simulated** | premium |
| `/stock/candle` | Historical bars — **the chart is a TradingView embed instead** | premium |
| `/indicator`, `/scan/*` | The seven checks — **stay derived locally** | premium |
| — | Short interest, put/call, implied vol, the option chain — **stay simulated** | not carried |

Of the twelve rows in the key-statistics grid, nine come off the wire. The three
that don't are forward P/E (an estimates product, premium), short interest, and
implied vol — and each is marked in the UI rather than left to look like the
others.

`$lib/state/live.svelte.ts` joins price to the simulated seed and
`$lib/state/company.svelte.ts` joins the rest. `quoteOf(symbol)` folds both,
field by field: a symbol can arrive with a real P/E and no dividend yield, so
each field falls back independently. **Display code should read that rather
than `DB` directly** — a direct `DB` read is a value that will never update.

## Provenance is per field, because the panels are mixed

The disclosure used to be one chip saying everything but price was simulated.
That is no longer true, and a single chip can no longer express what is: the
Sentiment tab's Coverage column is real analyst counts sitting directly above a
simulated price target, because one endpoint is free and the other isn't.

So the marks moved down to where the mixing happens. `statistics()` returns a
`sim` flag per row; `Sentiment` carries `coverageReal`; blocks that are wholly
simulated get a `sim-tag`. The top-bar chip narrowed to match — it now names
targets rather than claiming all data is simulated.

## Search reads three of the four endpoints

`/search` resolves what's typed against every US listing, not just the 60 names
in `mock/universe.ts`. `/quote` then prices the handful of rows about to render,
through `live.prime()` — one-shot, because those symbols aren't on the socket.
`/news` is the wire behind the News group.

Two things follow from that, and both are visible in the overlay:

- **A lookup can find far more than the terminal can open.** Search splits its
  results accordingly: *Symbols* are the modelled names, and run; *Listings* are
  everything else — universe names without full data, plus anything the vendor
  turned up — and carry a real price but no action. It's the same rule the map
  and the screener already apply to the same names, for the same reason.
- **The wire replaces the simulated headlines rather than joining them.** When
  `/news` answers, the News group is real articles that open at the publisher.
  When it doesn't, the group falls back to `mock/newsData.ts` and opens the
  drawer. Interleaving the two under one heading is exactly the confusion the
  disclosure chip exists to prevent.

`$lib/state/lookup.svelte.ts` owns the debounce, the cancellation and the cache
that a network behind a text input needs. `domain/search.ts` stays synchronous:
it takes whatever has settled as an argument and re-derives when more lands.

## Why this didn't become async

The old version of this file predicted the accessors would turn into promises.
For a streaming feed they don't. Prints are pushed rather than requested, so the
natural shape is a reactive store read synchronously — exactly what `$derived`
already expects. Nothing blocks a render: a symbol whose live price hasn't
arrived shows its simulated one, and the disclosure chip carries the difference.

That is also why `Skeleton.svelte` and `ErrorPanel.svelte` are still unused. The
failure mode that *does* exist is a dropped feed, and the design already
specified that one — it's `StaleBanner` plus the 45% dim, now driven by a real
failed request instead of a hand-set flag.

## Checking it against the real thing

```bash
npm run check:feed
```

`scripts/feed-check.mjs` loads these modules through Vite — same aliases, same
runes, same `.env` — and puts them on the wire: snapshots, an unlisted symbol,
two lookups, the news wire, the whole search path end to end, and a 12-second
window on the websocket. It asserts shapes rather than values, prints what a
user would see, and reports the ~12 calls it spent. Without a key it explains
how to get one and exits 2.

This exists because a stub can't fail the way that matters. Every test that
supplies its own payload agrees with itself by construction; only a live call
notices a renamed field or an endpoint that has moved tiers.

## When it doesn't work

Failures arrive as a status and a JSON body — `{"error": "Invalid API key."}` —
and the adapter now carries that sentence through instead of just the number.
It surfaces in two places: the status chip's tooltip, and search's footer.

- **401 `Invalid API key.`** — `VITE_FINNHUB_KEY` is wrong or unset.
- **403** — the key is real but the endpoint isn't on its tier.
- **429** — over 60 calls a minute. See the rate-limit note below.

A wholly failed snapshot throws rather than resolving empty, which is what puts
the stale banner up. A partly failed one still resolves: one bad ticker keeps
its simulated value and everything else updates.

## The key problem

Meridian is a static SPA (`ssr = false`, `adapter-static`), so there is no
server to hold a secret. `VITE_FEED_MODE` picks between:

- **`direct`** — the browser calls Finnhub itself. Streaming works. **The key is
  public**, readable by anyone who loads the page. Fine for a free tier with no
  card attached; not fine for anything metered.
- **`proxy`** — requests go to `/api/feed/*` on your own origin and that route
  attaches the key server-side. Needs `adapter-node` (or Vercel/Netlify) and the
  route written. A websocket relay is more than a request handler, so this mode
  polls every 30s instead of streaming.

Call sites don't know which is active. Moving to a proxy is an env change plus
writing the route.

## Rate limits

Finnhub's free tier allows 60 REST calls a minute. Snapshots go out in waves of
6 with a ~1.1s gap, and the polling fallback refreshes 13 symbols every 30s
(≈26/min). Widening coverage past ~25 symbols means revisiting both numbers.

Opening a terminal costs **five calls, once per symbol** — profile, metrics,
recommendations, earnings calendar and company news, fetched in one wave and
then held. That is affordable precisely because none of it ticks: a P/E doesn't
change between two glances, so re-fetching it would spend the budget the price
poll actually needs. News is the one part with a shorter life and refreshes
after ten minutes; everything else stands for six hours. A wholly failed fetch
releases its stamp so reopening the symbol retries rather than waiting out
the TTL.

Search spends from the same minute, which is why it is throttled at three
points rather than one: a 180ms debounce means a typed ticker is one request
rather than four, queries shorter than two characters never leave the browser
at all, and `live.prime()` caps a wave at 4 symbols and won't re-fetch one
inside 60s. The wire is fetched once per overlay open and cached for 5 minutes —
matching happens locally over the list, so a query costs nothing.

Worst case is roughly a lookup plus four quotes per *settled* query. If that
ever crowds the poll, `PRIME_MAX` in `state/live.svelte.ts` is the first dial.

## Coverage is uneven, on purpose

13 symbols are fully modelled. The other 47 in the universe have only a market
cap and a daily move; everything else about them is derived deterministically
from a hash of the symbol. That asymmetry is visible in the UI and is a designed
feature, not a gap — uncovered names aren't clickable in the map or screener,
because the terminal genuinely has nothing to show for them.

Symbol lookup widens the *outer* ring rather than the covered one: search can
now name and price anything listed, while the terminal still opens 13 names.

**This is the gap that just got smaller.** The fundamentals, profile and ratings
endpoints are per-symbol and free, so the data that used to exist only in
`mock/db.ts` can now be fetched for any listing. What still isn't per-symbol
real is the option chain and the seven checks, which is why the terminal has not
been opened up here — widening coverage is now a routing and gating decision
rather than a data one, and it deserves to be made deliberately rather than as a
side effect of this change.

## Disclosure

The top bar's chip narrows as the feed comes up — `SIMULATED DATA`, then
`DELAYED PX · SIM DATA` while polling, then `LIVE PX · SIM DATA` when the
stream is open. It never disappears, because fundamentals and ratings remain
simulated in every one of those states. Its `title` spells out which is which.

Search carries the same distinction in its group headings: *Symbols* opens a
terminal built mostly from simulated fields, *Listings* is a real price and
nothing else, and the News hint says whether it's the wire or the written set.

Remove the disclosure only when nothing on screen is simulated any more.
