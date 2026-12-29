# Real-Time Prices: Feed Research, Licensing & SSE Design

Status: **Research complete; Path 1 approved for implementation** (owner, 29 December 2026). Stripe billing remains off (`meridianstock.app` charges nothing today), so **Path 1** — an HTTP/2 Server-Sent Events stream (`GET /api/stream`) backed by a bounded 4-second Nasdaq Last Sale hot lane in `src/lib/server/prices.ts` — will be built now. **Path 2** — Tiingo's `24x5 Consolidated Real-time` WebSocket firehose under `Base Equities Redistribution` ($250/month for startups, $0 exchange fees) — is recorded here as the drop-in commercial upgrade before turning on live Stripe revenue.

---

## 1. Where Latency Comes From Today

Unlike the retired Cboe feed (which ran a fixed ~15-minute delay, measured in [screener-whole-market.md](screener-whole-market.md)), Meridian's current upstream (`api.nasdaq.com/api/quote/watchlist`) **already serves real-time Nasdaq Last Sale (NLS) prices** (0-minute exchange delay across Nasdaq and FINRA/Nasdaq TRF prints, NYSE listings included; only index values such as COMP/NDX carry a 1-minute delay). Even `nasdaq.com`'s own quote bar updates by polling every 3 seconds.

Meridian feels 20–40 seconds behind today purely because of **two unaligned 20-second polling intervals**:

| Stage | Current Mechanism | Added Latency | Module |
| --- | --- | --- | --- |
| **1. Exchange -> Nasdaq API** | Nasdaq Last Sale (NLS / FINRA-Nasdaq TRF) | **~0–2 s** | `src/lib/server/sources/nasdaq.ts` (`quoteBatch`) |
| **2. Nasdaq -> Meridian VM** | 2-tier batch sweep: **20 s** fast (~1,024 names, ~4.5 s sweep) · **5 min** slow (~4,300 names) | **0–20 s** (fast) / **0–300 s** (slow) | `src/lib/server/prices.ts` |
| **3. Route Cache** | `GET /api/snapshots` (`maxAge: 15, swr: 60`) | **0–15 s** (if edge-cached) | `src/routes/api/snapshots/+server.ts` |
| **4. Meridian VM -> Browser** | Fixed `setInterval` HTTP poll every **20 s** (`POLL_MS = 20_000`) | **0–20 s** | `src/lib/state/live.svelte.ts` |
| **Total End-to-End** | Unaligned server sweep + client poll | **Avg ~20 s, worst ~40 s** (fast) · **up to ~5m 20s** (unpromoted watchlist rows) | — |

### What Already Exists on the Client

