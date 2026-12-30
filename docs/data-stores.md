# Price Store & Stored Datasets

> Moved from `CLAUDE.md` during agent file cleanup. See [AGENTS.md](../AGENTS.md) for the summary and rules.

### The price store

`lib/server/prices.ts` holds every common-stock listing's price in memory,
swept from Nasdaq's batch quote on a schedule: **one source and one shared
read** for every feature, instead of each feature pricing what it draws. The
load on Nasdaq is flat — about 3.3 requests a second in the session, the same
for one reader or ten thousand — and known in advance, which is what a CDN that
refuses bursts rewards. The option chain is Nasdaq's too; nothing on screen is implied volatility.
Nothing is written anywhere; a restart refills it in about two minutes. It
always runs, in dev and production, started from `hooks.server.ts` `init`;
there is no switch and no second price path (owner, 5 November 2026 — one user,
still in development).

Two background tiers (`domain/priceStore.ts`) plus a bounded on-demand
**hot** lane (`domain/priceStream.ts`): **hot**, every 4 s
(`PRICE_STORE_HOT_MS`, min 2 s) during both the regular session and extended
hours (`pre` 04:00–09:25 ET, `post` 16:00–20:00 ET or 13:00–16:00 ET on
early-close half-days, and `night` Sun–Thu 21:00–24:00 ET / Mon–Fri 00:00–04:00
ET) only while at least one SSE stream has `hot` symbols subscribed — 0 req/s
when idle, during the 20:00–21:00 ET pause, on weekends (Fri 20:00–Sun 21:00
ET), or on weekday holidays during regular hours, and backing off to 5-minute
probes (`EXTENDED_CLOSED_PROBE_MS`) when Nasdaq answers `closed` inside an
extended window — sweeps at most 40 mixed-class symbols in `<= 2` batch
requests (oldest-checked first when > 40 are active). **Fast**, every 25 s
(`PRICE_STORE_FAST_MS`, nudged from 20 s so total Nasdaq load stays `2.80–3.30
req/s`, at or below the prior `3.32 req/s`), is the index and sector funds, the
1,000 largest listings, the S&P 500 members outside them, and any symbol open in
a terminal — `/api/bars` answering for it promotes it for ten minutes; a
watchlist name is not promoted and nothing is read from the accounts layer.
**Slow**, every 5 minutes, is every other listing (~4,300).
Sweeps take half the Nasdaq gate at most — hot and priming batches at priority
0, fast at priority 1, slow at priority 2 — and a gate cool-down holds them.
A failed batch keeps its names' last prices **and their times**, so they age
rather than blank. During the session a price is the live quote; outside it, the
last regular close and its move by the map's dated join, never the extended
print — and outside the session the background tiers capture that close once and
rest. Nasdaq's Night Session (21:00–04:00 ET, from 6 December 2026; the batch
quote's "PRE_MID_GT" and "POST_MID_GT") is read as a non-regular session,
`night`, as after hours is: a night row never replaces a close the store holds
(`merge`), holds one itself only when its last trade is a night trade
(`nightTrade`; a thin name's evening row states its change from the close
before), and the background tiers rest through the night as before
(`design/overnight-session.md`, Part A). While active SSE clients hold hot
symbols during `pre`/`post`/`night`, the hot lane streams validated in-session
`ApiExtended` prints separately on `event: extended` (keeping the regular
headline locked to the close and emitting `session: 'closed'` when regular
trading opens). The night print is the header's second line only (below), never
the store's headline, the rail's or the map's. ~1.5 MB of heap for 5,300 names.

