# Setup — external services

**There is nothing you have to set up.** `npm install && npm run dev` gives you
a fully live terminal. This file exists to say what it is talking to, how
current the prices are, and what to check when something looks wrong.

| Service | Account | Key | Cost | Needed |
| --- | --- | --- | --- | --- |
| **Nasdaq** — fundamentals, targets, short interest, bars, option chains, calendar, search, news, extended hours | no | no | free | no setup |
| **CNN** — Fear & Greed | no | no | free | no setup |
| **Stocktwits** — retail positioning | no | no | free | no setup |
| **SEC EDGAR** — filed income statements and headquarters, behind `SEC_USER_AGENT` | no | no | free | **recommended** in production |
| **GDELT** — more news coverage, collected on a schedule | no | no | free, cite and link | **optional**: production collects it with `deploy/collect-news.sh` |
| **House Clerk** — members' periodic transaction reports, collected on a schedule | no | no | free, public filings | **optional**: production collects them with `deploy/collect-politicians.sh` |
| **The pages in `scrape/targets.json`** — finviz's quote page for every listing, scraped daily | no | no | free, the targets' own terms | no setup: the server schedules it in production; `SCRAPE_SCHEDULE=off` stops it |
| **TradingView** — the old chart widget, behind `PUBLIC_TRADINGVIEW_CHART` | no | no | free embed | **optional** |
| **Cloudflare Web Analytics** — page views, behind `CF_BEACON_TOKEN` | yes | site token | free | **optional**, production only |
| **Gmail SMTP** — 08:00 PT daily product metrics email digest, behind `METRICS_SMTP_USER` / `METRICS_SMTP_PASS` | yes | App Password | free | **optional**: unset, metrics still collect and email stays off |
| **Stripe** — Meridian Plus: two prices, Checkout, the Customer Portal, one webhook | yes | yes | per charge | **optional**: unset, nothing is gated; [steps below](#meridian-plus--stripe) |

Meridian has two tiers, Free and Plus, $2 a month or $20 a year. Leave the
Stripe keys unset and billing stays off — **nothing is gated** and every
feature is free, which is how a clone runs and how production runs until the
owner adds the keys. See [Meridian Plus — Stripe](#meridian-plus--stripe)
below, [CLAUDE.md](CLAUDE.md#billing-meridian-plus) and `design/plus.md` §4.

## How current prices are

Prices stream over Server-Sent Events (`GET /api/stream`), pushed the moment a
server sweep updates a subscribed symbol, with automatic fallback to polling
`/api/snapshots` and `/api/extended` every 20 seconds whenever a stream is
unavailable or drops. The open terminal symbol and the TopBar market tape's
four index funds (`SPY`, `QQQ`, `DIA`, `IWM`) join a bounded 4-second Nasdaq
hot lane — streaming regular-session prints (`event: tick`) during regular
hours and extended-hours prints (`event: extended` across `pre`, `post`, and
`night` sessions) on the header's second line while the headline stays locked
to the last regular close. Background watchlist rows stay subscribed for push
on their normal tier sweep (25 seconds fast, 5 minutes slow), and hidden tabs
disconnect their stream after 60 seconds so idle windows stop driving hot
polls. Everything still terminates on our own server, so no third-party key
ever ships in the browser bundle.

There is no status chip. How current a price is, is said beside it — the
terminal header's line under the headline ("As of 11:32:05 AM PST · refreshes
every 4s" while hot, "refreshes every 25s" / "every 5 min" by tier, or
"Close · Wed, Nov 4" outside the session, with the second line's extended-hours
print stating its trade time and `"refreshes every 4s"` while streamed or its
REST cadence when polling), in your browser's time zone — and a failed refresh
raises the stale banner, whose tooltip carries the reason. Prices are Nasdaq's,
swept by the server's price store (`PRICE_STORE_HOT_MS`, `PRICE_STORE_FAST_MS`
/ `PRICE_STORE_SLOW_MS`, which the header's interval reads), and Nasdaq's
option chains are delayed at source anyway.

### The price store

`npm run dev` starts the server-side price store with the server: every
common-stock listing swept from Nasdaq in two background tiers (about 1,000
names every 25 seconds, the other ~4,300 every five minutes), plus a bounded
4-second hot lane (up to 40 distinct active symbols across connected SSE
clients during regular hours and extended `pre`/`post`/`night` windows, 0
requests/s when idle or during market pauses, weekends, and holidays), logging
one line a sweep — tier, duration, priced, failed, refused. There is no switch.
The first fast sweep lands about ten seconds after the first request;
`npm test` never starts it. The cadences are `PRICE_STORE_HOT_MS` (4 000 ms),
`PRICE_STORE_FAST_MS` (25 000 ms), `PRICE_STORE_SLOW_MS` (300 000 ms),
`PRICE_STORE_OUTSIDE_MS` (0: outside the session, capture the close once and
rest) and `PRICE_STORE_GATE_SHARE` (0.5 of the Nasdaq gate); see
`.env.example`. In the session it costs 2.8–3.3 Nasdaq requests a second at
most, whatever the number of readers.

## Checking it works

```bash
npm run check:api
```

This loads the app's own modules through Vite and puts every route and every
upstream on the wire, asserting shapes rather than values — an upstream renaming
a field is invisible to a test that supplies the field itself. It also loads the
whole state layer, which is what catches a circular import between the runes
stores or a module that throws while initialising. About 200 upstream requests.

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

### The SEC asks who you are

SEC EDGAR is the one upstream with written fair-access terms: at most ten
requests a second per client, and a `User-Agent` that names the requester and a
way to reach them. Meridian paces every SEC request at five a second through one
gate, and sends `SEC_USER_AGENT` as the `User-Agent`:

```bash
SEC_USER_AGENT="Meridian ops@your-domain.example" npm run dev
SEC_USER_AGENT="Meridian ops@your-domain.example" ./deploy/release.sh
```

Unset, it sends `Meridian (https://meridianstock.app)` — the site, no address —
and logs one warning when the server first reads the SEC. On 28 October 2026 the
SEC answered that fallback with a 200 on both hosts (`www.sec.gov` and
`data.sec.gov`), so a clone works without it; but the SEC can refuse an agent
with no contact at any time, with a 403 and a ten-minute block, so a deployment
should set its own. The Flow view then shows the SEC's refusal in its own words,
and the rest of the terminal is unaffected.

### GDELT is collected, not called

The News tab's extra coverage comes from GDELT's 15-minute Global Knowledge
Graph files, read by `POST /api/ingest/news` — never per request, because
GDELT's search API allows about one request every five seconds per address. In
production Cloud Scheduler calls it every fifteen minutes
(`./deploy/collect-news.sh`, after `./deploy/collect.sh` has set the
`INGEST_TOKEN`). On a laptop the route is open with no token set, so one run
can be made by hand:

```bash
curl -X POST http://localhost:5173/api/ingest/news
```

That reads the last two hours of files (~4 MB each) into the in-memory store,
which empties when the dev server stops. GDELT's terms are free use with a
citation and a link to gdeltproject.org; the News tab carries both.

### Congressional trades are collected, not called

The House's periodic transaction reports are one PDF per filing on the
Clerk's site, with nothing that answers per member or per ticker, so they are
read by `POST /api/ingest/politicians` — never per request. In production Cloud
Scheduler calls it at 08:20 and 20:20 New York time
(`./deploy/collect-politicians.sh`, after `./deploy/collect.sh` has set the
`INGEST_TOKEN`); that script also enables the Firestore TTL policies on
`expireAt` for `congressFilings`, `congressMonths`, `congressMemberYears` and
`congressMembers`, which keep six months. On a laptop, with no token set:

```bash
curl -X POST http://localhost:5173/api/ingest/politicians   # repeat until "backlog":0
```

Each run reads at most forty PDFs; the six months take about seven runs of
fifteen to twenty seconds, into the in-memory store, which empties when the
dev server stops. Paper filings are listed, never transcribed.

### The daily scrape runs itself

Every morning at 06:20 New York time the server reads every target in
`scrape/targets.json` — today finviz's quote page for every listing, about
5,300 pages at one a second, roughly ninety minutes — and replaces the last
run's documents (`scrapeRuns/{id}-latest-{n}` and the `{id}-latest` header).
There is no Cloud Scheduler job: the server's own timer runs it. A morning
the server is down for is skipped, not caught up, and nothing runs on start
or after a deploy. It is on in production only; `SCRAPE_SCHEDULE=off` stops it there, and
`SCRAPE_SCHEDULE=on` starts it anywhere else. To run it by hand:

```bash
curl -X POST http://localhost:5173/api/ingest/scrape   # 202; 409 while one is running
```

On a laptop with no `INGEST_TOKEN` the route is open; in production it takes
the token in `x-ingest-token`. A run by hand reads every target, so with the
checked-in file that is every finviz page: for a trial, point a temporary
targets file at a few symbols. Nothing reads a run back yet. The scraper says who it is, obeys
robots.txt, only connects to public addresses, and stores a page that blocks
it as blocked — see [CLAUDE.md](CLAUDE.md#the-daily-scrape).

### Daily product metrics & email digest

Every morning at **08:00 `America/Los_Angeles`**, the server formats yesterday's
`metricsDaily/{YYYY-MM-DD}` document with day-over-day (`vs yesterday`) and
7-day average (`vs 7d avg`) deltas plus the Top 10 viewed tickers, emails a
multipart plain-text + HTML digest via Gmail SMTP over TLS (`smtp.gmail.com:465`),
and stamps `emailedAt` for idempotency. If the process restarts at or after
08:00 PT, startup catch-up sends yesterday's report once if it was missed.

Email delivery is **optional**: without `METRICS_SMTP_USER` and
`METRICS_SMTP_PASS` (a 16-character Gmail App Password), metrics collection
stays active and the digest scheduler stays off. `METRICS_EMAIL_TO` overrides
the recipient (defaults to `METRICS_SMTP_USER`), `METRICS_DIGEST_SCHEDULE=on|off`
overrides the production-only default, and `METRICS_EXCLUDE_EMAILS` excludes
owner/internal addresses (defaults to `PLUS_PREVIEW`). To preview or trigger a
digest by hand (dry-run works even without SMTP credentials):

```bash
# Local dev (no INGEST_TOKEN required)
curl -X POST "http://localhost:5173/api/ingest/metrics-digest?dryRun=1"

# Production (requires x-ingest-token)
curl -X POST -H "x-ingest-token: $INGEST_TOKEN" \
  "https://meridianstock.app/api/ingest/metrics-digest?dryRun=1&date=2026-05-10"
```

### Costs worth knowing

| What | Cost |
| --- | --- |
| A snapshot refresh | 1 request per symbol, cached 15–20s server-side |
| Opening a terminal | 8 upstream reads for the company record, then held an hour |
| The option chain | ~700 KB from Nasdaq for a liquid name (AAPL's whole chain; ~2.5 MB for SPY) — fetched server-side and cached, which is why this cannot be a browser fetch |
| The screener's search | Nothing per search: every listing is joined in memory from the roster (1 read, 10 min), three exchange lists (6 h) and the price store |
| Screener columns | Nothing per visitor: a warmer reads ~8 requests a company for listings over $10B, hourly; fundamentals are held six hours, so later passes are mostly the daily bars |
| The crowd | 3 pages of 30 messages, cached 5 minutes |
| GDELT news | Nothing per visitor: one stored document per company, cached 2 minutes. The collection reads one 3–5 MB file every 15 minutes, and writes ~1,700 Firestore documents a day |
| Congressional trades | Nothing per visitor yet. The collection is one conditional request to the House Clerk twice a day when nothing is new, at most forty PDFs (~95 KB each) a run when something is, and under thirty Firestore writes a day |
| The Earnings tab's Flow view | 1 SEC read per name (70–550 KB gzipped), plus the ticker map once a day; cached 6 hours, read only while the Earnings tab is open. Its segments are 3 more per new filing — the folder's index (1 KB), the XBRL instance (40–340 KB gzipped) and the labels (60–140 KB) — or 5 for a fiscal Q4, which needs the third quarter's 10-Q too; each is reduced and held for a month, since a filing never changes. Banks are not read for segments |

If you widen the screener's hydration window, `HYDRATE` in
`src/lib/state/screener.svelte.ts` and `CONCURRENCY` in
`src/lib/server/screen.ts` are the two dials.

## Troubleshooting

Upstream failures carry their own explanation into the UI — the stale
banner's tooltip and search's footer both show it.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Option chain says "No listed options" | Most listings genuinely have none; Nasdaq answers "Options are not available for this symbol" for the rest | Expected. Try `AAPL`, `NVDA`, `TSLA`. |
| Crowd panel says "No tagged messages" | Nobody is posting about that ticker | Expected for a quiet name. |
| Screener P/E and RSI columns are dashes | Below $10B they are never read; above it, the warmer has not reached the name yet after a restart | Expected — the footnote counts how many are read so far. |
| A stat is a dash and stays one | That upstream has no value for this listing | Expected. An ETF has no P/E; a young listing has no beta. |
| Stale banner, everything at 45% | A snapshot refresh failed outright | Hover the banner for the reason; its Retry re-fetches. |
| Prices move only every 25 seconds, or every 5 minutes for a small name | That is its background tier's cadence; the open terminal symbol and TopBar index funds refresh on the 4-second hot lane during regular and extended (`pre`/`post`/`night`) hours, and the line under the price says which | Expected — SSE pushes each sweep as it lands (or polls every 20s if disconnected). |
| Chart says "No price history" | The bars endpoint answered with none for this listing | Expected for a brand-new listing; otherwise check `/api/bars/SYMBOL`. |
| Chart pane is blank with `PUBLIC_TRADINGVIEW_CHART=on` | `s3.tradingview.com` is blocked | Ad-blockers and strict CSPs do this. Check the console for a blocked resource. |
| Cloudflare Web Analytics shows 0 visits | The site is set to "Automatic setup", which needs a proxied record; ours is DNS-only | Switch it to JS snippet, then `CF_BEACON_TOKEN=<its token> ./deploy/release.sh`. View source should then show `cloudflareinsights`. |
| `429` from an upstream | Cache was cold and something hammered it | Wait; the TTL cache absorbs the next pass. |

## The price chart

**Nothing to set up.** By default Meridian draws the chart itself
(`src/lib/terminal/chart/PriceChart.svelte`): a line of closing prices in plain
SVG, from the same `/api/bars` the toolbar readout and the checks read. No
charting library, so no licence notice and no credit to display.

| Range | Points | Measured from |
| --- | --- | --- |
| `1D` | Five-minute closes, 09:30–16:00 ET | the previous session's close, drawn dashed |
| `5D` | Five daily closes | the first of them |
| `1M`–`5Y` | Daily closes | the first of them |

The line is green or red by where it ends against that baseline. While the
market is open, its last point moves with the streamed live price.

### The TradingView widget, behind a flag

```bash
PUBLIC_TRADINGVIEW_CHART=on npm run dev
```

In production, `PUBLIC_TRADINGVIEW_CHART=on ./deploy/release.sh` sets it on the
server, and later releases keep it until you export it empty. It is read at runtime, so switching needs a page reload and no
rebuild. `on`, `true`, `1` and `yes` turn it on; unset, `off`, `false`, `0` and
`no` leave it off; anything else logs a warning and draws Meridian's chart.

`src/lib/terminal/chart/TradingViewChart.svelte` then injects the free Advanced
Chart embed — a `<script>` from `s3.tradingview.com` that renders an iframe. It
fetches its own market data, which the widget itself labels delayed, and does
not use any of the sources above.

### Known gaps in widget mode

- **Attribution is missing.** TradingView's official snippet includes a
  `tradingview-widget-copyright` block linking back to them, and this
  implementation drops it. Their embed terms ask for it — worth confirming
  against current terms before this goes anywhere public.
- **Nothing inside it is readable.** It is an iframe, so the app cannot style it,
  read its bars, or drive it. The toolbar's OHLC readout and the checks still
  come from our own bars, so in this mode they can disagree with the chart.
- **Symbols are passed bare** (`NVDA`, not `NASDAQ:NVDA`), so TradingView picks
  the exchange. Now that the terminal opens arbitrary symbols, an exchange prefix
  would be the safer choice — `ApiCompany.exchange` carries what is needed.
- **Range changes rebuild the widget** rather than updating it. The embed has no
  reactive API, so switching 1D→5D tears down and re-mounts. A brief flash is
  expected.

## Account mail

Accounts need no setup in development: the in-memory driver logs each mail's
link to the server console instead of sending it. In production Identity
Platform sends the mails, and two console settings decide where they land and
what they say ([deploy/README.md](deploy/README.md) has the commands):

- **The action URL** is `https://<your host>/account/action`. Identity Platform
  has one per project and links every account mail to it; the page dispatches
  on `mode` (`resetPassword`, `verifyEmail`, `verifyAndChangeEmail`,
  `recoverEmail`) and answers any other with a 404. The old action URL,
  `/reset`, redirects there with its query, so mails already sent still work.
- **The templates to enable:** *Password reset*, *Email address verification*
  (also sent to a new address before an email change) and *Email address
  change* (sent to the old address, carrying the link that reverts it).

## Meridian Plus — Stripe

**Test mode first.** Every step below is done in Stripe's test mode (the
dashboard's *Test mode* toggle, keys starting `sk_test_`) and the round trip
checked before any live value is made. Live mode repeats the dashboard steps —
the product, prices, webhook endpoint and portal settings are separate per
mode — and replaces all four variables. No key belongs in a file in this
repository, in a commit, or in a log.

**Without Stripe**, `BILLING_DRIVER=memory npm run dev` sells Plus to anyone who
asks: checkout settles in place, `/api/plus` answers USD 200 / 2000, and the
webhook verifies against the secret `whsec_memory`, so a signed test event can
be sent by hand. It refuses to start under `NODE_ENV=production`.

### In the Stripe dashboard

1. **Product** "Meridian Plus" with two recurring prices: **$2.00 / month** and
   **$20.00 / year** (USD). Copy each `price_…` id.
2. **Checkout branding** (Settings › Branding): name "Meridian", the wordmark
   as the logo, accent `#4fd6e8`, background `#151513`.
3. **Customer Portal** (Settings › Billing › Customer portal): allow updating
   the payment method, viewing invoices, switching between the two Plus
   prices, and cancelling **at the end of the billing period**. Default return
   URL `https://<your domain>/account#billing` (the app sends this on every
   session anyway).
4. **Webhook endpoint** `https://<your domain>/api/billing/webhook`, subscribed
   to exactly four events: `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted` and
   `customer.updated`. Copy its signing secret (`whsec_…`). Locally,
   `stripe listen --forward-to localhost:5173/api/billing/webhook` prints a
   secret of its own.
5. **Stripe Tax is optional.** The app sends no `automatic_tax` and draws no
   tax line; turning tax on later is its own small change.

### The variables

| Variable | Value | Where |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | `sk_test_…`, later `sk_live_…` | `.env` locally; VM metadata `env-STRIPE_SECRET_KEY` |
| `STRIPE_WEBHOOK_SECRET` | the endpoint's `whsec_…` | `.env`; `env-STRIPE_WEBHOOK_SECRET` |
| `STRIPE_PRICE_PLUS_MONTHLY` | the $2 price's `price_…` | `.env`; `env-STRIPE_PRICE_PLUS_MONTHLY` |
| `STRIPE_PRICE_PLUS_YEARLY` | the $20 price's `price_…` | `.env`; `env-STRIPE_PRICE_PLUS_YEARLY` |
| `SITE_URL` | the origin Stripe returns to | derived by the VM from its domain; `http://localhost:5173` in dev |
| `POSTER_TOKEN` | 32+ random characters | `env-POSTER_TOKEN`, **and** the GitHub Actions secret of the same name |
| `LAUNCH_OFFER` | `on`, or unset / `off` | `.env`; `env-LAUNCH_OFFER` |
| `LAUNCH_OFFER_UNTIL` | optional, `YYYY-MM-DD` — the offer's last day, New York, inclusive | `.env`; `env-LAUNCH_OFFER_UNTIL` |
| `PLUS_PREVIEW` | optional, comma-separated email addresses — the owner's preview of Plus without Stripe (below) | `.env`; `env-PLUS_PREVIEW` |

All four Stripe variables, or the driver is `off`. `BILLING_DRIVER=stripe`
with any missing refuses to start and names them. `STRIPE_PRICE_PRO`, the old
single price, is logged as retired and ignored. On the VM each is set with
`deploy/release.sh` ([deploy/README.md](deploy/README.md#turning-on-billing--meridian-plus)),
which refuses a partial set.

**The launch offer** (#366): `LAUNCH_OFFER=on` gives every account created
while it runs 90 days of Plus free with no card — a Stripe trial our server
creates at sign-up, cancelled by Stripe at its end unless a card is added. It
runs only while billing is on; with billing off the switch changes nothing.
`LAUNCH_OFFER_UNTIL` ends it after that New York date; unset, it has no end
and no screen says when it ends. Any other `LAUNCH_OFFER` value, or an end
date that is not a real `YYYY-MM-DD`, is logged and the offer is **off**.
Locally: `BILLING_DRIVER=memory LAUNCH_OFFER=on npm run dev`.

### Seeing Plus without Stripe

`PLUS_PREVIEW` is a comma-separated list of email addresses. Signed in as one
of them, **with the address verified**, the server answers that account as if
billing were on — whatever the Stripe keys say — and a "Preview" chip in the
bottom-left corner picks the state it answers for: **Free** (the locks, two
lists), **Plus**, **Trial** (with a last day, so the seven-day reminder can be
seen), **Past due**, **Plus ended** (lists 3–10 and notes kept behind the
lock) and **Visitor** (a signed-out reader's locks and buttons, while you stay
signed in), each with the launch offer on or off. The locks are the real
ones, answered by the server's same code; the prices are the memory
driver's $2 and $20.

It is safe to set in production, which is what it is for:

- Everyone else — signed out, unlisted, unverified — gets exactly today's
  answers, headers and cookies. `/api/billing/*` stays 404 while billing is
  off, and the memory driver still refuses production.
- The chosen state is a cookie in your browser (`plus-preview`), never the
  account: no subscription, no trial, no list or note is written.
  Unsetting the variable leaves the account as it was.
- Every answer the preview changes is `private, no-store`.
- Checkout never reaches Stripe: the upgrade sheet's continue switches the
  preview to Plus and shows the welcome page; Manage subscription and Keep
  Plus open a page that says it stands in for Stripe's portal.

Locally: `PLUS_PREVIEW=you@example.com npm run dev`, sign up as that address,
then open the verification link the memory driver logs to the console. On the
VM: `PLUS_PREVIEW=you@example.com ./deploy/release.sh`; export it empty to turn
it off.

### Checking the round trip (test mode)

With the test values set and the webhook endpoint (or `stripe listen`)
pointed at the server:

1. `GET /api/plus` answers `billable: true` and both prices from Stripe.
2. Signed in, Upgrade → monthly: Checkout shows the account's email, locked;
   card `4242 4242 4242 4242`. After paying, `/api/me` shows
   `subscription.status: "active"`, `interval: "month"` once the webhook has
   landed — not before.
3. The same with yearly, on a second account.
4. Portal → cancel: `cancelAtPeriodEnd: true`, access until the period end.
5. A failed renewal (the test clock, card `4000 0000 0000 0341`): `past_due`,
   and access kept.
6. Portal with `{ "flow": "payment_method_update" }` adds a card;
   `customer.updated` sets `cardOnFile: true`.

## Deploying

`npm run build` produces a Node server (`adapter-node`). It must actually run —
the API routes are the data layer, so a static host will not do. Production is
one Compute Engine VM; [deploy/README.md](deploy/README.md) has the steps, and
why it is a VM rather than Cloud Run.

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
