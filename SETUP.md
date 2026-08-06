# Setup — external services

Two outside services touch this app. They need very different things from you.

| Service | Account | Key | Cost | Works out of the box |
| --- | --- | --- | --- | --- |
| **Finnhub** — prices, lookup, news, fundamentals, analyst coverage | yes | yes | free tier, no card | no — app runs simulated until you add a key |
| **TradingView** — the price chart | no | no | free embed | yes |

Neither is required to run the app. Without them you get a fully simulated
terminal, which is a supported state, not a broken one.

---

## Finnhub

### 1. Get a key

1. Register at <https://finnhub.io/register> — free tier, no card.
2. Copy the API key from the dashboard.

### 2. Put it in `.env`

```bash
cp .env.example .env
```

Then edit:

```ini
VITE_FINNHUB_KEY=your_key_here
VITE_FEED_MODE=direct
```

`.env` is gitignored. Never commit it.

Vite restarts the dev server when `.env` changes. If nothing seems to happen,
restart `npm run dev` yourself.

### 3. Check it works

```bash
npm run check:feed
```

This puts all nine endpoints on the wire through the app's own modules and
asserts what comes back — including that the metric map's alias lists still
resolve, which is the check most likely to catch a vendor rename. It prints what
a user would see and reports the ~25 calls it spent. Without a key it tells you
so and exits 2.

You should also see it in the UI: the top-bar chip stops saying
`SIMULATED DATA`.

### What turns on

| Chip reads | Means |
| --- | --- |
| `SIMULATED DATA` | No key, or the feed is off. Everything is `mock/`. |
| `DELAYED PX · SIM TARGETS` | REST snapshots refreshed every 30s; the company record is fetched. |
| `LIVE PX · SIM TARGETS` | Websocket open, prints arriving live. |
| Red chip | Feed error — hover it, the tooltip carries the reason. |

Hover the chip either way — the tooltip spells out exactly what is real and what
isn't in the current state.

Streaming only produces prints during market hours (09:30–16:00 ET, weekdays).
Outside them the app polls, which is the correct behaviour rather than a fault.

With a key, these become real:

- **Last price and day move** — everywhere they appear: rail, movers, screener,
  quote header, search rows.
- **Session open / high / low / previous close** in the quote header strip.
- **Symbol search across every US listing**, not just the 60 local names.
- **The news wire** behind search's News group.
- **Company fundamentals** — market cap, P/E, EPS, dividend yield, beta, the
  52-week range, average volume, and the trailing return windows on Overview.
- **Analyst coverage** — the buy/hold/sell distribution and the consensus
  verdict, on both Overview and Sentiment.
- **The next earnings date.**
- **The News tab** — real articles for the selected symbol, each linking to its
  publisher.

### What stays simulated, and why

Not an oversight in any of these cases — each names an endpoint this vendor
won't sell on the free tier, or doesn't carry at all:

| Still simulated | Because |
| --- | --- |
| 12-month price target and upside | `/stock/price-target` is premium |
| Crowd bull/bear, fear & greed, social buzz | `/stock/social-sentiment` is premium |
| Forward P/E and PEG | estimates endpoints are premium |
| The seven checks on Signals | `/indicator` and `/scan/*` are premium |
| Short interest, put/call, implied vol, the whole option chain | Finnhub carries no options data on any tier |
| The price chart's history | `/stock/candle` is premium — the chart is a TradingView embed fetching its own data |

Because the panels are now genuinely mixed, the disclosure is per field rather
than one chip. Simulated values in the stat grids carry a dotted underline, and
wholly simulated blocks carry a small `sim` tag; both have a tooltip. The top
bar's chip narrowed from `SIM DATA` to `SIM TARGETS` to match.

It is only safe to remove when nothing on screen is simulated any more, which on
this tier it never is.

### Coverage: search finds more than the terminal opens

Lookup reaches every US listing. The terminal is built from `mock/db.ts` and has
full data for 13 names. Search shows the difference rather than hiding it:

- **Symbols** — modelled names. Priced, and ↵ opens the terminal.
- **Listings** — everything else. A real price and nothing more; the rows are
  dimmed and don't run, same as uncovered tiles in the market map.

That gap is now narrower than it looks. The fundamentals, profile and ratings
endpoints are per-symbol and free, so most of what the terminal shows could be
fetched for any listing. What couldn't is the option chain and the seven checks.
Opening the terminal to arbitrary symbols is therefore a routing and gating
decision now, not a data one — deliberately left alone here.

### Rate limits

Free tier is **60 REST calls a minute**. The app is built to stay under it:

| What | Cost |
| --- | --- |
| Snapshot refresh (polling, no stream) | 13 calls / 30s ≈ 26/min |
| Search lookup | 1 per *settled* query — 180ms debounce, cached, and queries under 2 characters never leave the browser |
| Pricing search rows | ≤ 4 per settled query, and no symbol re-fetched within 60s |
| News wire | 1 per overlay open, cached 5 minutes |
| Opening a terminal | 5, once per symbol — held 6 hours, news refreshed after 10 minutes |

The company record is the one thing here that is fetched once and kept. It can
afford to be, because none of it ticks: a P/E is the same figure a minute later,
so re-fetching it would spend budget the price poll needs.

If you widen coverage past ~25 symbols, revisit `POLL_MS` and `PRIME_MAX` in
`src/lib/state/live.svelte.ts`, and `STATIC_TTL_MS` in
`src/lib/state/company.svelte.ts`.

### Troubleshooting

Errors carry Finnhub's own explanation into the UI — the status chip's tooltip
and search's footer both show it.

| Symptom | Cause | Fix |
| --- | --- | --- |
| `401: Invalid API key.` | Key wrong, or `.env` not picked up | Check `.env`, restart the dev server |
| `401: Please use an API key.` | `VITE_FINNHUB_KEY` empty | Set it |
| `403` | Key is valid but the endpoint isn't on your tier | Check the dashboard; the app degrades rather than breaking |
| `429` | Over 60 calls/minute | Wait a minute; see the table above |
| Stale banner, everything at 45% | A refresh failed outright | Hover the chip for the reason; the banner's Retry re-fetches |
| Prices never tick, chip says `DELAYED PX` | No websocket entitlement, or market closed | Expected — it polls |

### Deploying — read this before you do

`VITE_FEED_MODE=direct` **ships the key to the browser.** Anyone who loads the
page can read it. That is acceptable for a free-tier key with no card attached
and nothing else.

It is not acceptable for a metered key. The escape hatch is
`VITE_FEED_MODE=proxy`, which points every request at `/api/feed/*` on your own
origin so the route can attach the key server-side.

**That route does not exist yet.** Switching the flag alone will break the feed.
Using proxy mode means:

1. Swapping `@sveltejs/adapter-static` for `adapter-node` (or Vercel/Netlify).
2. Writing `src/routes/api/feed/[...path]/+server.ts` to forward to Finnhub with
   the key attached from a *non*-`VITE_` env var.
3. Accepting that streaming stops — a proxied websocket needs a relay process,
   not a request handler, so the app falls back to 30s polling.

No call site knows which mode is active, so nothing else changes.

---

## TradingView

**Nothing to set up.** No account, no API key, no package to install.

`src/lib/terminal/chart/TradingViewChart.svelte` injects TradingView's free
Advanced Chart embed — a `<script>` from `s3.tradingview.com` that renders an
iframe. It fetches its own market data; it does not use your Finnhub key, and it
works whether or not you have one.

### What it does need

- **Network access to `s3.tradingview.com`.** If the chart pane is blank, that
  script is being blocked — ad-blockers and privacy extensions are the usual
  cause, and a strict `Content-Security-Policy` will do it too. Check the
  browser console for a blocked-resource error before suspecting the app.
- **An iframe.** The chart is not our DOM, so nothing inside it can be styled,
  read, or driven from the app. Colours are passed in as widget config
  (`backgroundColor`, `gridColor`) to match the frame — hardcoded to the dark
  tokens in that file. A light theme means passing `theme: 'light'` and the
  light token values.

### Known gaps

- **Attribution is missing.** TradingView's official snippet includes a
  `tradingview-widget-copyright` block linking back to them, and this
  implementation drops it. Their embed terms ask for it — worth confirming
  against the current terms before this goes anywhere public.
- **Symbols are passed bare** (`NVDA`, not `NASDAQ:NVDA`), so TradingView picks
  the exchange. That's fine for the 13 covered names. If the terminal ever opens
  arbitrary symbols, an exchange prefix will be needed to avoid resolving to the
  wrong listing.
- **Range changes rebuild the widget** rather than updating it. The embed has no
  reactive API, so switching 1D→5D tears down and re-mounts. A brief flash there
  is expected, not a bug.

---

## Commands

```bash
npm install
npm run dev          # http://localhost:5173
npm run check        # svelte-check — types and Svelte diagnostics
npm run check:feed   # live endpoint check (needs a key)
npm run build        # static build into build/
npm run preview      # serve the build
```

## Where the detail lives

- `src/lib/data/README.md` — the provider seam, what's real in which state,
  rate limits, and the key problem in full.
- `src/lib/state/README.md` — how the async lookup stays out of the render path.
- `README.md` — the project as a whole, and the deliberate gaps.
