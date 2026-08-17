# Setup — external services

**There is nothing you have to set up.** `npm install && npm run dev` gives you
a fully live terminal. This file exists to say what it is talking to, what the
one optional key buys, and what to check when something looks wrong.

| Service | Account | Key | Cost | Needed |
| --- | --- | --- | --- | --- |
| **Cboe** — option chains, implied vol | no | no | free | no setup |
| **Nasdaq** — fundamentals, targets, short interest, bars, calendar, search, news, extended hours | no | no | free | no setup |
| **CNN** — Fear & Greed | no | no | free | no setup |
| **Stocktwits** — retail positioning | no | no | free | no setup |
| **TradingView** — the price chart | no | no | free embed | no setup |
| **Finnhub** — websocket price streaming | yes | yes | free tier | **optional** |
| **Stripe** — Meridian Pro subscriptions | yes | yes | per charge | **optional** |

Without Stripe keys the paid tier is off and **nothing is gated** — every feature
is free. See [CLAUDE.md](CLAUDE.md#billing) and the `.env.example` section for
what turns it on and what it then withholds.

## The one optional key

Meridian's own API has no websocket. A relay is a long-lived process, not a
request handler, so live *prints* are the single thing our server cannot provide.
Finnhub's socket can, and `src/lib/data/finnhub.ts` is retained for that method
and nothing else.

```bash
cp .env.example .env
# then set VITE_FINNHUB_KEY=...
```

| Chip reads | Means |
| --- | --- |
| `DELAYED PX` | No key, or the socket is closed. REST snapshots every 20s. |
| `LIVE PX` | Websocket open, prints arriving. |
| `FEED ERROR` | A refresh failed — hover the chip, the tooltip carries the reason. |

Without a key you get `DELAYED PX`, which is accurate rather than degraded:
Cboe's quotes are delayed at source anyway. Streaming only produces prints during
market hours (09:30–16:00 ET, weekdays); outside them it polls, which is correct
rather than a fault.

> `VITE_`-prefixed variables are exposed to the browser, so this key is public to
> anyone who loads the page. That is acceptable for a free tier with no card
> attached. Do not put a metered key here.

## Checking it works

```bash
npm run check:api
```

This loads the app's own modules through Vite and puts every route and every
upstream on the wire, asserting shapes rather than values — an upstream renaming
a field is invisible to a test that supplies the field itself. It also loads the
whole state layer, which is what catches a circular import between the runes
stores or a module that throws while initialising. About 110 upstream requests.

## What each upstream needs from you

Nothing, but they are unofficial endpoints behind public web pages, so:

- **Browser-shaped headers matter.** Nasdaq returns an empty body to a request
  with no `User-Agent`, and CNN answers `418` without a `Referer`. `src/lib/server/http.ts`
  sends a normal browser's headers to every one of them. That is not a disguise —
  we are asking for the same public JSON their own front ends ask for.
- **No published rate limits.** Which is a reason to be *more* careful rather than
  less: the ceiling exists, it just isn't written down. Every read goes through
  the TTL cache in `src/lib/server/cache.ts`, so the cadence is a property of the
  server rather than of however many browsers happen to be open. Single-flight
  coalescing stops a cold cache from stampeding when ten tiles mount at once.
- **They can change without notice.** That is what `npm run check:api` is for.

### Costs worth knowing

| What | Cost |
| --- | --- |
| A snapshot refresh | 1 request per symbol, cached 15–20s server-side |
| Opening a terminal | 8 upstream reads for the company record, then held an hour |
| The option chain | ~1.6 MB from Cboe for a liquid name — fetched server-side and cached, which is why this cannot be a browser fetch |
| The universe (map + screener) | 1 read for ~5,800 names, cached 60s |
| Screener columns | 5 reads per symbol, for the ~40 rows on screen, cached an hour |
| The crowd | 3 pages of 30 messages, cached 5 minutes |

If you widen the screener's hydration window, `HYDRATE` in
`src/lib/state/screener.svelte.ts` and `CONCURRENCY` in
`src/lib/server/screen.ts` are the two dials.

## Troubleshooting

Upstream failures carry their own explanation into the UI — the status chip's
tooltip and search's footer both show it.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Option chain says "No listed options" | Most listings genuinely have none; Cboe serves chains per options root | Expected. Try `AAPL`, `NVDA`, `TSLA`. |
| Crowd panel says "No tagged messages" | Nobody is posting about that ticker | Expected for a quiet name. |
| Screener P/E and RSI columns are dashes, then fill in | They hydrate for the rows on screen | Expected — see the note above. |
| A stat is a dash and stays one | That upstream has no value for this listing | Expected. An ETF has no P/E; a young listing has no beta. |
| Stale banner, everything at 45% | A snapshot refresh failed outright | Hover the chip for the reason; the banner's Retry re-fetches. |
| Prices never tick, chip says `DELAYED PX` | No Finnhub key, or the market is closed | Expected — it polls. |
| Chart pane is blank | `s3.tradingview.com` is blocked | Ad-blockers and strict CSPs do this. Check the console for a blocked resource. |
| `429` from an upstream | Cache was cold and something hammered it | Wait; the TTL cache absorbs the next pass. |

## TradingView

**Nothing to set up.** No account, no key, no package.

`src/lib/terminal/chart/TradingViewChart.svelte` injects the free Advanced Chart
embed — a `<script>` from `s3.tradingview.com` that renders an iframe. It fetches
its own market data and does not use any of the sources above.

### Known gaps

- **Attribution is missing.** TradingView's official snippet includes a
  `tradingview-widget-copyright` block linking back to them, and this
  implementation drops it. Their embed terms ask for it — worth confirming
  against current terms before this goes anywhere public.
- **Nothing inside it is readable.** It is an iframe, so the app cannot style it,
  read its bars, or drive it. That is why `domain/chart.ts` exists: the toolbar's
  OHLC readout and the indicator checks are computed from our own bars instead.
- **Symbols are passed bare** (`NVDA`, not `NASDAQ:NVDA`), so TradingView picks
  the exchange. Now that the terminal opens arbitrary symbols, an exchange prefix
  would be the safer choice — `ApiCompany.exchange` carries what is needed.
- **Range changes rebuild the widget** rather than updating it. The embed has no
  reactive API, so switching 1D→5D tears down and re-mounts. A brief flash is
  expected.

## Deploying

`npm run build` produces a Node server (`adapter-node`). It must actually run —
the API routes are the data layer, so a static host will not do.

The upstreams are called from *your* server, which means your egress IP is what
they see. Nothing here is authenticated, so there is no secret to rotate, but the
shared cache is per-process: several instances behind a load balancer will each
keep their own. That is fine at small scale and is the first thing to change with
a real cache if it isn't.

## Where the detail lives

- `src/lib/data/api.ts` — the wire contract, and the reasoning behind each shape.
- `src/lib/data/provider.ts` — the provider seam and what each upstream fills.
- `src/lib/state/resource.svelte.ts` — the runes patterns and how async stays out of the render path.
- `CLAUDE.md` — the architecture, the layering, and the rules that hold everywhere.
- `README.md` — the project as a whole, and the deliberate gaps.