One log line per fast/slow sweep (normal 4-second hot ticks stay silent; only
hot failures/refusals log). A failed fast/slow batch is retried once as two
halves, so one name Nasdaq's vendor chokes on costs its half, not twenty; hot
batches never split or retry and obey `GateClosed` cool-downs immediately.
`PriceStore` fans out changed ticks and extended prints in memory (`subscribe` /
`ticksFor` / `extendedTicksFor`, suppressed via `tickChanged` and
`extendedChanged` when only `at` moves) to `GET /api/stream`, an HTTP/2 SSE
endpoint (`private, no-cache, no-store, no-transform`, `X-Accel-Buffering: no`,
initial `event: tick` and `event: extended` seed pushes, 500 ms per-connection
coalescing, 20 s `: ping` heartbeats, 12 concurrent streams/IP cap). The
interface and the cadence variables (`PRICE_STORE_HOT_MS`,
`PRICE_STORE_FAST_MS`, `PRICE_STORE_SLOW_MS`, `PRICE_STORE_OUTSIDE_MS`,
`PRICE_STORE_GATE_SHARE`; one that does not parse is logged and its default
used) are the docblock of `prices.ts`. Under Vitest no store is built — a suite
installs one over fake sources with `setPriceStore`. Phase 2 moves the readers
onto it and deletes their own price reads; the terminal's headline, the rail and
the chart's live fold read it (`/api/snapshots` and `/api/stream`); so do the
map, its sector averages, breadth and the rail's movers (`/api/overview`), and
the screener for every listing (`/api/screen`).


## What we store rather than fetch: chatter history, news coverage, intraday sessions, congressional trades, the screener's columns and the daily scrape

Every other figure on screen is fetched, cached and thrown away, because every
other upstream answers for the past when asked, or answers per name as often
as we need. Four do not, and they are four of the five datasets in the public
market-data store. Chatter history is below; news coverage, intraday
sessions and congressional trades follow it under their own headings. The
fifth, the screener's columns, is stored for a different reason — Nasdaq
answers for them whenever asked, but asking for all of them takes an hour —
and follows them. The sixth, the daily scrape, is last.

### Chatter history

ApeWisdom and Tradestie do not answer for the past:
they report what is happening now and keep no archive. A multi-week series can
therefore only be **accumulated**, an hour at a time, by something that runs
whether or not anyone is looking — which is the entire reason this app has a
market-data database. `deploy/collect.sh` is that something.

**It is not the accounts store and must not become one.** `lib/server/accounts/`
holds one person's private data and is the only code allowed near a credential.
`lib/server/history/` holds public, shared, identical-for-everyone counts. They
share a Firestore project and nothing else — no types, no driver, no code path.
That separation is what keeps "the accounts layer is the only thing that can
read private data" a true sentence.

**The memory driver is allowed in production here**, which is the opposite of
the accounts rule and deliberate. With no database configured the panel shows
the live snapshot and reports that it has no history. Nothing is lost, because
nothing here was ever the user's — where a lost sign-up is a failure a *user*
discovers. `durable: false` on the wire is how the client tells "nothing
collected yet" from "this build does not collect".

**The document shape is the whole design.** A document per ticker per hour is
~19,000 writes a day against a free tier of 20,000. Packing the entire market
into one document an hour is **24**. Measured: 801 tickers are 107 KiB as the
upstream sends them and 9.7 KiB packed, against a 1 MiB ceiling. The per-name
series exists for the other half of that budget — answering "show me NVDA's
fortnight" out of snapshots alone is 336 reads per query — and `SERIES_FLOOR`
keeps the number of series near eighty rather than eight hundred. `packSnapshot`
lives in `domain/social.ts`, not in the driver, because it is a decision with a
reason and the reason is worth testing.

**Reads prefer the store, and that is the point.** With the scheduler running,
the whole deployment touches ApeWisdom nine times an hour regardless of instance
count or traffic. Serving reads live would multiply that against a free endpoint
that publishes no rate limit. The cost is an hour of staleness, which is inside
the noise of the thing being measured, and `at` and `origin` are on the wire so
the panel labels what it got. If the newest snapshot is more than two hours old
the cron has plainly stopped, and reads fall back to live and say so — one path
covering a fresh clone, a first-run deployment and a 3am breakage.

**Gaps stay gaps.** A missing hour is an hour we did not collect — paused
scheduler, mid-revision deploy, a name below the floor — and none of those is
"nobody posted". So `gaps` is reported rather than drawn as zeros. `ApiCrowd.buzz`
*does* fill its gaps and is right to: its sample is complete over its own span.
Ours is not, and that difference is why the two are computed differently.

