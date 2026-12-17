# Meridian

A market terminal: quotes, an option chain, a market map and a screener, over
real upstreams. The signature feature is **Signal Read** — eleven independent checks
on a name reduced to one English sentence with a stance and a conviction count.

SvelteKit 5 (runes), TypeScript, `adapter-node`. Client-rendered SPA plus a thin
API. No test harness for components; pure logic is unit-tested with Vitest.

```bash
npm run dev
npm run check          # svelte-check
npm run test           # vitest — $lib/domain, and accounts against in-memory drivers
npm run check:api      # live upstreams — ~200 real requests, never in CI
npm run check:ui       # renders the app in a real engine
npm run design:snapshot
npm run plus:shots     # the Plus showcases' product shots, into static/plus/
npm run brand:images   # the link card and home-screen icons, into static/
```

## Why there is a server at all

Nasdaq, CNN and Stocktwits all answer without a key. None sends CORS
headers, and CNN answers `418` unless the `Referer` names one of its own pages —
a web page can only send its own address there. The browser therefore cannot
read a single upstream, and `src/routes/api/` exists solely to
read them on its behalf — fetch, normalise, cache, compose. (The SEC, read
for the Earnings tab's Flow section, adds one more reason: it asks every client
for a User-Agent naming who is asking, a header a browser will not let a page
set.) It is also the only
place a cache can be shared across every open tab.

This is why `ssr = false` yet the project is not static: the pages are a
client-side SPA, but the endpoints are live request handlers. `prerender = false`
holds everywhere — a prerendered quote is a quote frozen at build time.

**`api/auth/*` and `api/me/*` are here for the opposite reason.** Identity
Platform and Firestore *would* answer a browser directly — the Firebase SDK is
built for it. They go through our server anyway so the session is an `httpOnly`
cookie no script can read, and so `/api/*` stays the only thing the page talks
to. They are the only code in the repository that can read a credential or one
person's private data. See `## Accounts` below.

## Layering

Imports flow one way. Nothing imports from a row above it.

```
routes/                pages and layouts — thin, they compose and derive
  lib/{terminal,map,screener,shell,auth}/   feature components
    lib/ui/            design-system primitives, no product knowledge
      lib/state/       shared runes state, one module per concern
        lib/data/      wire contract, view shape, provider seam
          lib/domain/  pure TypeScript, no Svelte import
```

`lib/server/` sits outside this ordering — nothing above imports it. Traffic goes
the other way: it reads `lib/domain/` for the same statistics the client uses, so
the screener's RSI column and the drawer's RSI check cannot disagree.

```
routes/api/              fifty-five endpoints — validate, call one function, respond
  lib/server/{market,chain,screen,tape,social}.ts   composition
    lib/server/sources/{nasdaq,cnn,stocktwits,apewisdom,tradestie,ssga,sec,gdelt,wikidata,wikipedia,commons}.ts
      lib/server/{http,cache,respond}.ts
        lib/domain/      the same pure logic, shared

(no route)               the price store — every listing, two Nasdaq tiers, in memory
  lib/server/prices.ts                         sweeps through a lane at half the gate;
                                               started from hooks.server.ts `init`
    lib/server/sources/{nasdaq,ssga}.ts        the batch quote, the roster; the S&P 500
      lib/domain/{priceStore,lastSession}.ts   tiers, merge, schedule, the headline

routes/api/macro/        the policy view — schedule, target range, releases, curve
  lib/server/macro.ts                          four upstreams, settled independently
    lib/server/sources/{fed,nyfed,treasury}.ts the Board, the desk, the curve
      lib/domain/macro.ts                      sessions, tiering and the sentence, pure

routes/api/ownership/    the 13F register and the Form 4s behind the Ownership tab
  lib/server/ownership.ts                      two reads, settled independently
    lib/server/sources/nasdaq.ts               insider trades joined to the holdings table
      lib/domain/ownership.ts                  the classification and the sentences, pure

routes/api/read/         one name's read as the meter, for each watchlist row
  lib/server/read.ts                           the band's five reads, settled independently
    lib/server/{market,ownership}.ts, sources/stocktwits.ts   the same cached compositions
      lib/domain/signalRead.ts                 `readFor`, which the terminal page calls too

routes/api/screen/       the screener: every listing, filtered, sorted and paged here
  lib/server/screener.ts                       roster ⋈ price store ⋈ warmed columns, in memory
    lib/server/{prices,screen}.ts              the prices; per-company columns over $2B,
                                               a pass every 90 minutes
    lib/server/history/ports.ts                the columns' backup, one packed document
    lib/server/sources/nasdaq.ts               the roster and the three exchange lists
      lib/domain/{marketScreen,screenColumns}.ts   the query: parse, filter, count, sort,
                                               page, words; the backup's rows and parts

routes/api/earnings/     the reported quarters behind the drawer's Earnings tab
  lib/server/market.ts                         vendor shape -> wire shape
    lib/server/sources/nasdaq.ts               surprise table (or, while it is silent, the
                                               past calendar) joined to the income statement
      lib/domain/{earnings,reportDay}.ts       the windows and verdicts; which days to read

routes/api/reports/[date]/  one day of Nasdaq's earnings calendar, for the X poster
  lib/server/sources/nasdaq.ts                 `earningsCalendar`: the history's own cached day
    lib/domain/socialPost.ts                   the date's range; what the poster does with it

routes/api/x/callback/   X's redirect after Approve, held for the Approve X runner
  lib/server/xCallback.ts                      one box in memory; no keys, no code logged
    lib/domain/xCallback.ts                    the state's shape; two minutes, twenty, once

routes/api/income/       the filed income statement behind the Earnings tab's Flow section
  lib/server/income.ts                         ticker -> filer -> facts, reduced and cached;
                                               the segments settled beside it, not chained
    lib/server/sources/sec.ts                  SEC ticker map, companyfacts, and one filing's
                                               index, XBRL instance and labels; one shared gate
      lib/server/xbrl.ts                       the instance and label linkbase, read without a DOM
      lib/domain/{incomeStatement,incomeSegments,incomeFlow}.ts
                                               which quarter and lines; which segments; the graph

routes/api/map/sessions/  the map's replay: which stored sessions, and one as frames
  lib/server/mapReplay.ts                      the newest six intraday sessions ⋈ today's
                                               membership; no upstream read
    lib/server/history/ports.ts                the intraday store, read only
      lib/domain/{mapReplay,heat}.ts           frames, carry, missing; the sector and
                                               breadth reduction live and replay share

routes/api/{profile,logo}/  what the company is, atop Overview; its logo as an image
  lib/server/profile.ts                        four reads, settled independently
                                               (Wikipedia's after Wikidata's sitelink)
    lib/server/sources/{nasdaq,sec,wikidata,wikipedia,commons}.ts
                                               its name and website; the filed
                                               address; inception, founders, CEO,
                                               headcount, the logo's file and the
                                               article; the article's lead; the bytes
      lib/domain/profile.ts                    which statement is current, at what
                                               precision; the address; whether a page
                                               is the entity's article; the image's type

routes/api/{auth,me}/    the account half — no cache, no public upstream
  lib/server/accounts/index.ts                 the operations
    lib/server/accounts/ports.ts               identity · store, two drivers each
      lib/domain/account.ts                    the rules, pure

routes/api/me/notes/     one reader's notes, a timeline a name; index · read · write ·
                         delete one, or a name's all
  lib/server/accounts/index.ts                 the operations; id, writtenAt, editedAt
    lib/server/accounts/ports.ts               users/{uid}/notes/{SYMBOL}, a transaction a write
      lib/domain/notes.ts                      validation, the cap, the order, the index row

routes/api/billing/      Meridian Plus — checkout, portal, one signed webhook; off until
                         the Stripe keys are set
routes/api/plus/         the terms, public: billable (prices #358, the offer #366)
  lib/server/billing/index.ts                  the operations, and the gate: access ·
                                               requireFeature · gatedCache · the plan memo
    lib/server/billing/{ports,poster,terms}.ts payments, two drivers; the poster's token;
                                               the terms
    lib/server/billing/preview.ts              PLUS_PREVIEW: the owner's view-as, no Stripe
      lib/domain/{billing,lockedAnswers}.ts    plans, entitlements and open lists; what a
                                               locked answer still carries, pure
      lib/domain/plusPreview.ts                the switch, the cookie, a state's record

routes/api/{social,ingest}/   the first dataset we store rather than read through
  lib/server/social.ts                         collect · ingest · answer
    lib/server/history/ports.ts                one store, two drivers
      lib/domain/social.ts                     the join and the packing, pure

routes/api/{news,ingest}/     the second: GDELT coverage, beside Nasdaq's articles
  lib/server/news.ts                           ingest by cursor · answer by company
    lib/server/history/ports.ts                the same store, its own collections
    lib/server/sources/{gdelt,nasdaq,sec}.ts   the 15-minute files; the name index
      lib/server/zip.ts                        the file's one entry, inflated
      lib/domain/{gkg,newsTagger,newsDomains,newsArchive}.ts
                                               the row; which company; which outlet;
                                               the documents, the merge, the cursor

routes/api/{bars/[symbol]/sessions,ingest/intraday}/
                              the third: each session's intraday closes, for 5D
  lib/server/intraday.ts                       ingest after the close · answer by name
                                               · note the names /api/bars was asked for
    lib/server/history/ports.ts                the same store, its own collections
    lib/server/sources/{nasdaq,ssga}.ts        the one-session chart read; the S&P 500
      lib/domain/{intraday,fiveDay}.ts         clock, downsampling, the packed session,
                                               the population; 5D assembled, or why not

routes/api/ingest/politicians/  the fourth: the House's periodic transaction reports
  lib/server/congressIngest.ts                 index by validator · diff by DocID · 40 PDFs
                                               a run, PTRs then annuals · filings, packs,
                                               then the ledger
    lib/server/history/ports.ts                the same store, its own collections
    lib/server/sources/{houseClerk,congressMembers,sec}.ts
                                               the index and the PDFs; the roster; the
                                               ticker map
      lib/domain/{congressArchive,houseReport,congress,congressMembers}.ts
                                               the documents, amendments, the cursor;
                                               items → rows; the form's tables; who filed
      lib/domain/{houseAnnual,congressHoldings}.ts
                                               an annual's Schedule A → assets; which
                                               report is the latest, and how it is kept

routes/api/politicians/  the feed: one window (14D·30D·90D) of stored trades, by filing date
  lib/server/congress.ts                       the month packs a window needs, the roster,
                                               each chamber settled apart; ten minutes
    lib/server/history/ports.ts                the same store, read only
    lib/server/sources/{congressMembers,houseClerk}.ts   who a member is; the PDF's link
      lib/domain/congressFeed.ts               the rows, each chamber's standing, the
                                               sentence, most active, the filing delay

routes/api/politicians/[member]/  one sitting member's page: six months of trades,
                              the filings behind them, the latest annual's holdings
  lib/server/congress.ts                       roster · member-years · member document ·
                                               ledger, settled apart; a former member 404s
    lib/server/history/ports.ts                the same store, read only
    lib/server/sources/{congressMembers,houseClerk}.ts   identity; the PDF's link
      lib/domain/congressMember.ts             the trades, the holdings' wire shape, the
                                               sentence, the tiles, most traded, the timeline

routes/api/ingest/scrape/  the sixth: a daily scrape of scrape/targets.json, the latest run only
  lib/server/scrape.ts                         a timer to the next 06:20, started from `init` ·
                                               robots.txt · checked address, pinned socket ·
                                               a gate a host · fields or error, a page each
    lib/server/history/ports.ts                the same store, its own collection; `latest`
    lib/server/extract.ts                      CSS selectors and label cells, no DOM
    lib/server/sources/nasdaq.ts               the roster, for a `listings` template
      lib/domain/{scrape,address,robots}.ts    the file, templates, challenges, parts, the next
                                               06:20; which addresses are public; RFC 9309

(no route)               finviz's short interest, joined into /api/company
  lib/server/shortFloat.ts                     the latest finviz run in memory, by symbol;
                                               loaded from `init` and after a run
    lib/server/history/ports.ts                `latest`: the header, then its parts
    lib/server/sources/nasdaq.ts               the settlement date and change, read only
                                               beside a finviz row
      lib/domain/finvizShort.ts                whole run or none; "950.54M" → a number;
                                               BRK/B → BRK.B; a week old is none; Nasdaq's
                                               report kept only when it is the same one
```