- **Streaming seam:** `MarketDataProvider.stream` (`src/lib/data/provider.ts`) and `LiveFeed.#openStream` (`src/lib/state/live.svelte.ts`) are already wired. When `provider.stream` emits ticks, `LiveFeed` stops its 20-second HTTP poll, updates `snapshots` and `.tick-flash` sequences, and falls back to REST polling if the stream drops.
- **Visual surfaces:** `QuoteHeader.svelte` pins the big headline figure to spot and animates live changes through `NumberFlow` rolling odometer digit reels (#500, #543), `WatchlistRow`/`ScreenerRow` flash `.tick-flash`, and `PriceChart.svelte` morphs its SVG curve into a live pulsing comet endpoint (#501).

---

## 2. Constraints Any Real-Time Feed Must Satisfy

1. **Whole-market consistency (~5,300 listings):** `src/lib/server/prices.ts` is the single shared price source for the Terminal header/chart, the TopBar market tape, the 50-row Watchlist rail, the 503-member S&P 500 Market Map & Movers, and the ~5,300-row in-memory Screener ([docs/data-stores.md](../docs/data-stores.md)). A vendor capped at 30–50 symbols cannot replace the price store alone without causing two surfaces to disagree on one ticker's price.
2. **O(1) upstream load & server-held credentials:** Meridian runs as one long-lived Node process on a single Compute Engine `e2-small` VM behind Caddy (`deploy/vm/meridian-vm.sh`). Upstream polls and WebSockets must terminate on the server and fan out in memory so 1 reader and 10,000 readers place identical load on upstreams, and no API key ever ships in client JavaScript.
3. **Regular-session headline vs. extended/overnight discipline:** Outside `09:30–16:00 ET` (pre-market, after-hours, and the `21:00–04:00 ET` Night Session), the headline, rail, map, movers, and screener lock to the **official regular close**, while extended/night prints stay strictly on the header's second line and the grey `1D` chart line (`src/lib/domain/priceStore.ts`).
4. **No anti-bot circumvention:** Per [docs/data-stores.md](../docs/data-stores.md), no proxy rotation, TLS fingerprint spoofing, stealth browsers, or rate-limit evasion.

---

## 3. Market-Data Vendor & Legal Display Rights Audit (29 December 2026)

Exchanges and vendors treat showing intraday or delayed (<24-hour-old) prices to any website visitor outside your own legal entity — free or paid — as **external distribution (redistribution)**. Self-serve "individual/personal" API plans ($0–$199/mo) contractually forbid showing prices to third-party visitors.

| Option / Vendor | Monthly Cost (Public Display) | Dev / Personal Tier | Underlying Data & Latency | Coverage & Sessions | Legal Display Rights? | Fit for Meridian |
| --- | --- | --- | --- | --- | --- | --- |
| **Path 1: Nasdaq NLS + Meridian SSE & Hot Lane** *(Chosen now, while free)* | **$0/mo** | **$0/mo** (keyless) | Nasdaq Last Sale (NLS) batch REST polled every **4 s** for active hot symbols + **25 s / 5 min** sweeps | **All ~5,300 listings** + ETFs; regular, extended, night | **No** (unofficial public web feed; no distributor agreement) | **Best $0 immediate path** while Stripe is off; zero setup for clones; cuts open-terminal lag from ~40 s to ~2–4 s |
| **Path 2: Tiingo `24x5 Consolidated` (`Base Equities Redistribution`)** *(Commercial upgrade)* | **$250/mo** (Startup) · $500/mo (Enterprise) + **$0 exchange fees** | **$0/mo** Starter (500 syms/mo + WS) · **$30/mo** Power (all syms + WS) | Multi-venue derived reference price (`tngoLast`), **~250 ms** WebSocket firehose + batch REST | **All US stocks & ETFs** (~8,000+), **24x5** (Sun 20:00 – Fri 20:00 ET) | **Yes** at $250/mo (venue-approved derived data; no exchange contracts, user forms, or per-seat fees). **No** at $0–$50/mo (internal use only) | **Best licensed path** (~7x–18x cheaper than Databento/Massive; also bundles licensed EOD bars, splits & dividends) |
| **Twelve Data (`Venture` + Exchange Add-on)** | **$149–$499/mo** ($124–$414 annual) + **$49–$200/mo** US Equities/IEX distribution add-on | $0 trial (8 WS) · $29–$99/mo personal | Real-time US equities WebSocket | **500 WS symbols** ($149) to **2,500 WS symbols** ($499); pre/post included | **Yes** (with Venture + exchange distribution add-on) | **Viable runner-up**, but WS symbol credit cap prevents a 5,300-symbol firehose |
| **Databento (`EQUS.MINI` Plus)** | **$1,750/mo** ($21k/yr, annual contract) + **$0 exchange fees** | $125 credit (hist) · **$199/mo** Standard (live, up to 2 devices) | Consolidated feed across 15 exchanges + 30 ATSs, sub-100 ms | **All 20,000+ US equities**, 23/5 including overnight | **Yes** on Plus ($1,750/mo); **No** on Standard ($199/mo) | **Institutional upgrade** once Plus revenue scales past ~1,000 subscribers |
| **Massive** *(formerly Polygon.io)* | **$2,499/mo** (Business FMV derived) to **$4,498/mo** + exchange fees | **$199/mo** Stocks Advanced (individual use only) | Streaming Fair Market Value or full SIP / Nasdaq Basic WebSocket | **All US tickers**, 04:00–20:00 ET | **Yes** on Business ($2,499+/mo); **No** on Advanced ($199/mo) | **Too expensive** early on ($30k–$54k/yr vs. Tiingo's $3k/yr for the same derived-data legal model) |
| **Bring-Your-Own-Key (BYOK)** *(Tiingo Developer Program)* | **$0/mo** to Meridian | User's own **$0/mo** free Tiingo token | ~250 ms WebSocket (`24x5 Consolidated`) | Up to 500 symbols/mo on user's free token | **Yes** — Tiingo's Developer Program explicitly allows software where each user supplies their own token | **Optional power-user bridge**, but cannot replace Meridian's zero-setup default |
| **Pyth Network (`Hermes` / `Pyth Pro`)** *(Live-tested 29 Dec 2026)* | Custom **Business** plan (Personal WS starts at **$799/mo** Elite) | Free tier is **15-min delayed** (no REST/WS) | First-party market-maker aggregate mid-price | **1,071** `Equity.US.*/USD` feeds (missing ~4,200 Meridian stocks) | **No free live equities:** `hermes.pyth.network` answers **`HTTP 401 unauthorized`** (`pyth-split-version`) on `Equity.US.*` | **Ruled out** — public free equity stream shut off in 2026; partial universe |
| **Alpaca Market Data** | Not offered (unless FINRA Broker Partner) | **$0/mo** (IEX, 30 WS) · **$99/mo** (SIP) | IEX or full SIP WebSocket | All US equities (30 WS on free) | **No** — Alpaca confirmed (Sept 2026) data cannot be displayed to third-party app/scanner users | **Ruled out** for server feed |
| **Direct IEX Exchange (`TOPS`)** | **$1,000/mo** (effective 1 Oct 2026, `SR-IEX-2026-18`) + vendor | Via Tiingo/Alpaca | Single-exchange IEX (~3.8% US volume; thin names lag minutes) | ~4,000 quoted daily, 08:00–17:00 ET | **Yes** with signed IEX Market Data Agreement + $1,000/mo | **Superseded** by Tiingo `24x5` ($250/mo, multi-venue, no IEX agreement) |
| **EODHD / Finnhub / FMP** | Custom Enterprise ($2,499+/mo or quote) | $30–$200/mo personal | EODHD personal WS is Cboe EDGX only (50 syms); Finnhub/FMP custom | 50 WS syms default on EODHD; custom on Enterprise | **Enterprise only** (all self-serve tiers are personal use) | **Poor fit** vs. Tiingo or Databento |
| **Yahoo Finance (`streamer.finance.yahoo.com`)** | $0 (unofficial scrape) | $0 | Unofficial base64 protobuf WebSocket | Subscribed tickers | **No** — violates Yahoo ToS; frequent datacenter IP blocks | **Ruled out** — fragile, unlicensed, unnecessary |

---

## 4. Risk Profile: Path 1 While Free vs. Turning On Live Stripe

While Stripe is off (`STRIPE_SECRET_KEY` unset) and Meridian charges nothing, Path 1 carries the same low-profile posture Meridian already runs today — and never puts a signed personal vendor key (such as a $0/$30 Tiingo self-serve key) on a public multi-user site where vendor telemetry would immediately flag redistribution.

If **live Stripe billing (`Meridian Plus`, $2/mo · $20/yr)** were turned on while still serving unlicensed Path 1 Nasdaq quotes, Meridian would cross into **commercial market-data redistribution**. The real-world downside ladder is recorded here so the commercial transition is deliberate:

1. **Overnight upstream blackout (~85% of real incidents):** Akamai/Nasdaq blocks the single GCE VM IP or adds a JS challenge — as Cboe did on 25 November 2026. Because `nasdaq.ts` feeds not only live prices and charts but also two paid Plus tabs (Ownership's 13F/Form 4 tables and Earnings' surprise history), an outage breaks paid features. Impatient subscribers who dispute a $2 card charge instead of emailing trigger a **non-refundable $15 Stripe chargeback fee** per dispute (and >1% dispute rate threatens Stripe account standing).
2. **Cease & Desist + retroactive back-billing demand:** Exchanges (Nasdaq, NYSE, OPRA) and audit firms (e.g. TRG Screen) enforce unlicensed commercial display once a product gains public visibility (viral X/HN/Reddit traffic or competitor tips). Retroactive fee demands are calculated from **official exchange distributor fee schedules** (~$1,500–$5,000/mo for Nasdaq Last Sale/Basic web display; ~$1,500/mo flat for OPRA options), **not** capped at Stripe profit. Against an uncontracted solo developer with negligible revenue who immediately complies and removes the feed, step 1 is almost always a takedown demand rather than federal litigation — but legal counsel to respond still costs $3,000–$10,000.
3. **Platform suspension (Stripe / GCP):** Formal IP/abuse notices to Google Cloud Abuse or Stripe can suspend outbound VM traffic or place Stripe payouts into a 90–180 day reserve.
4. **Civil litigation & personal liability (ignoring a C&D, evading blocks, or operating without an LLC):** Continuing after a C&D or rotating IPs past a block creates civil exposure (breach of terms, trespass to chattels, New York "hot-news" misappropriation, and post-revocation CFAA claims). Furthermore, running Stripe as an **unincorporated sole proprietor (individual SSN)** exposes personal bank accounts and savings to *any* business claim (including an angry trader suing over Signal Read, see [MONETIZATION.md](../MONETIZATION.md)).

### Standing Commercial Guardrails

- **While free (now):** Ship **Path 1** (`GET /api/stream` + 4 s Nasdaq hot lane). Never deploy a personal/internal-use vendor API key to a public multi-user URL.
- **Before turning on live Stripe (`sk_live_`):**
  1. Register an **LLC** (with its own EIN and bank account for Stripe) so personal assets are ring-fenced.
  2. Keep quotes/charts free (as [design/plus.md](plus.md) specifies) and **never advertise "real-time Nasdaq quotes"** while on Path 1.
  3. Obey any block or takedown notice immediately — never rotate IPs or evade rate limits.
  4. Switch `prices.ts` onto **Path 2 (Tiingo `Base Equities Redistribution`, $250/mo Startup)** via `TIINGO_API_KEY` as soon as commercial traction or revenue (~150 annual Plus subscribers = $3,000/yr break-even) justifies locking in legal display rights and SLA uptime.

---

## 5. Path 1 Technical Design: SSE Push + Bounded 4-Second Nasdaq Hot Lane

### Architecture Overview

```mermaid
flowchart LR
  subgraph Upstream
    NQ["api.nasdaq.com/api/quote/watchlist<br/>(Real-time NLS, mixed stocks + ETFs, 20/req)"]
  end
  subgraph VM["Meridian Node Server (1 GCE e2-small VM)"]
    Hot["Hot Lane (every 4 s, regular session only)<br/>≤ 2 batches (40 active focused/tape syms)<br/>0 req/s idle · 0.25–0.50 req/s active"]
    Fast["Fast Sweep (every 25 s)<br/>~1,024 top + S&P 500 + promoted<br/>~2.08 req/s"]
    Slow["Slow Sweep (every 5 min)<br/>~4,300 remaining listings<br/>~0.72 req/s"]
    Store[("PriceStore + Broadcaster<br/>(src/lib/server/prices.ts)")]
  end
  subgraph Browsers["Connected Browsers (1 to 10,000+)"]
    SSE["GET /api/stream?symbols=...&hot=...<br/>(HTTP/2 SSE, 500 ms coalesced)"]
    Live["LiveFeed (src/lib/state/live.svelte.ts)<br/>QuoteHeader NumberFlow + PriceChart Comet"]
  end

  NQ --> Hot & Fast & Slow
  Hot & Fast & Slow --> Store
  Store -- "push ApiPriceTick on price/basis change" --> SSE
  SSE --> Live
```

### 1. Request Budget: Zero Net Increase on Nasdaq

Today `prices.ts` spends `52 / 20s = 2.60 req/s` (fast) + `216 / 300s = 0.72 req/s` (slow) = **`3.32 req/s`** throughout the regular session, whether anyone is watching or not.

With Path 1:
- **`PRICE_STORE_HOT_MS` (default `4_000` ms, min `2_000` ms):** Sweeps **only** during the regular session (`live === true`) and **only** while at least one SSE client is connected with hot symbols (`0 req/s` when no browser tab is open, `0 req/s` outside `09:30–16:00 ET`).
- **`HOT_MAX = 40` symbols per hot tick (at most 2 `quoteBatch` requests):** Because `nasdaq.quoteBatch` accepts mixed asset classes (`spy|etf` alongside `nvda|stocks` in one 20-symbol request), 1 to 16 open terminal symbols plus the 4 TopBar index funds (`SPY`, `QQQ`, `DIA`, `IWM`) fit into **1 request every 4 seconds (`0.25 req/s`)**; up to 36 distinct open terminal symbols plus the 4 index funds fit into **2 requests every 4 seconds (`0.50 req/s`)**. If more than `HOT_MAX` distinct hot symbols are open simultaneously across visitors, the hot planner rotates oldest-checked first (`domain/priceStream.ts`) so Nasdaq load **never** grows past `0.50 req/s`.
- **`PRICE_STORE_FAST_MS` nudged from `20_000` to `25_000` ms:** Reduces background fast-tier load from `2.60 req/s` to **`2.08 req/s`** (`-0.52 req/s`), more than paying for the entire hot lane:
  - **No active viewers:** `2.80 req/s` (16% lower than today).
  - **1–16 distinct open terminal symbols:** `3.05 req/s` (8% lower than today).
  - **17–40+ distinct open terminal symbols (ceiling):** `3.30 req/s` (at or below today's `3.32 req/s`).
- **Priority in `Lane`:** Hot batches push at `priority: 0` (with `#prime`), `fast` at `priority: 1`, `slow` at `priority: 2`, sharing the same `PRICE_STORE_GATE_SHARE` (`0.5` = 5 starts/s, 4 in flight) and obeying `GateClosed` cool-downs immediately without retry.

### 2. Separating Subscribed Symbols (`symbols`) from Hot-Polled Symbols (`hot`)

Per the standing owner rule in [docs/data-stores.md](../docs/data-stores.md) (*"a watchlist name is not promoted — if their watchlist contains slow stocks, then that's fine to have stale price"*), **not every symbol on an SSE stream belongs in the 4-second hot lane**:

- **`symbols` (up to `STREAM_SYMBOLS_MAX = 80`):** Every symbol the tab tracks — the open terminal symbol, the TopBar index funds, the sector fund, and the active watchlist (up to 50 rows). Whenever **any** sweep (`hot`, `fast`, or `slow`) changes a subscribed symbol's `px`, `pct`, `basis`, or `closeDate`, the server pushes an `ApiPriceTick` immediately over SSE. That lets `LiveFeed` turn off its 20-second `/api/snapshots` polling loop completely while watchlist rows still update the instant their `25 s` or `5 min` sweep lands.
- **`hot` (subset of `symbols`, up to `STREAM_HOT_MAX = 8` per connection):** Only the **open terminal symbol** (when viewing `/terminal/[[symbol]]`) and the **TopBar market-tape index funds** (`SPY`, `QQQ`, `DIA`, `IWM`). A single reader with 50 small-cap watchlist stocks promotes at most 5 symbols into the 4-second hot pool, never starving other readers' open terminals.
- **Effective `refreshMs` disclosure:** When `PriceStore.price(symbol)` or a streamed `ApiPriceTick` answers for a symbol currently in the active hot pool during `live`, `cadenceMs` / `refreshMs` reports the effective hot cadence (`4_000` ms — or the rotated cadence `ceil(hotPool / HOT_MAX) * hotMs` when `hotPool > HOT_MAX`). `domain/priceStamp.ts` already formats `4_000` ms as `"As of 11:32:05 AM PST · refreshes every 4s"`, and drops back to `"refreshes every 25s"` or `"Close · ..."` automatically when no longer hot or after the close.

### 3. Wire Contract (`src/lib/data/api.ts`) & SSE Endpoint (`GET /api/stream`)

```ts
export interface ApiPriceTick {
	symbol: string;
	px: number;
	pct?: number;
	prevClose?: number;
	volume?: number;
	basis: 'live' | 'close';
	closeDate?: string;
	refreshMs?: number;
	at: number;
}
```

Why `ApiPriceTick` carries `pct`, `prevClose`, `basis`, `closeDate`, and `refreshMs` rather than `{ symbol, px, at }` alone:
- **Session-boundary accuracy (`09:30 ET` open & `16:00 ET` close):** A tab opened at `09:28 ET` holds a snapshot with `basis: 'close'` and *yesterday's* `prevClose`. At `09:30 ET`, computing `(px - prev.prevClose) / prev.prevClose` on the client would measure Monday's live price against Thursday's close and leave `basis` stuck on `'close'`. Sending `PriceStore`'s authoritative `basis`, `pct`, `prevClose`, `closeDate`, and `refreshMs` keeps every transition exact without extra HTTP round trips.

`GET /api/stream?symbols=NVDA,SPY,QQQ&hot=NVDA,SPY,QQQ`:
- **Validation:** Rejects empty `symbols`, any malformed ticker token, `symbols.length > 80`, `hot.length > 8`, or any `hot` symbol not present in `symbols` with **`404`** (matching Meridian's strict input rule).
- **Headers for Caddy 2.10 (`deploy/vm/meridian-vm.sh`):**
  - `Content-Type: text/event-stream; charset=utf-8`
  - `Cache-Control: private, no-cache, no-store, no-transform` (`no-transform` prevents proxy/compression buffering under Caddy's `encode zstd gzip`, while Caddy multiplexes streams cleanly over HTTP/2 and HTTP/3)
  - `X-Accel-Buffering: no`
- **Framing & coalescing:**
  - On connect (after `await prices.ready()`), immediately emits an initial `event: tick\ndata: <JSON ApiPriceTick[]>\n\n` batch for any requested `symbols` already held in `prices.ts`, seeding/freshening the client right away.
  - Subsequent updates from `prices.subscribe(...)` coalesce per connection in a **`500 ms` flush window** (`event: tick\ndata: <JSON ApiPriceTick[]>\n\n`) so bursts of sweep completions arrive as one batched array frame rather than 50 individual DOM flushes.
  - Emits `: ping\n\n` every **`20_000` ms** to keep proxies and mobile networks alive.
  - Caps concurrent SSE connections per client IP (e.g. `MAX_STREAMS_PER_IP = 12`, answering `429` above it) and unsubscribes deterministically on `request.signal` abort / `ReadableStream.cancel()`.

### 4. Client Lifecycle (`meridian.ts` & `live.svelte.ts`)

1. **`meridian.stream(symbols, onTrade, onStatus, options?)`:** Opens `EventSource(API.stream(symbols, hot))`, forwards `open` -> `onStatus('open')`, parses `tick` batches into `onTrade(ticks)`, and on `error` signals `onStatus('error')` so `LiveFeed` resumes its REST fallback poll while `EventSource` reconnects (or closes cleanly on teardown).
2. **Coalesced stream reopen (`50 ms` debounce):** During mount and route transitions (`/terminal/AAPL` -> `/terminal/NVDA`), `untrack`, `track`, and `hold` fire across multiple Svelte `$effect`s in the same frame. Debouncing `#reopenStream()` by `50 ms` prevents opening and immediately aborting intermediate `EventSource` connections.
3. **Hidden-tab idle disconnect (`60 s`):** Today `LiveFeed.#onVisibility` leaves a stream open indefinitely when `document.hidden` is true. With a server hot lane driven by active SSE connections, an abandoned background tab should not keep polling Nasdaq every 4 seconds all day. When `document.hidden` stays true for **`60_000` ms**, `LiveFeed` closes the stream; when the tab becomes visible again, it immediately runs `refresh()` (if due) and reopens the stream.
4. **Hot-symbol ownership on the client:** `LiveFeed` adds a `focus(owner, symbols)` / `unfocus(owner)` (or `hot` flag on `hold`) used **only** by the open terminal page (`[symbol]`) and `TopBar`'s 4 index funds, keeping watchlist rows subscribed for push without marking them `hot`.

### 5. Future Path 2 Seam (`TIINGO_API_KEY`)

Because browser clients only speak `GET /api/stream` (`ApiPriceTick[]`) to Meridian's server, upgrading to **Path 2 (Tiingo `24x5 Consolidated` WebSocket firehose)** later touches **zero client or route files**: an optional `src/lib/server/sources/tiingo.ts` module connects `wss://api.tiingo.com/equity/intraday` when `TIINGO_API_KEY` is set, feeds updates into `PriceStore`'s in-memory map and broadcaster (throttled to `500 ms` per symbol), and falls back to Nasdaq sweeps automatically when unset or disconnected.