### News coverage from GDELT

GDELT keeps an archive, but the only per-company way into it is a search API
that allows about one request every five seconds per address — and production
reaches every upstream from one address, so per-symbol lookups would run out
after a handful of readers. Its raw 15-minute files have no such limit. So
`deploy/collect-news.sh` schedules `POST /api/ingest/news` every fifteen
minutes, and each run reads the files newer than its **cursor** (at most eight,
two hours, if the job was down — what it jumps is recorded as gaps, never
backfilled; a 404 stops the cursor so a late file is asked for first next run).
The News tab then reads **one stored document per company**. The design, with a
day of measurements, is `design/gdelt-news.md`.

**Headline, link, outlet, time and tags — never article text.** GDELT's licence
is free use with a citation and a link, which the News tab carries once under
the list; the headline belongs to its publisher, and the row opens the
publisher's page.

**Companies, not tickers.** A company is its SEC filer — `newsCompanies/0001652044`
is Alphabet, GOOGL and GOOG both — or `T-` and its primary ticker for the few
listings the SEC does not carry. One document, one write per merge.

**Every run adds; nothing is rewritten.** Items are keyed by a hash of the
normalised URL and merged in a transaction, so a retry or an overlapping run
re-adds what is already there. Fourteen days are kept (`NEWS_RETENTION_DAYS`),
expired by Firestore's TTL on `expireAt` rather than a prune job, and filtered
on every read because TTL can lag a day.