`$lib/server/` is server-only and SvelteKit enforces it — importing it into
client-reachable code is a build error, not a review comment. The two halves meet
at the wire contract in `lib/data/api.ts`, and only there.

**`lib/domain/` has no Svelte import.** That rule shapes everything: the
interesting logic — what makes a check bullish, how a chain is reshaped, which
filter is blocking a query — is callable from a test or a REPL. Components stay
thin as a consequence. (Two files, `quote.ts` and `search.ts`, *read*
`state/live.svelte.ts` for live prices; nothing here writes state and nothing
awaits.)

## Rules that hold everywhere

**Absent means absent.** Every field an upstream might not answer for is
optional, and a missing optional means "we asked and there is none" — never zero,
never a plausible substitute. A fund has no P/E. The coercions in `http.ts`
return `undefined` rather than `0` so a real zero stays distinguishable.
`ApiCompany.partial` marks the third case: an upstream that *failed*, as distinct
from one with no value. On screen absence is an em dash; "still loading" is a
skeleton and is a different state.

**Numbers, not strings.** `marketCap` is `4572794419400`, never `"4.57T"`.
Formatting is the display layer's decision. Dates are `YYYY-MM-DD`, the only
unambiguous way to put one in JSON.

**Reject, don't default.** A malformed symbol, an unknown `range`, a non-ISO
`expiry` are 404s, not quietly-substituted defaults. Answering `3M` for a
mistyped range puts a number under a label that disagrees with it, and the caller
cannot tell.

**A failure keeps its status.** `404` is "no such thing" and is usually normal —
an unknown ticker, a name with no listed options — and must leave the terminal
alone. `502` is "the feed is down" and is what raises the stale banner. Failures
answer `{ error, source, status }` in the upstream's own words, and those words
get rendered. An upstream's status is never ours: its `403`, `429` or `404` is
our `502`, with its own status in the body (`respond.ts` `failed`); a `404` is
only a route's `notFound`, after a source turned an upstream's "no such thing"
into `null` itself.

