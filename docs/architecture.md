# Architecture & Layering

> Moved from `CLAUDE.md` during agent file cleanup. See [AGENTS.md](../AGENTS.md) for the summary and rules.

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