**Strict tagging, both tiers shown** (owner's choices, October 2026). A
one-word name is tagged only when GDELT's own entity extraction agrees; a
company named in the body only is the `mentions` tier, and the News tab shows
it alongside `about`, because an article that mentions a company is that
company's news. A strict allow-list of outlets (`domain/newsDomains.ts`) keeps
syndication networks, generated ticker pages and press-release wires out.

**A failed half is not announced.** `/api/news?symbol=` settles Nasdaq's read
and the stored read independently; either failing leaves the other, logged and
held at the edge for a minute rather than two. No notice in the list.

Same store, same driver choice and same rules as chatter history: not the
accounts store, memory allowed in production (the tab then shows Nasdaq's
articles only), and the same `INGEST_TOKEN`.

### Intraday sessions for 5D

Nasdaq's chart feed — `charttype=rs`, the read `1D` makes — serves **one
session** of minute prices and ignores every date parameter, so five sessions
of intraday prices can only be kept as each one closes (owner's decision,
October 2026). `deploy/collect-intraday.sh` schedules
`POST /api/ingest/intraday` at 16:20 and 20:20 New York time on weekdays; each
run stores the session the feed is serving once it has closed, as
**fifteen-minute closes** — 26 a session, 14 on an early close, whose hours the
`rs` read states. The 20:20 run reads only the names the first one missed. No
other minute source is ever stitched in, because minute prices differ slightly
from feed to feed; the `charting.nasdaq.com` route was declined because it
answers only to a spoofed nasdaq.com Referer.

**The population is public by construction.** The index funds the app draws,
the S&P 500 from State Street, and up to a hundred names readers opened in the
last week, capped at 620. That last group comes from `/api/bars` noting the
symbol it answered — a symbol and a day, no one's identity, flushed at most
every fifteen minutes. Never the accounts store, never a watchlist. A full run
is ~520 Nasdaq requests at six a second, ~85 seconds, under the shared gate.

**One packed document per session**, measured against one per name holding six
sessions: 97 KB for 520 names (~190 bytes each, a tenth of the 1 MiB ceiling),
one or two writes a day against ~1,000 reads-and-writes for the per-name shape,
and a read is the newest six documents held ten minutes in `cache.ts` for every
name. Expired ten calendar days after the session date by TTL on `expireAt` — about
six to eight sessions, only what 5D needs — and filtered on read. Each run also
stamps `bases` — a name's previous close and close, from the price store only
where its close is dated to that session, filled by a later run, and replaced
when a later close is dated to the same session — as a field of its own, so 5D and older readers are untouched and
replay can measure each frame from the official previous close. The reasoning
and the table are the docblock of `domain/intraday.ts`.

**Gaps stay gaps.** A name whose read failed, came back empty or answered for
another session is recorded as a gap for that session — never zeros, never
backfilled.

**5D is all five sessions or none** (`domain/fiveDay.ts`). The last four stored
sessions, plus the newest from the `1D` read with the live fold, so `5D` and
`1D` agree on today; each session ends on that day's daily close, so `5D` agrees
with `1M`; the daily bars are the calendar, so a holiday is not a gap. Short of
five — a fresh deployment, a new name, a gap, the memory driver, a store that
did not answer — it is five daily closes with a note on the chart naming which,
and `durable` on the wire tells "not yet" from "never". Never a mix.

Same store, same driver choice and same token as the other two; memory allowed
in production.

### Congressional trades

The House Clerk publishes a yearly index and one PDF per periodic transaction
report, and nothing that answers per member or per ticker — a thirty-day feed
is forty PDFs. So `deploy/collect-politicians.sh` schedules
`POST /api/ingest/politicians` at 08:20 and 20:20 New York time, and each run
reads the filings its **ledger** does not hold: a set of `DocID`s, never a
time, because the index is not ordered by arrival. At most forty a run, oldest
filing date first, which is also the whole of the six-month backfill. A run
that finds nothing new is one conditional request an index — `If-Modified-Since`, since
the Clerk ignores `If-None-Match` — and one write, `checkedAt` on the ledger: the
heartbeat every run leaves, so the feed can tell a quiet index from a stopped
scheduler (more than three days without one and the House reads `failed`). The design is
`design/politicians.md`, section 8; the documents and the measurements are the
docblock of `domain/congressArchive.ts`.

**A filing is the unit of truth; readers get packs.** `congressFilings/H-{DocID}`
holds every row as read and its self-check; `congressMonths/{YYYY-MM}` and
`congressMemberYears/{bioguide}-{YYYY}` are rebuilt from the filings a run
touched, so they cannot drift from them; `congressMembers/{bioguide}` is
identity and the filing list. Writes go filings, then packs, then the ledger
**last**, so a run that dies is read again and overwrites itself.

**Paper is listed, never transcribed** (owner's decision): a scan is stored
`paper: true`, with its link and no rows. Member and ticker are resolved at
ingest and stored — `matchHouseFiler`, and section 7's rule (only `[ST]`/`[OP]`
rows, only the filer's own ticker, only when the SEC's name shares a word with
the asset) — so a later rename never re-points an old row. Without the roster
or the SEC map the run fails rather than storing "no member" or "no symbol".

**Amendments are matched, never guessed.** An `Amended` or `Deleted` row with
exactly one earlier row of the same member, trade date and asset replaces or
hides it; none, or several, and it stands on its own, marked amended.

**Gaps stay gaps.** A PDF that answers 5xx or times out stays out of the
ledger and is asked for again; one that answers 404 for seven days is stored
as `missing` — listed with its link, never dropped.

**Holdings are the latest annual report, whatever its age** (owner's
decision): each current, matched member's latest annual Schedule A, read
within the same forty-PDF budget after the PTRs, onto
`congressMembers/{bioguide}` — never a later trade added on top. An `A`
replaces the `O` only after an original of the same year, and only if its
PDF says it is a member's amendment (most `A`s are candidates' reports). The
report prints no row count, so its check is the Value column's cells against
the rows read (`domain/houseAnnual.ts`). Paper is a link, as for PTRs.