**One upstream is authoritative per fact, and they are not swapped.** The
Federal Reserve publishes its own meeting calendar; Nasdaq's economic feed
carries a `Fed Interest Rate Decision` row of its own. They seemed to disagree —
September 2026's decision under the 17th against the Board's 15th–16th — but
that was the feed's offset: `date=D` answers for the day before D, timed on a
fixed UTC−5 clock, and `sources/nasdaq.ts` now moves every row onto its New York
day and time at the read (`feedStamp` in `domain/macro.ts`, measured 11 November
2026: October's CPI, out the 10th, came back for `date=2026-11-11`). Still the
schedule is read from `sources/fed.ts` and the figures from
`sources/nasdaq.ts`, and neither is allowed to do the other's job. The same
split holds wherever two sources overlap: prefer the one that *publishes* the
fact over the one that reports it. Statement lines are the same case: the
filing is the company publishing them, so the Flow section reads EDGAR
(`sources/sec.ts`) — Nasdaq's financials table disagrees with it on some names
(JPM's revenue $54.8B against $57.3B filed) and carries no year-ago quarter —
while the surprise table and the report dates stay Nasdaq's, because the
filing carries neither. Short interest is finviz's (owner, 6 November 2026): the
daily scrape keeps its Short Interest, Short Float, Short Ratio and Shs Float for
every listing (`domain/finvizShort.ts`), so the shares short, the percent of float,
the days to cover and the float are one source's and one report's — and the float
is finviz's because no keyless source publishes one. The tile reads
`164.1M · 17.26% of float` over `6.5 days to cover · settled Oct 15 · finviz, Nov 06`,
and the Signal Read check judges on the percent of float alone. finviz prints neither
FINRA's settlement date nor the change since the last report, so Nasdaq's
short-interest table is read for those two facts **only**, beside a finviz row, and
they are kept only when Nasdaq's shares short are finviz's within 1% — the same
report (`sameReport`); otherwise both are left out, never one report's date beside
another's number, and the check judges the level without a change. No finviz row,
no shares short on it, or a run over a week old is no short interest: a dash and
"Not reported". The SEC's cover-page share count that measured it before (PR #163)
is no longer read. Market cap is Nasdaq's share count times the price store's
price (#405, `domain/marketCap.ts`): the count is the screener feed's cap over
that row's own close — the quote summary carries the same count to the share,
but states its cap at Nasdaq's latest trade, extended and overnight included —
so the header and Key statistics (`ApiCompany.sharesOutstanding` at the
headline's price) and the screener's column, filter and presets (the row's
`marketCap`, at its `px`) and the map's hover card state one figure at one
price. A fund has no count in that feed, so it has no cap. No count or no price is
no cap, never the summary's figure. Overview's profile follows the same rule: the headquarters
is the business address the company files with the SEC, not Wikidata's (which
for Apple is "Apple Park" beside "Cupertino"), and Wikidata answers only what
no filing or listing publishes — inception, founders, the current CEO, the
headcount and the logo's file. The summary is the lead of the English Wikipedia
article that Wikidata entity's own sitelink names, and Wikipedia's only: no
article, or a disambiguation page, is no summary, never Nasdaq's blurb instead
(owner's choice, 2026-10-31). It is CC BY-SA 4.0 and says so under the text.

**Degrade honestly.** Upstreams are settled, not chained. No analyst coverage, no
listed options, no short-interest report are all normal states that must not take
the rest of the record with them.

**Tokens, not literals.** No component hard-codes a colour, type size, radius or
duration; all come from `src/styles/tokens.css` via `var(--…)`. Never use the
accent for price direction — `--up` and `--down` mean gain and loss, cyan
is chrome. `tabular-nums` is set globally on `body` so prices can't jitter.

**Provenance is disclosed, never simulated.** How current a price is, is said
per name beside the price it describes, not once for the whole screen: the
terminal header's line under the headline ("As of 11:32:05 AM PST · refreshes
every 20s"; `domain/priceStamp.ts`) and the watchlist rail's slow-row time.
Outside the session every headline is the same market-wide close; the top bar
says only the session word and its dot ("After-Hours", one line at every width;
"Overnight" from 21:00 to 04:00, the Night Session's, by the calendar's
`pmOpenRaw`; owner, 11 December 2026).
It carried that close's date beside the word until the owner removed it on
8 November 2026, because a weekend reader read the last session's date as
today's. The header keeps "Close · <date>" only for a name whose close is
another session's, and the map's, movers' and screener's eyebrows keep their
own dates. The
pre-market, after-hours or overnight print says its own trade time and refresh on the header's as-of line. Its interval is the server's
(`ApiSnapshot.refreshMs`) and its clock is the reader's. **Every time of day
on screen follows the reader's clock** (owner, 6 November 2026, superseding
the earlier carve-out for session hours and release times): the stamps, the
`1D` chart's axis and hover readout, the macro calendar's release times —
formatted in the browser's zone (`domain/format.ts` `readerClock`), with its
short name wherever "ET" used to be. Market computation stays New York time:
which session a bar belongs to, the session's open and close, bucketing and
the session's date (`intraday.ts` `easternOf`). A session's date is never
shifted for a reader far from New York; a time shown with a date takes the
reader's date when its instant is another day there. The top bar's
`DELAYED PX` chip, refresh countdown and ET clock were removed (owner, November
2026) because they read as true of every name when the 20-second cadence is
the fast tier's alone. A feed that stops answering raises the stale banner.
Nothing on screen is generated — the old fixture, `symbolHash.ts` and `random.ts`
are gone, and their absence is the point. One dated exception (owner, 10–11
December 2026): a locked Plus feature is a showcase whose product shots are
pictures of fictional example data from `data/samples.ts`, framed in a browser
window and a phone and chipped "Preview · example data", never a real name,
never real data, crediting no publisher (see `## Billing: Meridian Plus`).

## State: `$derived` by default, `$effect` for two jobs only

State lives in `$lib/state/*.svelte.ts` — the extension is what lets the Svelte
compiler process runes in a non-component file. The pattern is a class with rune
fields exported as a single instance:

```ts
class WatchlistState {
  symbols = $state<string[]>([]);
  count = $derived(this.symbols.length);
  add(s: string) { this.symbols.push(s); }
}
export const watchlist = new WatchlistState();
```

A class rather than loose variables because `export let count = $state(0)` is a
compile error — Svelte can't track reassignment of an exported binding across a
module boundary, but fields on an object go through the state proxy. `$state`
proxies deeply, so `push` is enough; no reassigning with a spread.

**If a value can be computed from other state, it is `$derived`.** There is
nothing to write back and an effect would run at the wrong time and could loop.

`$effect` is legitimate for exactly two things, and the ~9 in the codebase are
all one or the other:

1. **Synchronising an outside system** — the URL into `selection`, feeding the
   price chart's canvas, re-injecting the TradingView `<script>` when that flag
   is on, scrolling the search cursor into view.
2. **Kicking off fetches.** Pages start loads; `$derived` never does. Every
   loader is idempotent and TTL-gated (see `state/resource.svelte.ts`), so an
   effect can rerun freely without putting anything on the wire. This is why no
   `$derived` can trigger a request while Svelte is computing it.

Effects must not depend on state they don't mean to track — an earlier version
passed `watchlist.symbols` into the feed-start effect, so adding one symbol tore
the feed down and rebuilt it.

Two state modules hold an **`$effect.root`**, a root because a state module
has no component to own the effect. `session.svelte.ts`'s writes the terminal's
view choices back to the account when they change. An effect rather than a call
inside each setter, because the toolbar assigns `terminal.range` directly and
there is no method to hook. Its first run is swallowed, since an effect fires
once on creation and that run would `PATCH` the preferences straight back to
the server immediately after reading them from it. `notes.svelte.ts`'s resets
the notes store when the signed-in account changes and removes the drafts it
keeps in `localStorage` when the session turns anonymous — job 1, synchronising
an outside system. It watches `session` rather than being called by it because
`notes` already imports `session`, and the reverse import would be a cycle.

**Selection is not derived from the URL.** The watchlist rail keeps showing a
selection on `/map` and `/screener`, where the route carries no symbol. The
terminal route syncs the URL *into* state on load, which also keeps
`$app/navigation` out of the state layer.

**Async settles into plain `$state`.** `domain/search.ts` never awaits — it takes
whatever the provider has answered so far as an argument and re-derives when more
lands. That is why the search box shows results on the first keystroke instead of
blocking on a spinner.

## Caching happens twice, deliberately

In `lib/server/cache.ts`, keyed per upstream read, so cadence is a property of
the server rather than of how many browsers are open — it is a TTL cache **and**
single-flight in one object, because either alone is broken. Then at the edge via
the `Cache-Control` header `respond.ts` writes.

The header is always the **shorter** of the two: a CDN holding a quote longer
than the process that fetched it would serve a price the server considers
expired. Pick a TTL from how fast the figure actually moves — fundamentals sit at
six hours because a P/E is the same figure a minute later, which leaves the
request budget to the snapshot, which actually moves.
A price the feed itself labels closed is held five minutes, because overnight
it cannot move. And a composition that came back missing a read that *failed*
is held for minutes, not hours (`cached` takes a `ttl` function), so one bad
minute upstream does not turn into an hour of `partial` records.

Below both sits **one gate per upstream host** (`lib/server/gate.ts`). Every
request goes through it. Production reaches every upstream from one address,
and Nasdaq's CDN refuses an address that bursts and keeps refusing one that
keeps asking. So the gate caps requests in flight (eight for `api.nasdaq.com`; two, at a start a second, for Wikidata's query service, for Commons and for Wikipedia)
and paces how many start (ten a second, after a burst of ten), because a cap
alone does not bound the rate when the host answers in 30ms. After a Nasdaq
`403` or `429` it sends nothing for a cool-down: 30s,
doubling to five minutes while the refusals continue. Callers fail at once
with the refusal's status and its words, and those words say whether the
refusal was Akamai's "Access Denied" page or Nasdaq's own JSON
(`lib/server/refusal.ts`). **A failed read is never cached as an absent one.**
`null` from a composition means "nobody has this", so a composition whose
reads all failed throws instead of returning it.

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

Two tiers (`domain/priceStore.ts`): **fast**, every 20 s, is the index and
sector funds, the 1,000 largest listings, the S&P 500 members outside them, and
any symbol open in a terminal — `/api/bars` answering for it promotes it for
ten minutes; a watchlist name is not promoted and nothing is read from the
accounts layer. **Slow**, every 5 minutes, is every other listing (~4,300).
Sweeps take half the Nasdaq gate at most, fast batches first, and a gate
cool-down holds them. A failed batch keeps its names' last prices **and their
times**, so they age rather than blank. During the session a price is the live
quote; outside it, the last regular close and its move by the map's dated join,
never the extended print — and outside the session the tiers capture that
close once and rest. Nasdaq's Night Session (21:00–04:00 ET, from 6 December
2026; the batch quote's "PRE_MID_GT" and "POST_MID_GT") is read as a
non-regular session, `night`, as after hours is: a night row never replaces a
close the store holds (`merge`), holds one itself only when its last trade is a
night trade (`nightTrade`; a thin name's evening row states its change from the
close before), and the store rests through the night as before
(`design/overnight-session.md`, Part A). The night print is the header's
second line only (below), never the store's, the rail's or the map's. ~1.5 MB
of heap for 5,300 names.

One log line a sweep. A failed batch is retried once as two halves, so one
name Nasdaq's vendor chokes on costs its half, not twenty. The interface and
the cadence variables (`PRICE_STORE_*_MS`, `PRICE_STORE_GATE_SHARE`; one that
does not parse is logged and its default used) are the docblock of
`prices.ts`. Under Vitest no store is built — a suite installs one over fake
sources with `setPriceStore`. Phase 2 moves the readers
onto it and deletes their own price reads; the terminal's headline, the rail
and the chart's live fold read it (`/api/snapshots`); so do the map, its
sector averages, breadth and the rail's movers (`/api/overview`), and the
screener for every listing (`/api/screen`).

## Accounts

Identity Platform for credentials, Firestore for personal data, both reached
only from `lib/server/accounts/`. The browser holds a five-day `__Host-session`
cookie and nothing else.

**The cookie is verified on every request, and that is affordable** because
`verifySessionCookie` without `checkRevoked` is a local signature check against
Google's cached certificates — no network call. `checkRevoked` costs a round trip
and is spent only on writes under `/api/me`. The residual is stated rather than
hidden: a stolen cookie can read profile data until it expires or a write is
attempted. `hooks.server.ts` resolves it once into `locals.session`; no route
reads a cookie itself.

**Notes are private data in the same store** (`design/notes.md`, section 9):
`users/{uid}/notes/{SYMBOL}`, one document a name holding at most 100 notes,
each save, edit or delete one transaction on it (a name's every note too,
`DELETE /api/me/notes/{SYMBOL}`), `deleteAll`'s
`recursiveDelete` taking them with the account; `/api/me/notes` is 401 signed
out, 404 for a malformed symbol or an unknown id, 422 naming the field, and
the index reads each name's `count` and `latest` through a field mask, never
its notes.

**A failed sign-in says "Email or password is incorrect", for both, always** —
and an unknown address still costs a full password derivation, so the two cannot
be told apart with a stopwatch either. Whether a given person has an account on a
trading product is not public information. The `Identity` port refuses to *carry*
the difference: `signIn` returns `null` for no-such-user, wrong-password and
disabled alike, so no caller can leak it by accident. `POST /api/auth/reset`
answers 204 either way for the same reason. Sign-up cannot keep that promise and
does not pretend to — a taken address has to be reported — and the mitigation
there is the throttle.

**Throttling is not defence in depth here.** Calling Identity Platform from our
server means every attempt reaches Google from one egress address, so its own
per-IP heuristics see a single client. `throttle.ts` replaces a defence this
architecture switches off, keyed on both the address *and* the email so a
distributed spray against one account still runs out.

**Two drivers behind each port.** `gcp` is Identity Platform and Firestore;
`memory` is an in-process implementation that a fresh clone runs on, so
`npm run dev` and `npm test` need no credentials and no project. It is not a
fake — passwords are scrypt-hashed, revocation revokes — but it announces itself
at startup and **refuses to start under `NODE_ENV=production`**, because a
deployment that looks healthy, accepts sign-ups and loses them at the next
revision is a failure discovered by a user.

**The password rule is the form's rule**, to the character: at least ten
characters, one of them not a letter. It lives in `domain/account.ts`, the hint's
green state reads the same function, and Identity Platform's own policy has to be
configured to match. A server that quietly wanted more would reject a password
the form had just marked as acceptable. That policy can say "ten characters" but
not "one of them not a letter", so a reset does not use Google's hosted page:
the mail links to our `/reset`, and `POST /api/auth/reset/confirm` checks the
whole rule before Identity Platform sees the password.

**Persistence is a write-through, not a rewrite.** `watchlist.symbols` is still
the render source of truth and `add()` is still `push` — the network write
happens behind it, debounced, as a whole-list `PUT`. Wholesale because order is
part of the value and a whole-array write is idempotent, so a retry cannot
produce an order nobody asked for. A failed write rolls back to the last
acknowledged state *unless the rail was edited since*; preferences are allowed to
fail quietly, a watchlist is not, because one that silently disagrees with the
server is one you curate twice.

**An account keeps two lists on Free and ten on Plus, fifty names each on
both** (`FREE_LISTS`, `PLUS_LISTS` and `MAX_WATCHLIST` in `domain/account.ts`,
read through `entitlements`; owner, 4 December 2026). Lists past the plan's
cap — lists 3–10 after Plus ends — are kept, never deleted: `GET /api/me`
lists them as `ApiLockedList` (name, count, date, no symbols), a `PUT` on one
or a third list on Free is a 402, a `DELETE` is allowed and opens the next
(`openLists`: the first two in stored order). And
`watchlist.lists` is the one copy of them on the client: the rail draws the
active one (`watchlist.symbols`, where every add goes — the Viewing row's
"Keep on Semis", search opened from the +, the screener's +) and the account
page counts all of them, so neither trails the other. `prefs.activeList`
remembers the list on show; an id the account no longer has is its first.
`POST /api/me/lists` creates one with a server-set id, `DELETE
/api/me/lists/{id}` removes one, and a rename rides the list's own `PUT`;
past ten, or the last list, is a 422, checked by each store inside the
write. A `prefs.activeList` naming a locked list reads as the first open one
and is not rewritten, so renewing returns the reader to it. Signed out there is one list, the browser's, and no switcher.

Signed out, the same path writes `localStorage`, and that is **the browser's
list, never merged with an account's** (owner, 30 November 2026). Signing in
shows the account's list as stored, writes nothing back and leaves the
browser's list untouched, so signing out shows it again.

**A new account seeds from the browser's list** when the visitor curated one:
sign-up sends it, and the server keeps what `seedList` in `domain/account.ts`
accepts — `SYMBOL`-shaped, deduplicated, at most `MAX_WATCHLIST`, malformed
entries dropped rather than refused. No list, or nothing left of it, and the
account seeds from the live tape — the eight largest names, the gesture the
rail's empty state already offers — rather than eight tickers typed into a
constant. If the tape read fails the list starts empty, because a sign-up must
not fail because Nasdaq was slow.

## Billing: Meridian Plus

**Meridian has two tiers, Free and Plus** — $2 a month or $20 a year (owner,
4–8 December 2026). This **reverses** the owner's decision of 2026-10-31
("treat everything the same tier for now"), under which the billing machinery
was built and kept dormant. The design is `design/plus.md`; the plan is #367
and its issues #357–#366. Production keeps billing **off** — nothing gated,
`/api/billing/*` answering 404 — until the owner adds the Stripe keys (#358).

**Plus holds six things** (`PLUS_FEATURES` in `data/api.ts`): the Earnings tab
(its four prints and the income-statement Flow), the Ownership tab (the whole
13F register, its changes, the insider counters and Form 4 rows), Macro
(meetings, the median path, releases, the curve, EFFR and SOFR), Congress
(every window, member pages, holdings), Notes (up to 100 a name), and ten
watchlists (Free keeps two; fifty names each either way). **Everything else is
free to everyone**, including the four things the dormant layer once named —
the option chain, the screener's per-symbol columns, extended-hours prices and
the chatter history — and **Signal Read, whole**: its sentence does not change
by plan.

**A locked feature is a showcase of it** (owner, 10 December 2026: "I want to
lock the entire feature. Rather than now some pages would show a little sneak
peek." — reversing the free slices of 4 December; 11 December: "Think of this
similarly to product marketing page … A product marketing page, a landing
page. Make it nice."). A reader who is not entitled sees
`plus/PlusShowcase.svelte`, a small landing-page section for the feature: a
"Meridian Plus" eyebrow with the lock, a headline about what the reader gets, a
lede, three points with icons, and the button for their state — no figure,
row, date, count or "N more" from the feature. Every word of it, for all seven
surfaces, is one table, `data/plusShowcase.ts`. Beside the copy (from 720px of
its own box; under it, narrower) are the **product shots** (owner: "the
pictures that is like a product advertisement screenshots"), framed so they
never read as the page's content: the desktop shot in a browser window, the
phone shot in a phone over its corner, on a stage of their own
(`--showcase-*` in `tokens.css`), capped so their text is thumbnail-sized, with
a "Preview · example data" chip; both lazy, with `alt` text. The pictures are
the app's own components drawn from `data/samples.ts` — one fictional company,
Example Corp (`EXMPL`), made-up holders, insiders and members of Congress,
every date in a 2029–2031 sample year, fixed values typed by the `Api*` wire
types — on the dev-only page `/dev/plus-shots/{shot}`, through each
component's `sample` prop, which no app page passes; `npm run plus:shots`
(`scripts/plus-shots.mjs`) retakes them after a design change and they are
committed. No picture names a real company, fund, member or person, and none
credits a publisher (no "From the SEC", no Clerk disclosure, no sources line,
no "Treasury curve"). The lock asks for nothing but its two images, and the server
is unchanged by it. The
trim is still the server's, never the browser's, and a route has two answers
for that reader. **Where a free feature reads the same response, it answers
`200` with that feature's inputs and nothing else**: the route reads its full
composition through `cache.ts` as before, asks `access(locals, feature)`, and
cuts with a pure function in `domain/lockedAnswers.ts` — a body marked
`locked` that **omits** the withheld fields rather than emptying them, so an
empty list on a whole body still means "none". What travels, and for whom:
`/api/earnings`, every print's period, date and EPS and `missing` — Signal
Read's Earnings check and the price chart's "E" badges; `/api/ownership`, the
insider check's finding, judged on the server over the whole record
(`CheckInput.insider`) — Signal Read; `/api/macro`, the 2- and 10-year yields
on the latest curve, its date and the next decision's days — the rail's Rates
block; `/api/me/notes`, each kept name and its count — the account page, which
lists them to delete. `partial` survives — a feed that is down reads as down,
never as a lock. **Where nothing free reads it, the route refuses before its
read** with `402`, `{ error, source: 'plus', status: 402, code:
'payment_required' }`: the income statement, the Congress feed and member
pages, one name's notes. Note writes and a third list are the same 402.
Because the cut is after the cache, the rail's `/api/read` still reads the
whole, and `lockedAnswers.test.ts` proves Signal Read's sentence is the same
by plan.

**When Plus ends, nothing is deleted** (owner, 7 December 2026). Notes and
lists 3–10 stay in the store; the lock is computed on every read from
`planOf`. Reads answer the lock — a name's notes a 402, the index each kept
name and its count, `/api/me` the locked lists by name and count; writes are a
402; deleting a kept note, a name's kept notes (the account page's Delete) or
a locked list is allowed (lead, 8 December 2026);
the account download reads the store directly and always holds everything
(`exportAccount`, pinned by a test).

**Who is entitled.** Billing off: everyone, to everything. A signed-out caller:
locked — Plus needs an account. A session: its plan, read from the accounts
store through a **sixty-second in-process memo** keyed by uid, dropped by the
webhook's write and by sign-up. **The memo assumes one server process**, which
is how production runs (one VM); a second instance would need it moved. The X
poster: `POSTER_TOKEN` (below, and `## Posting to X`).

**Gated responses are `private` while billing is on, entitled or not, and
`public` while it is off** (`gatedCache`). A gated route answers different
things to different callers, so `public` on `/api/ownership` would let a CDN
hand one reader's whole register to the next reader's lock — a paywall
defeated by a cache header. Only the *edge* cache is lost; `cache.ts` still
holds and single-flights the upstream read. `/api/plus`, the terms, is the
same for everyone and `public`.

Stripe for subscriptions, driven from `lib/server/billing/` over its REST API —
no SDK, for the reason `identity-gcp.ts` calls Identity Platform by hand. The
browser never holds a publishable key, a client secret or a card field: Checkout
and the Customer Portal are Stripe-hosted pages, our server asks for a URL and
the browser follows it. `/api/*` stays the only origin the page talks to, and no
card number is ever in scope here.

**The subscription lives in the accounts store, not a store of its own.** What
someone pays for is their private data, and "`lib/server/accounts/` is the only
code that can read private data" is a sentence this repository keeps true. The
billing layer drives Stripe and has no database.

**There is no `plan` field.** There is a Stripe status, and `planOf` in
`domain/billing.ts` is the only thing that turns one into access — so a lapsed
subscription stops entitling the moment its status changes, with no second write
to forget. `trialing` entitles. `past_due` deliberately still entitles: Stripe
retries a failed renewal for about two weeks, the usual cause is an expired
card, and cutting someone off on the first failed attempt costs more than two
weeks of service. `unpaid` is what it becomes when those retries are exhausted,
and that does not.

**The launch offer** (#366): while `LAUNCH_OFFER=on` runs (through
`LAUNCH_OFFER_UNTIL`, a New York date) and billing sells, an account created
then gets 90 days of Plus with no card — `startTrial` from `signUp`, retried
on the next sign-in or `/api/me` while it still runs and only for accounts
created during it (`trialOwedAt`) — and `ApiPlusTerms.offer` is the one field
the sign-up box, the lock buttons, the plans page and the corner card read
(`domain/offer.ts`; reminder in-app only, from seven days before the end).

**The gate is in `routes/api/`, and can only be there.** The app is
`ssr = false`, so anything the client does with `ApiEntitlements` is
presentation — a hidden button is a hidden button, not a locked door, and
`/api/ownership/NVDA` is one `curl` away regardless. `access` and
`requireFeature` are the paywall; the wire's `features` list exists so the UI
draws its chips from the same table the server refuses from, and a panel draws
from its own response (`locked`, a 402, or the whole), never from `features`.

**The X poster's token.** `POSTER_TOKEN` (at least 32 characters; shorter is
logged and treated as unset), sent as `x-meridian-poster`, turns into
`locals.poster` in `hooks.server.ts` — GET and HEAD only, compared in constant
time over SHA-256 digests — and entitles the four market features (earnings,
ownership, macro, congress), never notes or lists. No account, no Stripe
record; one log line a request it entitles, never the token.

**Only a signed webhook grants access.** `success_url` is a redirect target
anyone can visit, so reaching it proves nothing and writes nothing. The HMAC in
`signature.ts` is the entire authentication of `POST /api/billing/webhook` — that
route has no session, because Stripe calls it from its own servers. Stripe
delivers unordered and at-least-once, so every write is guarded by the *event's*
timestamp (`supersedes`); that is also what makes redelivery idempotent without a
processed-event table. The second allowed writer is our server's own authenticated call to Stripe
that creates the launch trial (`startTrial`, built in #358, called from sign-up
by #366): an answer as trustworthy as the webhook — our secret key, Stripe's
TLS — stored through the webhook's own merge and stamped with the
subscription's `created`, so the webhook for it lands as a no-op or an update.
`cardOnFile`, from `customer.updated`, carries its own stamp, so a card event
and a subscription event cannot overwrite each other.

**Deleting an account cancels the subscription first, and may fail the delete.**
The customer id lives in the record the deletion erases, and once it is gone
nothing can reach the portal to stop the charges. It is the one ordered pair of
operations in the private API.

**With no Stripe keys configured, nothing is gated** — the opposite of the
accounts layer's refusal, and deliberate. A gate is a promise there is a way
through it; with no checkout page, gating would not be a paywall but a feature
that stopped working on `git clone`. `ApiEntitlements.billable` and
`ApiPlusTerms.billable` are how the client tells "you could upgrade" from "this
build sells nothing", the same job `durable` does for chatter history. The
`memory` billing driver, which grants Plus to anyone who asks, refuses to start
under `NODE_ENV=production`.

**The owner's preview** (`PLUS_PREVIEW`, a list of email addresses;
`server/billing/preview.ts`, `domain/plusPreview.ts`) lets the owner see Plus in
production before Stripe: a signed-in account whose listed address is verified
is answered as if billing were on, in the state a "View as" chip picks (Free,
Plus, Trial, Past due, Plus ended, Visitor; the offer on or off), through the
same `access`, locks and entitlements. "Verified" is the store's copy,
which only our `/account/action` page writes; a stored `false` is checked
against Identity Platform (one lookup by uid, on sign-in and at most once a
minute on reads, `domain/verifiedSync.ts`) and repaired toward `true` only,
because a link opened on Google's hosted page confirms the address there
alone. It is safe because it is per request
and per account: everyone else's answers, headers and cookies are unchanged,
`billable()` and `/api/billing/*` are untouched, the state is the owner's own
cookie and is never written to the account, and every answer it changes is
`private, no-store`.

## Posting to X

Meridian posts to its X account by itself (owner, 3 December 2026: fully
automatic, the owner's share cards rather than screenshots). The poster is
`scripts/post/run.mjs`, run by `.github/workflows/post-x.yml` on a GitHub
Actions runner — a machine GitHub starts for each run and deletes after —
never on the VM: the cards are drawn by the page and only a browser can copy
them, the VM has neither a browser nor the memory for one, and the X keys stay
off the public server. **Google Cloud Scheduler starts it**, not GitHub's cron:
the job `meridian-post-x` (`deploy/schedule-x.sh`) dispatches the workflow at
08:10, 08:45, 16:10 and 16:45 New York time on weekdays with `scheduled=true`, which keeps
the run from being a `--manual` one; GitHub's own `schedule:` started Monday 7
December 2026's runs 5–8 hours late and skipped the morning ones (owner, 8
December 2026: "Go with google cloud scheduler entirely"). The dispatch token
is a fine-grained GitHub token in the job's header, and it expires. The full
reasoning is `scripts/README.md`, "Why it runs on GitHub Actions". It is a
reader of the public site: it reads `/api/*`, opens the page whose share card
it attaches, presses Copy image and posts that PNG, so every image on X is the
card a reader would paste (`src/lib/share/`). The Flow card and its reads are
Meridian Plus while billing is on, so the poster carries `POSTER_TOKEN` (a
server variable and an Actions secret of the same value, at least 32
characters) as `x-meridian-poster` on its own reads and, in the browser, on
this site's `/api/**` only (`ctx.route`, never `extraHTTPHeaders`, which would
send it to every host the page touches); the server entitles its GETs to the
four market features, and each run logs at start whether billing is off, on
with the token, or on without it — when flow posts are refused (#357,
`scripts/README.md`). Three kinds — a large company's
statement once its 10-Q lands, the map at the close, the Signal Read on the
stock Reddit mentions most — and every rule and word is `domain/socialPost.ts`:
today's figures or nothing, $50B+ statements, $10B+ names, never a key twice,
one post a day at most (owner, 4 December 2026: "1 post (with reply) per day
for now"), the link in a reply. **Earnings first** (owner, 4 December 2026: "I
don't like the House trade. I think House trades are late reports, and it's not
driving attention. Earnings do."): a statement posts whenever one is there; with
nothing posted by the close, the 16:10 New York run posts the day's fallback
right after the close once SPY's and QQQ's moves are both today's, the 16:45
run if they were not yet (owner, 8 December 2026) —
the map on a big day, the Signal Read otherwise (owner, 4 December 2026: "we
should post market map when the SP500 or NASDAQ has a very big move day. If
not, we check stock signal."; SPY ±1.5% or QQQ ±2.0% in today's session, the
card header's funds, `indexDay`) — and a fallback with nothing to post (a holiday included) posts
nothing, never the other kind; weekends post nothing (`mayPost`). House trades
are no longer posted; the Congress feed on the site is unchanged. It signs in with OAuth 2.0 (`domain/xAuth.ts`; X turned OAuth 1.0a
off for apps made from 1 December 2026), and the owner runs nothing (owner,
4 December 2026): the **Approve X** workflow (`.github/workflows/x-authorize.yml`,
`scripts/post/x-approve.mjs`) sends X's approval link to Discord, the owner taps
Approve, X redirects to `GET /api/x/callback` — which holds no keys and keeps
the code two minutes under its 256-bit state for the runner polling
`/api/x/callback/{state}` (`domain/xCallback.ts`) — and the runner trades it
and seals the refresh token into `x-token.json` on `social-state`.
`scripts/post/x-authorize.mjs` is the terminal alternative. Every run that
posts trades the refresh token for an access token and commits the next one
before posting. The record is `posted.json` on the `social-state` branch.
**Approved is on**: once that token exists, every run that is not a dry run
posts to X, and the repository variable `X_POSTING=off` is the kill switch
(owner, 4 December 2026). Before approval, or switched off, with the
`DISCORD_WEBHOOK_URL` secret each draft — the text with its card, then the
reply — is sent to the owner's Discord channel and recorded like a post, so it
arrives once (owner, 3 December 2026: drafts posted by hand first, the X API
later, delivered to Discord). With neither it is a dry run whose drafts are the
run's page and artifact. Setup is
`scripts/README.md`.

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

## Recurring UI patterns

**CSS owns responsive sizing.** Components don't take size props that media
queries then fight with `!important`. When a prop-driven style must also change
at breakpoints, pass it as a `data-` attribute and match its specificity —
`StatGrid` does this with `data-columns`. Same specificity, declared later, wins
cleanly.

**A panel is not finished until it has been drawn at 390px.** Every view scrolls
inside itself and `AppFrame` is `overflow: hidden`, so a row of fixed-width
columns that is half again wider than a phone does not push the document
sideways, raise a scrollbar or clip anything — the view's own scroller quietly
absorbs it, and the reader meets a table whose right-hand columns are off the
edge with no sign they exist. Macro and the Ownership tab both shipped that way.
The `phone` suite in `check:ui` is what now catches it: it fails on any element
that scrolls sideways without `data-sideways`, at every route and every drawer
panel. What a too-wide row should do instead — drop columns, take a second line,
or scroll deliberately — is `design/README.md`, under Responsive.

**Conditional interactivity is two branches, not a ternary.**
`role={covered ? 'button' : undefined}` with a matching `tabindex` ternary is a
real accessibility bug — a focusable element with no interactive role is a
keyboard trap. Write both branches sharing a `{#snippet}` for the contents, as
`SearchResultRow` does. Neither the screener rows nor the map tiles need it any
more: both open every row they draw, so there is no condition left to fork on —
which is the better fix where it is available.

**One computation, two consumers.** `SignalsTab` renders the `Read` the page
already built; it never calls `checks()` itself, so the sentence and the board
cannot disagree. The meter's bar labels and the checks the sentence names come
from one table, `domain/checkNames.ts`, so every check the sentence names is a
bar a reader can find — named on hover only (the slot's title, and the crest's
own label under the pointer), with no row of the eleven names under the bars at
any width, the owner's choice of October 2026; what is under them from 1280 is
the four group words of `CHECK_GROUPS` in the same file (#199) — and the stance describes the signals ("AAPL's signals tilt bearish"), never the
price. The watchlist rail's meters are the same read again: `readFor` in
`domain/signalRead.ts` is the one function the page and `/api/read` both call,
and the open name's row draws the band's own read once its inputs are in.
Same principle behind the map's sector averages, its breadth count and the rail's movers being reductions of one set of rows — the S&P 500's
last-session moves. The screener is a different population on purpose (see
below), and nothing on the map is computed from it.

**A page's name is one table, for a tab and an unfurl** (#423, #424;
`domain/pageHead.ts`). Each route's `<svelte:head>` sets its title from it —
the terminal's is the header's headline, `NVDA 122.55 +2.79% · Meridian` — and
because the app is `ssr = false` a crawler sees only `src/app.html`, whose
site-wide description, Open Graph and Twitter tags `hooks.server.ts` rewrites
per path from the same table (`headFor`, `rewriteHead`): words only, a
company's name only where the roster is held in memory (`nasdaq.heldName`),
never an upstream read or an await, never a price.

**Errors are panel-scoped.** `ErrorPanel` is a component, not a route-level
`+error.svelte`, because a route boundary takes down the whole view when one
panel's upstream failed.

**Animation is rare and specified**, and everything that moves is one of two
things: a change the reader chose, or a measurement drawn once as it arrives.

The first is the route change — 220ms fade and rise as the workspace is
replaced — and one dated exception: the terminal's condensed bar slides in and
out over the same 220ms (height and opacity on `--ease` / `--dur-view`) when
the reader scrolls into or out of the drawer, because it answers a scroll the
reader chose and never moves on a data refresh (owner's choice, October 2026). The ⌘K panel, the drawer's tabs and a mark that drew
itself were all built against this rule and all removed: individually fine,
together they made the product acknowledge every click, and a terminal that
answers back competes with the figures on it. The bar is a whole workspace
vanishing, not a click. The Earnings tab's flow built a ribbon-drawing arrival
and lost it too, at the owner's request (October 2026): it is simply there when
it loads.

The second is where the motion actually goes — the conviction meter, the
fear & greed dial, the map's sector blocks, the Earnings tab's
reaction bars — and it carries a condition: **on arrival, never on a refresh.**
These all sit over polled upstreams, and the keys enforce it: a sector keyed by
name, a tile keyed by symbol and a bar card keyed by its reported date are updated rather than replaced when prices move, so a mount animation has nothing
to replay on. A value that changes after it is drawn eases instead
(the dial's needle), which moves colour or angle but never position.

Sets of related results land on one beat (`--stagger`, or `--stagger-wave` for
the meter's checks); the signal board, the meter's other rendering of one
`read()`, appears at once rather than replaying an arrival on every opening of
the Signals tab; the earnings bar cards land on `--stagger` in chronological order, oldest to
newest, so the strip finishes on the most recent print. The design still forbids animating price digits, rows on sort, the
watchlist on reorder, or the chart on range change.

CSS animations opt out via `@media (prefers-reduced-motion: reduce)`, which
covers everything drawn on arrival; the route change reads the preference in JS
(`prefersReducedMotion`), since no media query reaches a `fly`; the condensed
bar snaps under it. The tick flash
and the map tile's hover hairline are kept under it; everything else goes.
`design/README.md` has the full statement, including what was turned down.

## Things that are deliberate, not oversights

- **Meridian draws its own chart**: one line of closing prices in plain SVG,
  with no charting library — nothing to license or credit. It reads the same
  `/api/bars` as the toolbar's readout and the checks, so the sentence cannot
  contradict the picture above it. `domain/chart.ts` folds the 20-second price
  into the last bar once, while Nasdaq's market status says the market is
  open, and the page hands that one result to both the chart and the readout.
  On the daily ranges it also draws the evidence three checks read (#205):
  the 20-day and 200-day means, toggled in the toolbar by chips showing the
  board rows' figures, each reported print as a rule and an "E" badge whose
  tip is the Earnings check's finding, and the last price as a tag on the axis
  — all from the checks' own code over their own bars
  (`domain/chartOverlays.ts`). Still no candles, volume, zoom or drawing tools.
  The TradingView iframe that drew it before is kept behind
  `PUBLIC_TRADINGVIEW_CHART=on`, read at runtime from the server's
  environment; it draws from TradingView's own delayed feed, and in that mode
  the chart and the figures can disagree by however far behind that feed runs.
- **The 1D chart is the regular session, with the extended hours beside it in
  grey** (owner's choice, 31 October 2026). The session, 09:30–16:00 ET (or
  to an early close), is the coloured line with its wash, measured from the
  previous session's close as the daily bars record it, and it is all
  `/api/bars?range=1D` answers — the toolbar's readout, the live-price fold
  and the `5D` collection read it alone. Nasdaq's intraday feed runs
  from 21:00 the evening before to 20:00 (the Night Session's minutes, from
  6 December 2026) and writes Eastern wall-clock time as if it were UTC;
  `sources/nasdaq.ts` converts it and marks each bar outside the session
  `night`, `pre` or `post`, served from the same read and cache entry by
  `/api/bars/{symbol}/extended`; `intradaySession` keeps only the unmarked
  bars, so no night bar reaches `5D` or the intraday store. The chart draws them as an unfilled
  `--chart-extended` line: after hours whenever it exists, the axis running to
  20:00; the pre-market only before the session has a bar, so it never
  squeezes the session into two-fifths of a phone. A day with neither draws
  09:30–16:00 exactly (`intradayDay` in `domain/chart.ts`). The header's
  extended print **is** folded onto the grey line, at the time it traded
  (`withExtendedPrint`; owner, 6 November 2026). This was declined while
  the print was stamped only when fetched; it now carries `tradedAt`, the
  trades table's own time, so it can be placed exactly as the live price is
  placed on the session's line — a print older than the line's last bar, or
  undated, or from another session or day, leaves the line alone. In an
  extended session the page also re-reads the grey line once a minute, the
  server's hold of the chart read, so it no longer stops where it was when
  the name was opened. The reverse holds too (owner, 9 November 2026): the
  header's print is never older than the grey line's newest point. The
  trades table runs about fifteen minutes behind and the chart read about one
  (18:22 against 18:37, 10 November), so `server/market.ts` `extendedHours`
  weighs the two and shows the table's print only when its trade is at least
  as new as the chart's last extended minute, else that point, at its minute,
  measured from the same official close (`domain/extendedPrint`). And a trade
  timed outside its session is never the extended print — `post` from the
  regular close (or the early close) to 20:00, `pre` 04:00–09:30 — because
  right after the close the delayed table can still answer the regular
  session's last trade (RIVN, a 14:53 trade shown at 16:02 as an after-hours
  −2.86%); such a print, or one that cannot be dated, is no print and no
  as-of line. The header's print says how current it is on the as-of
  line, marked for its session by an icon, a moon after hours and a sunrise
  before the open, in place of the words (owner, 7 November 2026): the trade's time on the reader's clock and its refresh ("☾ 7:19 PM
  PST · refreshes every 1 min" — the slower of the server's hold,
  `ApiExtended.refreshMs`, and the page's 20 s ask; `extendedStamp` in
  `domain/priceStamp.ts`). The print itself is set in the body ink with its move green or red by sign (owner, 10 November 2026); only its icon is muted. An after-hours bar's move is measured from
  the session's official close, as that print's is. `5D` is five sessions of
  fifteen-minute closes, collected as each session closes because the feed
  keeps nothing older, with the newest session drawn from the `1D` read itself
  — or, until five sessions have been collected for the name, five daily
  closes with a note saying why (see "Intraday sessions for 5D" above). `5D`
  draws no extended hours.
  Overnight, from 21:00, when Nasdaq's read has rolled to the Night Session's
  day and `1D` answers no regular or pre-market bar, `1D` draws the session
  that closed from the intraday store — its fifteen-minute closes ending on
  the daily close, from the previous close, under "Dec 10 session · 15-minute
  closes", with no open, high or low — or, with none stored, "No intraday
  chart overnight · Dec 10 closed at $341.43" over a dashed line at that
  close. Composed on the client (`domain/overnightDay.ts`); `/api/bars` stays
  Nasdaq's read. **Once the read has a night minute** (owner, 11 December
  2026; `design/overnight-session.md`, Part B) the night replaces the stored
  session, which `5D` then carries: one grey unfilled line through the night
  and the pre-market, its evening minutes dated to the next trade date
  (`tradeDay` in `domain/chart.ts`), the axis from 21:00 the evening before
  to 16:00, the previous close dashed — and at the open both fall away, as
  the pre-market alone does. The line is re-read once a minute in the night
  as in the other extended sessions.
  **The overnight print.** From 21:00, once a night trade exists, the
  header's second line is the Night Session's print, marked with stars in
  the moon's and sunrise's muted ink: "✦ 1:28 AM EST · refreshes every 30s",
  titled "Last overnight trade 1:28 AM EST, from Nasdaq's quote. Re-read
  every 30s." There is no night table, so it is the quote page's
  `primaryData` — taken only under the Night Session's word, with a stamp
  inside the night on its own date and not after the moment of asking, and,
  where the chart read has that minute, within its prices
  (`pickNightPrint` in `domain/extendedPrint.ts`; `primaryData` once held the
  regular close under the current minute) — else the chart read's newest
  night minute; and only on a night the market calendar states from its
  `pmOpenRaw`, so Sunday 21:00 needs no rule and a wrong inference reads as
  no night. It is measured from the headline's official close: today's
  before midnight, the last before today after it and on Sunday night,
  never Nasdaq's own change. Before the night's first trade, in the
  20:00–21:00 pause, and from Friday 20:00 to Sunday 21:00, the after-hours
  print stays at its own time. The headline, the rail, the map, the
  screener, breadth, movers, Signal Read and `5D` never carry a night move.
- **The map is finviz's default: the S&P 500 by GICS sector, coloured by the
  last regular session's move at every hour.** Membership, weight and sector
  are State Street's — SPY's daily holdings and the eleven Select Sector SPDRs,
  which partition it exactly (`sources/ssga.ts`); the industry under each sector
  is Nasdaq's label, which is a different scheme and is disclosed as such rather
  than mapped. The terminal header's tag beside the name is that same label,
  read from the same screener feed (`nasdaq.screenerRow`), so the header and
  the tile cannot word one company two ways; Nasdaq's coarse sector is drawn
  there only where no industry is published, and nothing where neither is
  (owner's report, November 2026). Tiles are sized by index weight, per share class, so Alphabet is
  not counted twice. The prices are the price store's (`prices.prices(members)`,
  every member in its fast tier), so the map makes no price read of its own;
  the screener feed, cached for hours, gives only the industry and the share count
  behind the hover card's cap (at the store's price, as everywhere; #405).
  In the session a tile is the store's `live` move. Outside it no feed answers
  the last session's move for five hundred names, so the store's `close` basis
  joins two that each hold half — the batch quote's last close and the
  screener feed's close a session earlier — and the join is dated and
  price-checked against one quote page before anything is coloured by it
  (`domain/lastSession.ts`, read by `dating` in `server/prices.ts`, the only
  caller). Where the join cannot be dated — the screener a session behind at
  a price that is not that session's close, as on 6 November 2026 — a row
  whose close its own stamp dates is measured from the batch quote's own
  previous close, once the anchor's quote page confirms both figures to the
  half cent (`previousClosesConfirmed` in `domain/priceStore.ts`) and that
  row's previous close is the one the session's live move was measured from,
  as the store's own sweeps of the session read it (`sessionPrev`) — on 18
  November 2026, 408 of 503 rows stated the session before's, and 163 changed
  between two reads; a store that did not see the session moves none this
  way; that is also
  what stamps replay's bases at 16:20. The index and sector funds have no
  screener row (it lists common stock only), so the join also reads each
  fund's own quote page — fifteen reads, outside the session only, at most
  once in ten minutes — and a fund's move is that page's "Closed at" change
  once it is dated to the last session at the row's close, ahead of its
  previous close, which the batch quote answered a session stale for some
  rows and not others on 18 November 2026 (`join.stated` in
  `domain/priceStore.ts` `headline`). A name neither can establish is drawn
  without a colour, never with a guess, and the eyebrow names the close the
  colours belong to. The
  sector averages, breadth and the rail's movers are reductions of these rows.
  **Replay** plays a stored session over today's members and weights: the
  newest six intraday sessions stored for `5D`, 15-minute frames each measured
  from the previous official close, the last frame the close itself, so it ends
  on the map after the close (`design/heatmap-replay.md`; `domain/mapReplay.ts`,
  and `reduceTape` in `domain/heat.ts`, which the live map's sectors and
  breadth use too). A session stored without bases is not offered; the memory
  driver has no Replay button.
- **The terminal's headline price and day move are Nasdaq's, through the
  price store, and the regular session's at every hour**, as the map's colours
  are. During the session they are the store's latest sweep of Nasdaq's batch
  quote — up to 20 s old for a fast-tier name, five minutes for the rest.
  Before the open, after the close, overnight, on weekends and on holidays
  they are the last regular close and its move from the close before it, by
  the map's dated join (`domain/priceStore.ts` `headline`). The rail and the
  chart's live fold read the same snapshot, so the header, the readout, the
  chart and the rail cannot disagree; a slow-tier rail row shows its price's
  time, and the header's line beside the price says its time and its tier's
  cadence (`domain/priceStamp.ts`). Open, high and low
  are the `1D` read's session (`domain/sessionRange.ts`), absent when it is
  another session's; the volume is the batch quote's, else the quote page's.
  A name the store does not hold yet waits for its first sweep, is promoted,
  and is priced meanwhile by one Nasdaq quote read (`domain/dayMove.ts`).
  Nasdaq is the one price source (owner, 5 November 2026), so every feature
  agrees. Cboe, which once answered the option chain, went behind Cloudflare
  on 25 November 2026: the chain moved to Nasdaq, implied vol left the
  product, and `sources/cboe.ts` is deleted. The extended
  print is never the headline: a delayed quote that follows the extended
  session answered INTC on a Saturday at Friday's after-hours trade beside a
  previous close already rolled to Friday's regular close, and read its
  after-hours −1.32% as its day after a −28.58% Friday. That print stays on its
  own line beside the headline (`domain/extendedBasis.ts`). Where the close
  cannot be read, the move is absent and the header shows a dash. Composed
  once in `server/market.ts` `snapshot`.
- **The screener searches every listing, on the server.** Every common-equity
  listing (~5,300: Nasdaq's roster and sectors, the exchange from its three
  per-exchange lists) is joined in memory to the price store's price — the
  regular session's at every hour, so outside it the last close and its move,
  dated in the eyebrow — and to the per-company columns (P/E, yield, beta, RSI,
  consensus), which a column warmer reads every ninety minutes for
  listings over $2B only, backed up to the market-data store so a restart
  does not lose them (owner, 5 November 2026; `server/screen.ts`, and "The
  screener's columns" above). `GET /api/screen` filters on any column, sorts and
  pages fifty rows, and answers the total; the URL carries the whole query, and
  a malformed one is a 404. A name with no value in a filter's column fails it
  and is counted as not checked, never as zero, and an empty result names the
  filter that emptied it (`domain/marketScreen.ts`). Preferreds, notes, ZONES,
  warrants and units are dropped by name, because the feed has no
  security-type field and prices each at its parent's market cap
  (`domain/equity.ts`).
- **The Option Chain tab is drawn only where there is a chain.** It is hidden
  once the nearest-expiry read has settled with none — Nasdaq failing, a refusal, or
  "no listed options" — and shown while that read is pending (owner, 25
  November 2026; `domain/drawerTabs.ts`). The drawer then shows Overview if the
  chain was the chosen tab, without overwriting the choice. A dated expiry the
  reader chose later failing stays inside the tab, as before.
- **The chain reads, it doesn't trade.** No ticket, no leg selection, no order
  path, and nothing in `domain/options.ts` prices a position.
- **The Earnings tab is two sections, both open, and the history opens on
  Bars, running oldest to newest.** The reaction history leads and the income
  statement sits under it with a header of its own — not a third view behind
  the Bars · Table toggle, where a reader had to find it — and each section
  loads, fails and states its absence on its own, so a fund or a fresh IPO
  with no prints still gets its statement. The
  tab's question is how the tape took the print, and that is a shape before it
  is a figure; the table is a click away and keeps the newest-first order a
  record is read in, along with the accounting columns the cards have no room
  for. A strip of bars is a series, though, so left to right is earlier to later
  as it is on any chart. The four bar cards share the row; where four would not
  hold their windows — a phone, a narrow drawer — they are a 2×2 grid in the
  same order, so the newest print is on screen without a sideways scroll
  (#242).
- **The Earnings tab measures four quarters, not the design's eight**, because
  four is what Nasdaq answers with for every symbol and no parameter raises it.
  The panel labels the span it has rather than drawing eight rows and dashing
  half — the same call the chatter panel makes about its own window. Its revenue
  consensus and guidance columns are permanently absent for the same class of
  reason: nothing keyless publishes either. The revenue *actual* is real, off the
  quarterly income statement, joined to the surprise table on the fiscal quarter.
- **The Earnings tab's Flow view draws profit green and a loss red**, the owner's decision of October 2026 that green and red mean gain and loss rather than price alone (`design/README.md`, rule 5). Costs are a muted red, mixed from the loss red by alpha so a loss still stands out from spending; revenue and its segments keep the accent; the pair is `--flow-profit` / `--flow-loss` in `tokens.css`.
- **Every flow reads left to right and ends on its bottom line** — Net profit or Net loss, in the last column either way (owner's choice, October 2026). A loss is a red node that carries on rightward (Operating loss → Pre-tax loss → Net loss); costs that nothing covered keep their full bar with the uncovered end outlined in red, and the loss beside them in the same column is that much. That pairing (`matched`) is how the figures balance without drawing a loss twice, once paying the costs and once carried forward. Income that offsets a loss branches off it. The full reasoning is the docblock of `domain/incomeFlow.ts`.
- **The Earnings tab's Flow section draws filed figures, not adjusted ones**, so
  META's year-ago quarter keeps its 87% effective tax rate and the margin change
  is the GAAP one, not a press release's. It is **a quarter behind until the
  10-Q** — EDGAR has the statement when it is filed and indexed, which is the
  next day for META and weeks later for a bank — and the caption says which
  quarter it is when the print is newer. It carries **no one-off annotations**
  ("includes a $10B legal charge"): those are press-release prose, and no filing
  tags a charge as part of a line. Its shape follows whatever lines the filer
  tags, and where they do not add up it draws nothing and says which lines
  disagree, rather than a balancing remainder nobody filed
  (`domain/incomeFlow.ts`). **Revenue by segment** is a column before Revenue,
  read from the filing's own XBRL instance because `companyfacts` carries no
  breakdowns: the reported segments when they sum to revenue within half a
  percent, products nested only where the filing nests them, and — the owner's
  call for Apple-shaped filers — the product split instead when the segments
  are only regions. Otherwise there is no column and the panel says why
  (segments that do not sum, one segment, none); never an "Other" to balance
  it. Segment operating income is a callout on Operating profit, not a ribbon.
  The segment read is settled apart from the statement: its failure draws the
  flow from revenue, says so, and is held five minutes
  (`domain/incomeSegments.ts`). Banks are not read for segments.
- **The earnings reaction windows are cumulative from one anchor**, the last
  close before the print could be traded — so `+1d` contains the gap and `+1w`
  contains everything, and a row reads as one story rather than five unrelated
  returns. Which session is the anchor depends on whether the company reported
  before the open or after the close, and no upstream publishes that for a *past*
  print, so the windows follow the slot the next scheduled report carries. That
  is the one inference in `domain/earnings.ts` and the tab's caption discloses
  it.
- **The macro view shows no market-implied rate path**, which is the number a
  reader arrives for. It comes from fed funds futures and no free keyless source
  publishes them; a figure derived from the curve would look exactly like the
  real thing and be invented, which rule 2 of `design/README.md` forbids
  outright. The panel states the gap and draws the two real things it has: the
  Committee's own median path, and the curve the market trades.
- **It is a median path, not a dot plot.** The published dot plot is nineteen
  participants' dots and their spread is most of what it is read for. The feed
  carries the medians alone, so the panel draws a path and calls it one.
- **The release calendar is a rolling window, the schedule is not.** Nasdaq
  answers for roughly six weeks either side of today; the Board publishes the
  current year and the next. So October's meeting has a date and no figures, and
  the row says so with a dash rather than being hidden. The next decision day is
  fetched explicitly even when it falls past the window, because it is the one
  row anyone came for.
- **Insider counters and insider rows come from different upstream tables**, and
  they do not reconcile: Nasdaq reports eleven open-market buys in three months
  while none appears in fifty rows of the transaction table. Both are shown, the
  footnote says they are separate reads, and neither is quietly adjusted to
  agree with the other. Signal Read's insider check counts the rows, never the
  counters, because only the rows can tell a scheduled-plan sale from a
  decision.
- **Plus holds six things, and each is locked whole** (owner, 4–8 December
  2026, reversing the one-tier decision of 2026-10-31; locked whole, the free
  slices removed, owner, 10 December 2026): the Earnings tab, the Ownership
  tab, Macro, Congress, Notes and ten watchlists. Without Plus each is its
  showcase — what the feature is for, the lock's buttons and framed product
  shots of fictional example data, never a real name or real data (owner,
  10–11 December 2026); what still
  travels from a gated route is only what a free
  feature reads — Signal Read's inputs, the chart's "E" badges, the rail's
  Rates block, the account page's kept notes to delete. Quotes, the chart, the company
  record, the map, fear & greed, search, news, Signal Read whole — and the
  option chain, the screener's per-symbol columns, extended-hours prices and
  the chatter history, which the dormant layer once named — are free to
  everyone. See `## Billing: Meridian Plus`, including why the gate is in
  `routes/api/` and nowhere else.
- **There is no Google or SSO sign-in.** Both would need a registered client
  with a third party, which is the one thing this repository has never required
  of anyone running it. They were first drawn disabled with a label saying so;
  the owner had the buttons removed in October 2026, because a control that
  does nothing is a lie on the screen whose whole job is to be believed.
- **The chain has no implied vol and no greeks, and nothing on screen is
  implied volatility** (owner, 26 November 2026): Nasdaq's chain carries
  neither, its greeks endpoint answers an IV of zero on every row, and
  computing either from delayed mids would look exactly like the published
  figure and be ours (`design/chain-from-nasdaq.md`, section 4). The
  Positioning card, the options-positioning check and the screener carry none.
- The root `README.md` has the full list under "Known gaps, all deliberate".

## Where the detail lives

Per-module rationale is in **docblocks next to the code**, and they are current —
prefer them to any prose here. Start with `domain/theRead.ts` → `domain/checks.ts`
(under 200 lines between them; they explain what the product is for), then
`data/api.ts` for the wire contract, then `state/resource.svelte.ts` for the
fetch/cache pattern the stores share.

| Topic | File |
| --- | --- |
| Wire contract, every shape and why | `src/lib/data/api.ts` |
| The price store: tiers, sweeps, the switch, the interface phase 2 reads | `src/lib/server/prices.ts`, `src/lib/domain/priceStore.ts` |
| Earnings: the five windows, the anchor, the one inference | `src/lib/domain/earnings.ts` |
| The Flow section: which quarter, which lines, which shape | `src/lib/domain/incomeStatement.ts`, `incomeFlow.ts` |
| The Flow section's segments: which breakdown, and why none | `src/lib/domain/incomeSegments.ts` |
| Macro: which upstream is authoritative, and the release tiering | `src/lib/domain/macro.ts` |
| Ownership: discretionary vs scheduled, and 13F staleness | `src/lib/domain/ownership.ts` |
| The profile: which Wikidata statement is current, and the Noyce trap | `src/lib/domain/profile.ts` |
| Screener: the whole market, searched on the server; the price store | `design/screener-whole-market.md` |
| News coverage: why stored, the documents, the cursor | `src/lib/domain/newsArchive.ts`, `design/gdelt-news.md` |
| 5D intraday: the session store, the population, the fallback | `src/lib/domain/intraday.ts`, `fiveDay.ts` |
| The screener's columns: the warmer, its cost, the backup's document | `src/lib/server/screen.ts`, `src/lib/domain/screenColumns.ts` |
| Which company a headline is about, and which outlets | `src/lib/domain/newsTagger.ts`, `newsDomains.ts` |
| Accounts: sessions, drivers, what a failure may say | `src/lib/server/accounts/index.ts` |
| Billing: the gate, and what a webhook is allowed to do | `src/lib/server/billing/index.ts` |
| Why the webhook's HMAC is the whole of its authentication | `src/lib/server/billing/signature.ts` |
| Design intent, brand, motion, state stances | `design/README.md` |
| Hosting: one Compute Engine VM, and why not Cloud Run | `deploy/README.md` |
| The three live drivers and what each catches | `scripts/README.md` |
| Running it, and what it costs | `SETUP.md` |

## Commits and PRs

- Do not add `Co-Authored-By` trailers, session links, or any other Claude attribution to commit messages or pull request descriptions.
- A session running as Team Lead (`/team-lead`) re-reads `.claude/skills/team-lead/SKILL.md`
  after any context summary and builds every brief from `brief-template.md` beside it.