**Six months** (owner's decision): `expireAt` six months after the filing date
on every document but the ledger — and a member's holdings, kept two years
after their report so the latest annual outlives the next one's arrival
(`domain/congressHoldings.ts`) — deleted by Firestore's TTL and filtered on
every read. Same store, same driver choice and same token as the other three;
memory allowed in production.

**The feed reads month packs, never filings.** `GET /api/politicians?window=`
takes `14D`, `30D` or `90D` by filing date — anything else is a 404 — and reads
the two to four month packs the window spans, each held ten minutes. Paper
filings are left out of the table, its counts and its sentence (owner's
decision). The Senate is `absent` because the eFD site's firewall (Akamai) refuses the agreement step from our server — tested from production, 2026-11-04, after a cloud container on 2026-11-01 — and getting past it would mean posing as a browser, which this project declines; the Politicians tab stays House-only; the House is
`absent` before any run, and `failed` when the store read fails or the heartbeat
is stale, the other chamber unaffected either way. `/politicians` is the fifth
destination, "Congress" at every width (the route and API keep `politicians`); chamber, party, trade and the member
search are derived on the client from the window's rows. Each sitting member has a page,
`/politicians/{bioguide}` (`GET /api/politicians/[member]`, anything not a
bioguide ID or not a sitting member of the House a 404 — former members have no
page): a timeline by date traded, the member's rows in the feed's table, and the
latest annual's Schedule A, a year behind and never added to. The transactions
(member-year packs) and the record (the member document: filings, holdings) fail
apart. No amount is ever summed or averaged, so the design's "value as filed"
tile is not built; paper reports are one line and their links.

### The screener's columns

The per-company columns — P/E, yield, beta, RSI, consensus, analyst
count, 5-day relative — are read by the column warmer (`server/screen.ts`)
for every listing over **$2B** (owner, 5 November 2026; 2,013 names that
day), one name every two seconds, two in flight, so a pass is about an hour
(67 minutes for 2,013, measured) and passes start every ninety minutes. Nothing here is unavailable
later; what a restart lost was that hour. Every release, VM reboot or crash
put the screener back to an hour of dashes, so after each pass the warmer
writes its table to this store, and on start it loads it before its first
pass (owner's decision): the columns are back on screen within seconds
(the load was 3.5 s for all 2,013 rows, measured against the Firestore
emulator, and the server's first answer after a restart carried every row) while the pass re-reads them. **Memory is the working copy and
the database is only the backup** — no request reads it.

**One packed document**, `screenColumns/latest`, replaced after each pass:
a positional string a row, `|` between fields, six significant digits, every
row with its own read time — 154,566 bytes for 2,013 rows, 77 a row, about
15% of the 1 MiB ceiling, so it is split into `latest-1` … only if a much larger population ever needs it, and a
load takes only the parts dated as `latest`. About sixteen writes a day and
one read a start. `domain/screenColumns.ts` has the shape, the split and the
tests.

**No TTL**: one document, overwritten, has nothing to accumulate. Age is per
row instead — a row older than **seven days** is dropped on load — because a
pass that fails a name keeps that name's last row, the saved one included. A
failed or empty load is a cold start, logged and never fatal; a failed save
is logged and the next pass saves again. Absent stays absent: a listing
under the floor, or not yet read, has no value, never a zero.

**The fundamentals are the warmer's to keep for six hours**, not the shared
cache's: `cache.ts` holds 2,000 entries and the warmer needs five a name, so
the cache never held them from one pass to the next. A row carries when its
fundamentals were last read in full, and a pass inside six hours of that reads
only the name's daily bars (two Nasdaq requests, with the asset-class read)
— so the pass after a restart is as cheap as the one before
it. Measured: a cold pass is 8 Nasdaq requests a name, ~4.0 a second for 67
minutes; a pass inside six hours, ~1.0 a second. Fundamentals come due every
fourth or fifth pass, so steady state is ~103,000–113,000 Nasdaq requests a
day, against ~177,000 for the old hourly passes over ~920 names.

Same store, same driver choice as the other four. The memory driver is allowed
in production: there a restart starts the columns cold, as before the backup
existed, and nothing a reader owned is lost.

### The daily scrape

A page says what it says today and keeps no record of what it said
yesterday, so what it said this morning can only be **kept**, which is the
owner's ask (6 November 2026): a daily job over "a list of (url, selectors)",
first pointed at finviz's quote page for every listing, for its short-interest
fields. Only the **latest** run is kept ("it can replace the old snapshot").
**The read path is memory** (owner, 6 November 2026): `server/shortFloat.ts`
reads the `finviz-short` run whole — the header, then exactly the parts it
names, two reads — into a map keyed by the app's spelling of the symbol
(`BRK.B`; the run stores the roster's `BRK/B`), once on start from `init` and
again when a run writes its header, never on a request. `market.ts` `company`
joins a name's short interest from it — shares, percent of float, days to cover,
float — outside the hour's cache, with `source` and `asOf` on the wire, and
Nasdaq's settlement date and change beside it under the same-report rule. A load that finds no whole run
keeps the index it held; a run over seven days old is not shown.

**The server schedules itself** (owner: "run daily, every morning", on the free
tier, whose three Cloud Scheduler jobs the warmers and collectors already
spend). `server/scrape.ts` `start`, from `hooks.server.ts` `init` beside the
price store, sets a timer to the next 06:20 New York time (`nextRunAt` in
`domain/scrape.ts`, tested across both changeovers of daylight saving); it
fires once, starts the run and sets the next. **A missed morning is skipped,
not caught up** (owner, 6 November 2026): nothing runs on start or after a
deploy, and a server that is down at 06:20 runs again the next morning.
`POST /api/ingest/scrape`, with the same
`INGEST_TOKEN`, starts the same run by hand. Both go through one single-flight
start, so they never overlap: the route answers **202** at once, or **409**
while a run is going — a run over every listing is about ninety minutes at a
page a second, far past any request's deadline. No timer under Vitest;
`SCRAPE_SCHEDULE=on` or `off` decides, and unset it is **on in production
only** — a dev server left running overnight must not start a ninety-minute
read of finviz from a developer's address.

**The list is code.** `scrape/targets.json` is checked in and reviewed, and
validated whole at startup (`init`) and by a Vitest case: a malformed file is
refused, never an entry skipped. A target is one page — `{ id, url, fields,
format? }` — or a **template**, `{ id, urlTemplate, symbols, classSeparator?,
fields, format? }`, with `{symbol}` exactly once; `symbols` is a list or
`"listings"`, the common-stock roster (`nasdaq.universe()`, ~5,300 names),
expanded at run time so the file does not hold thousands of URLs that go
stale, and each symbol's class is written with `classSeparator` (finviz spells
`BRK/B` `BRK-B`). A field is a CSS `selector` (with `attr`, `all`) or a `label`:
the cell after the cell reading exactly that, for label-then-value tables such
as finviz's snapshot table, which CSS cannot address by label; a value cell
reading `-` or nothing is `null`. `format: "json"` makes each selector a dotted
path into the body. The route takes no body: the file and the roster are the
only things that name a URL.

**It is an open fetch of URLs nobody here controls, so the address rules are
not optional.** `http:`/`https:` on 80/443 only; the host is resolved by us
and every answer must be public unicast — never loopback, RFC 1918,
link-local (169.254.169.254, `metadata.google.internal`: the metadata server
holds the VM's service-account token and `INGEST_TOKEN`), CGNAT, ULA, IPv6
link-local or unspecified, nor IPv6 forms that embed one of those
(`domain/address.ts`). The socket connects to the address that was checked,
through its own `lookup`, so there is no DNS-rebinding window; every redirect
hop, at most five, is checked again, robots.txt included. A reviewed file
does not make its targets' *redirects* reviewed.

**Polite and honest, and no circumvention — a hard rule, not a default.**
The User-Agent is `MeridianScraper/1.0 (+https://meridianstock.app)`, fixed;
robots.txt (RFC 9309, `domain/robots.ts`) is read, held an hour and obeyed for
`MeridianScraper`, else `*`; each host has a gate of its own, never Nasdaq's —
one start a second and two in flight, and a 403 or 429 closes it for a minute,
doubling; fifteen seconds a request, two megabytes a body. A 401, 403, 429 or
503, or a challenge page (Cloudflare's "Just a moment…", Akamai's "Access
Denied", a CAPTCHA form), is stored as `blocked by <host>` and not retried, and
**twenty blocked pages in a row stop that target**, the reason on its header.
There is no browser User-Agent or header set, no TLS fingerprint spoofing, no
headless or stealth browser, no CAPTCHA solving, no cookie or token dance and
no proxy rotation, not as an option and not as a TODO. `sources/` and
`http.ts` are not used: they send a browser's headers, for upstreams whose own
pages ask for the same JSON.

**The documents are the screener columns' shape** (`domain/scrape.ts`):
`scrapeRuns/{id}-latest-{n}`, the target's results packed to at most 900 KB a
part (a finviz run over every listing is two), each part carrying the run's
date and `startedAt` and written as it fills, so a restart mid-run loses only
the unwritten tail; then `scrapeRuns/{id}-latest`, the header — `{ runDate,
startedAt, finishedAt, parts, pages, ok, blocked, failed, stopped? }` —
written **last**, then any parts a longer earlier run left are deleted. A
reader, when there is one, takes only the parts carrying the header's
`startedAt`. **No TTL**: one overwritten set has nothing to accumulate. Same
store and driver choice as the other five; memory allowed in production, where
a restart forgets the run until the next morning's.

**Settled, not chained; absent means absent.** Each page is its own result:
`{ id, symbol?, url, finalUrl, status, fetchedAt, fields }`, or the same with
`error` (`blocked`, `robots`, `refused`, `not-found`, `timeout`, `too-large`,
`failed`) and never empty fields; each target runs apart. A selector that
matches nothing is `null`, never `""`, and a page with none of a template's
labels (SPY's fund page on finviz) is five `null`s. A roster that cannot be
read writes nothing for its target, so the last run stays whole. Values are
stored as the page prints them (`"17.26%"`, `"950.54M"`), and parsing is the
reader's decision: `domain/finvizShort.ts` reads a figure that does not parse
as absent, never 0. No body is logged; a target logs a
line every 500 pages and one at its end (ok, blocked, failed, parts, ms).

### Daily product metrics

First-party product telemetry stored in one compact document per Pacific Time
day (`metricsDaily/{YYYY-MM-DD}`, `America/Los_Angeles`), buffered in memory and
flushed every five minutes (`METRICS_FLUSH_MS`) and on process shutdown
(`src/lib/server/metrics/index.ts`).

**Strictly separated from `lib/server/accounts/`.** `lib/server/metrics/` never
imports anything from `lib/server/accounts/`. Only closed allow-listed event
names (`CLIENT_METRIC_EVENTS` / `SERVER_METRIC_EVENTS`), validated ticker
symbols on `view.terminal`, and capped daily-salted 12-hex-char HMAC hashes
(`MAX_DAILY_HASHES`, rotated automatically at midnight PT) are stored. No raw
IPs, user agents, emails, UIDs, search queries, or note contents ever cross the
boundary. Owner, X poster, and `METRICS_EXCLUDE_EMAILS` (defaulting to
`PLUS_PREVIEW`) traffic is excluded before counting. Memory is allowed in
production when `GOOGLE_CLOUD_PROJECT` is unset (the digest footer reports
`firestore` vs `memory`).

**In-process 08:00 PT email digest with startup catch-up.**
`src/lib/server/metrics/digest.ts`, started from `hooks.server.ts` `init` right
after `startMetrics()`, formats yesterday's Pacific Time document alongside DoD
(`vs yesterday`) and 7-day average (`vs 7d avg`) deltas (`domain/metricsDigest.ts`;
absent history or zero baselines render `—`) plus Top 10 viewed tickers, sends a
multipart plain-text + HTML email over Gmail SMTP TLS (`mail.ts`, port 465), and
stamps `emailedAt` on `metricsDaily/{YYYY-MM-DD}` for idempotency. Unlike the
daily scrape, a restart at or after 08:00 PT runs a single-flight catch-up so a
reboot or release across 08:00 PT never drops a day's report. When
`METRICS_SMTP_USER` and `METRICS_SMTP_PASS` are unset, collection runs normally
and the digest stays cleanly disabled. `POST /api/ingest/metrics-digest`
(authenticated with `x-ingest-token: $INGEST_TOKEN`) triggers a manual run or
preview (`?date=YYYY-MM-DD`, `?dryRun=1`, `?force=1`; invalid dates return
`404`).



