# Meridian

An equities terminal: a persistent watchlist rail plus four workspace views
(Terminal, Market map, Screener, Macro) and a signed-out account screen. Its signature
is **Signal Read** — the product states an opinion in a full sentence, derived from
eleven per-symbol checks, instead of only showing numbers.

**Nothing on screen is simulated, and there is no API key to get.** Every figure
comes from a public source that charges nothing and asks for no account:

| Source | What it fills |
| --- | --- |
| **Nasdaq** | The company's name and website on Overview's profile, fundamentals, analyst ratings and price targets, short interest's settlement date and change (when its report is the one finviz printed), daily and intraday bars, the next earnings date, the reported earnings history, extended-hours prints, the option chain (every listed contract with its bid, ask, last, volume and open interest — no implied volatility or greeks), listing search, the news wire, a ~5,800-name universe for the screener, the batch quotes behind every price on screen (the server's price store), and the map's industry labels |
| **finviz** | Short interest on the Signals tab and in its check: shares short, percent of float, days to cover and the float, from its quote page as a daily morning scrape reads it (`scrape/targets.json`) |
| **State Street** | The market map's population: the S&P 500's members, index weights and GICS sectors, from the daily holdings of SPY and the eleven Select Sector SPDRs |
| **CNN** | The Fear & Greed index |
| **Federal Reserve** | The FOMC meeting calendar — the current year and the next, with the meetings that carry projections marked |
| **New York Fed** | The target range, the effective funds rate and SOFR |
| **US Treasury** | The daily par yield curve |
| **Stocktwits** | Retail positioning and message volume |
| **SEC EDGAR** | The Earnings tab's Flow section: the latest filed quarter's income statement and the same quarter a year earlier, from each filer's XBRL `companyfacts`, and its revenue by segment from the filing's own XBRL instance and label linkbase. And the headquarters on Overview's profile: the business address the company files, from its submissions record. Keyless; the SEC asks for a User-Agent with a contact, set as `SEC_USER_AGENT` |
| **Wikidata** | Overview's profile: when a company was founded, by whom, its current CEO, its headcount, and which file on Wikimedia Commons is its logo — matched by SEC CIK, else by ticker. CC0. Asked with the same contact User-Agent as the SEC |
| **Wikipedia** | Overview's summary: the first paragraph of the English article that the company's Wikidata entity links to — found by that sitelink, never by a title search — read from the REST `page/summary` endpoint with the same contact User-Agent. CC BY-SA 4.0; the tab links the article and the licence directly under the text. No article, or a disambiguation page, is no summary |
| **Wikimedia Commons** | The logo itself, read by the server and served from `/api/logo/:symbol`; the tab links each file's Commons page, which carries its licence |
| **The GDELT Project** | More coverage in the News tab beside Nasdaq's wire: headlines from a strict list of business, trade and general outlets, tagged to the companies they name, collected every fifteen minutes from GDELT's Global Knowledge Graph files and kept fourteen days. Headline, link, outlet and time only — the row opens the publisher. Free for any use with a citation and a link to [gdeltproject.org](https://www.gdeltproject.org/), which the tab carries |
| **TradingView** | Nothing by default — Meridian draws the price chart itself, in plain SVG, from Nasdaq's bars. `PUBLIC_TRADINGVIEW_CHART=on` swaps in their embedded widget, which fetches its own history |

Prices stream over Server-Sent Events (`GET /api/stream`) with automatic
fallback to 20-second `/api/snapshots` and `/api/extended` polling: the open
terminal symbol and TopBar index funds refresh on a bounded 4-second server hot
lane — streaming regular-session prints (`event: tick`) during regular hours
and extended-hours prints (`event: extended` across `pre`, `post`, and `night`
sessions) on the terminal header's second line while keeping the headline
locked to the regular close. Background watchlist rows push as the server's
25-second fast and 5-minute slow sweeps land. Everything terminates on our own
server so no third-party API key ever ships to browsers.

## Why there is a server

None of those upstreams sends CORS headers, and CNN answers `418` unless the
`Referer` names one of its own pages — a web page can only send its own address
there. A browser cannot call them. So `src/routes/api/` is not an
indirection added for tidiness — it is the only way this data is reachable, and
it is also the only place a cache can be shared across every open tab. The app
itself is still rendered entirely on the client (`ssr = false`); this is an API,
not SSR.

## Running

```bash
npm install
npm run dev         # http://localhost:5173
npm run check       # svelte-check
npm run test        # unit tests over src/lib/domain/
npm run check:api   # put every route and upstream on the wire
npm run build       # node server + client bundle
```

`test` covers the pure layer — the eleven checks, Signal Read, the statistics, the
screener query, the formatters and the account rules — plus the whole account
flow against in-memory drivers. It needs no network and runs in about a
second. `check:api` is the complement: it spends ~200 real upstream requests to
assert the *shapes* every route returns, and SSR-loads every state and domain
module, which is what catches a circular import or an init-time throw.

No configuration for the market data. Accounts are the exception: with
`IDENTITY_PLATFORM_API_KEY` and `GOOGLE_CLOUD_PROJECT` set they use Identity
Platform and Firestore, and without them they are held in memory for
development — the process says so at startup and refuses to run that way in
production. See [.env.example](.env.example), [SETUP.md](SETUP.md) for the
external services, and [CLAUDE.md](CLAUDE.md#accounts) for how the two
drivers, the session cookie and the throttle fit together.

## Stack

SvelteKit (Svelte 5 runes) + TypeScript + Vite on `adapter-node`. State is runes
in `.svelte.ts` modules; styling is per-component `<style>` blocks over the
tokens in `src/styles/tokens.css`. Every visualisation, the price chart
included, is hand-rolled SVG — no charting library (TradingView's embedded
widget can stand in for the price chart behind a flag).

## Layout

| Path | Holds |
| --- | --- |
| `src/styles/tokens.css` | Every colour, type step, radius and duration. Components never hard-code these. |
| `src/routes/api/` | The twenty-eight endpoints the browser reads. Thin — parse, compose, cache. |
| `src/routes/(app)/` | Routes inside the app frame, which fills the window. The group's `+layout.svelte` owns the top bar, the watchlist rail, and starting the feed. |
| `src/routes/(auth)/` | The standalone 1120×700 account screen — different chrome, so a separate group. |
| `src/lib/server/` | Upstream adapters, the shared cache, and the composition that turns eight reads into one company record. Never imported by the client. |
| `src/lib/server/accounts/` | The one part that is not a cached read of something public: sign-up, sign-in, sessions, preferences and the personal watchlist, over Identity Platform and Firestore. |
| `src/lib/data/` | The wire contract (`api.ts`), the client-side view shape (`view.ts`), the provider seam, and the provider that reads our own API. |
| `src/lib/state/` | Shared runes state, one module per concern. |
| `src/lib/domain/` | Pure TypeScript — the eleven checks, Signal Read, option reshaping, indicators, statistics, search, formatting. Unit-testable on its own. |
| `src/lib/shell/`, `terminal/`, `map/`, `screener/`, `ui/` | Components. |

`CLAUDE.md` carries the architecture in full — the dependency direction both
halves keep, the state conventions, and the rules every layer holds to. Per-module
reasoning lives in docblocks beside the code.

## Two rules the data layer keeps

**Absent means absent.** Every optional field that is missing means "we asked and
there is none" — never zero, never a plausible substitute. A fund has no P/E, a
name with no listed options has no put/call ratio, a listing younger than a
year has no 52-week low. Those render as an em dash.

**"Loading" and "none" are different answers.** One means ask again, the other
means stop asking. Pending reads draw a skeleton; settled-but-empty draws the
dash. Conflating them tells a reader either to keep waiting for something that
will never arrive, or to stop waiting for something that will.

Both rules exist because the dataset this replaced broke them. It had a value for
every field of every symbol, because for names outside a thirteen-entry fixture
the figures were derived from a hash of the ticker string — indistinguishable on
screen from a real P/E.

## What that changed

The migration removed more than a data source. Things that were wrong and are now
right, in rough order of how much they mattered:

- **The checks read real prices.** Three of the original seven — trend, RSI and
  MACD — were computed from a *seeded random walk*, and Signal Read turned those verdicts
  into a confident English sentence. The terminal was stating opinions derived
  from a pseudo-random number generator.
- **A check can now say "no data".** Every input is optional, so `ABSENT` is a
  first-class verdict, excluded from the evidence rather than counted as neutral.
  Signal Read weighs only the checks that answered, and the sentence names how many
  did when some did not.
- **RSI means fourteen days.** It followed the chart's range chip, so selecting
  `1D` produced a fourteen-*bar* RSI over five-minute candles under the same
  label. The checks read daily bars now, whatever the toolbar shows.
- **Trend and MACD are two checks again.** Both keyed off the MACD histogram, so
  they could never disagree — one check counted twice, inflating conviction.
- **The option chain is real contracts.** Prices came from what the code called
  "a caricature of Black–Scholes", with a fake volatility smile, ramped deltas
  and seeded open interest — an invented skew, which is one of the few things a
  chain is read to discover. It is now what Nasdaq lists: bid, ask, last, volume
  and open interest, and no implied volatility or greeks, which no keyless source
  publishes (`design/chain-from-nasdaq.md`).
- **The map and screener can update at all.** Both were module-level constants
  evaluated once at import. The map's day moves were also a *second, independent*
  set of hand-written numbers, so TSLA could render green in the watchlist and red
  on the map simultaneously.
- **Any listed symbol opens.** Five separate gates keyed off a thirteen-name
  fixture: map tiles were inert `div`s, screener rows no-oped, `/terminal/NFLX`
  silently kept the previous symbol, search results wouldn't run, and the
  watchlist refused real tickers.
- **Fear & greed is market-wide.** Every symbol had its own score, which was never
  a real quantity — CNN publishes one composite for the whole tape.
- **PEG is a PEG ratio.** It was `P/E ÷ (forward P/E × 0.4)`, which contains no
  growth term at all.
- **After hours is a real print.** It was 12% of the day's move.
- **Market movers rank the market.** They ranked the same thirteen names.
- **The skeletons and error panels do something.** `Skeleton.svelte` and
  `ErrorPanel.svelte` matched the design spec and were dead code, because nothing
  was ever genuinely loading or failing.

## Disclosure

The design handoff asks for a simulated-data disclosure "until real data is
wired". It is wired, so nothing says `SIMULATED DATA`. What is disclosed instead
is **how current** each price is, beside it: the terminal header's line under
the headline gives the price's time on your own clock and its effective cadence
("As of 11:32:05 AM PST · refreshes every 4s" while hot, or "refreshes every
25s" / "every 5 min" by background tier), or which session's close it is
outside the session — alongside the second line's extended-hours (`pre`,
`post`, `night`) trade time and `"refreshes every 4s"` cadence while streamed
over SSE (falling back to REST cadence if polling); a slow-tier watchlist row
shows its time. A failed refresh raises the stale banner, whose tooltip carries
the reason.

Per-field marks moved the same way. The dotted underline that meant "this figure
is simulated" now means "this figure is real but not current" — a short-interest
report is published fortnightly and carries its settlement date; option quotes
are delayed. The `sim` pill that marked a whole block is gone rather than unused: a
mark that can never be set still makes a claim by existing.

## Known gaps, all deliberate

- **Overview's profile is only as current as Wikidata, and says nothing
  rather than something stale.** A CEO is shown only when a statement is
  established as current — preferred, or started with no end and nobody
  after it (`domain/profile.ts`). Intel's nine CEO statements establish
  none (its current CEO is not on Wikidata as of October 2026), so the row
  is a dash. A preferred statement an editor has not yet closed still reads
  as current: Walmart's says Doug McMillon. Founding dates that disagree
  with no preferred one (Walmart 1962/1969, JPMorgan 1968/2000) are absent
  rather than chosen. The summary is the first paragraph of the company's
  English Wikipedia article and nothing else: a name whose Wikidata entity
  links no article (or links a disambiguation page) has no summary, and
  Nasdaq's company-written blurb is not shown in its place (owner's choice,
  2026-10-31). It is as current as the article's last edit, and only its
  first paragraph — the REST summary endpoint's answer — is read.

- **The short-interest check has no reading for most NYSE listings.** Nasdaq's
  short-interest table answered for every Nasdaq-listed name it was checked
  against in October 2026 and for none of the NYSE ones (JPM, KO, XOM, GME…),
  and no other keyless source publishes the fortnightly report. The check is
  `ABSENT` there — no report, not no short — and the sentence's basis says so.

- **One third-party script, and only where it is set.** With `CF_BEACON_TOKEN`
  on the server, the page shell loads Cloudflare Web Analytics' beacon: no
  cookie, page views and Web Vitals only. Without it — any clone, any dev
  server — the page loads nothing from anyone else. The token is read at
  runtime rather than committed so a clone's localhost traffic never lands in
  the live site's numbers. See `src/lib/server/beacon.ts`.

- **GDELT coverage is collected, not looked up — and only from the day the
  job first runs.** GDELT's per-company search allows about one request every
  five seconds per address, so a scheduled job reads its 15-minute files into
  the store instead (`deploy/collect-news.sh`), and nothing earlier than its
  first run is ever backfilled. With no database configured, the News tab is
  Nasdaq's wire alone.
- **A GDELT row's time is when GDELT read the page**, not when it was
  published: the files carry no publication time, so the row's age can run a
  little behind the article's.
- **GDELT tagging is strict, and its mentions are broad.** A one-word company
  name is tagged only when GDELT's own entity extraction found it, which misses
  some real headlines ("Dropbox Drops the Layoffs Hammer", whose row lists only
  Google). An article that names a company only in its body is shown on that
  company's tab too, which is the owner's call and includes passing mentions.
  The rules are in `src/lib/domain/newsTagger.ts`; every stored item records
  the tagger's version so the archive can be re-tagged.
- **GDELT does not reach the paywalled wires.** No Reuters, AP, Bloomberg,
  WSJ or FT article appeared in a day of files; they are on the allow-list for
  the day it does.
- **Social buzz is hours, not days.** The design draws fourteen bars of daily
  chatter. Stocktwits pages thirty messages at a time, so an actively discussed
  name burns through that in a few hours and a fortnight of history would cost
  hundreds of requests. The series is hourly and the panel labels the window it
  actually sampled rather than asserting one it did not.
- **The crowd is a sample, and says so.** It is the bull/bear split of the third
  or so of recent messages whose authors tagged one — not a survey. The panel
  reports `tagged of sampled`, because 90% bullish over nine messages and over
  nine hundred are different claims.
- **Intraday bars are aggregated, not exchange bars.** The `1D` feed is a
  one-minute price line with no volume, so its OHLC is reduced from real prints
  rather than reported. `ApiBar.volume` is absent there rather than zero.
- **The `1D` chart drops the pre-market once the session opens.** The grey
  extended-hours line shows the after hours whenever it exists, but the
  pre-market only before the first regular bar: kept all day, 04:00–20:00
  would leave the session two-fifths of a phone's width. The open's gap from
  the dashed previous close carries what the pre-market said.
- **The map's industries are Nasdaq's, under State Street's GICS sectors.**
  Sector is the Select Sector SPDR that holds the name, which is GICS. Nothing
  keyless publishes GICS *industries*, so the level under it is Nasdaq's own
  label for the company — a different scheme, which is how Thermo Fisher comes
  to sit under "Industrial Machinery/Components" in Health Care. The footnote
  names both sources rather than mapping one scheme onto the other by hand.
- **The map's last-session move is joined, not read.** Outside the session no
  free feed states the last regular session's move for five hundred names in
  one request; the map joins Nasdaq's batch quote (the last close) to its
  screener feed (the close before it) after dating the pair against one quote
  page. A name the join cannot establish is drawn uncoloured, and the caption
  counts them. The figures are Nasdaq's at each hour: from 20:00 ET it reports
  the official close, which can differ by a few cents from the 4:00 PM print it
  showed after hours (BRK.B $540.46, then $539.82, on 20 October 2026).
- **Screener columns cover listings over $10B only.** P/E, yield, beta, RSI
  and consensus are eight upstream reads a company, so a warmer reads them
  hourly for the ~920 listings over $10B, and nothing below. A filter or sort
  on one of those columns says how many names it could not check — "RSI < 30
  could not check 4,402" — because a name with no value is never counted as
  zero, and a ranking over the names that have one otherwise looks complete.
- **Earnings history is four quarters, and the panel says four.** The design
  asks for eight. Nasdaq answers with four for every symbol tried and no
  `limit`, `range` or `assetclass` raises it, so the tab labels the span it
  actually has — "last four quarters", "Median · 4Q" — rather than drawing eight
  slots and dashing half of them. Same call the chatter panel makes about its
  own short window.
- **An earnings row has no revenue consensus and no guidance.** Nasdaq's analyst
  endpoints forecast EPS only, and nothing free carries guidance in any form, so
  those two columns are permanently em dashes. Revenue's *actual* is real — it
  comes off the quarterly income statement — which is why the column reads
  `— / 177.8B` rather than being removed: half of it is a figure, and the other
  half is a gap worth seeing. The most recent print usually has no revenue
  either, because the income statement lands a quarter behind the surprise
  table.
- **The Flow section is the filed quarter, and can be a quarter behind the print.**
  EDGAR has a statement once the 10-Q is filed and indexed — the next day for
  META, weeks later for JPM — so between the print and the filing the view
  draws the previous quarter, and its caption names both. The figures are GAAP
  as filed, never adjusted, and carry no one-off annotations, which exist only
  as press-release prose. Its shape follows the lines each filer tags: a bank
  has its own, a loss is drawn as red nodes carried on to a net loss at the right edge, and a statement
  whose lines do not add up — an insurer, or a large minority interest — draws
  nothing and says which lines disagree, rather than a balancing remainder. A
  fund files no 10-Q and a foreign issuer an annual 20-F; both are stated
  absences.
- **The Flow section's segment column is drawn only when the filing's segments
  sum to revenue.** Segments are read from the filing's XBRL instance and drawn
  when they come within half a percent of revenue. A filer whose segments
  include intersegment sales (DIS, UNH, CAT, KO) overshoots, and gets no column
  and a sentence saying why, rather than an "Other" nobody filed. Products are
  nested in a segment only where the filing nests them. A filer whose segments
  are regions (AAPL) is drawn by product instead, with the regions' operating
  income still in the callout. Single-segment filers (NFLX) and filers that
  file none (V) start at revenue. Banks are drawn without the column. An
  instance over 20 MB is not read, and the panel says that too.
- **The reaction windows are aligned to the company's usual reporting slot.**
  Whether a print landed before the open or after the close decides which
  session the reaction starts on, and no free upstream publishes that for a
  *past* report — the calendar answers `time-not-supplied` for every date gone
  by. So the windows use the slot the company's next scheduled report carries.
  It is the one inference in `domain/earnings.ts`, it moves a window by one
  session and never invents a number, and the panel's caption says so.
- **There is no market-implied rate path.** It is the number a reader opens a
  Fed panel for — "72% priced for a cut" — and it comes from fed funds futures,
  which no free keyless source publishes. A figure derived from the Treasury
  curve would look exactly like the real thing and be invented, so the panel
  states the gap instead and draws the Committee's own median path beside the
  curve the market actually trades.
- **The projections are medians, not the dot plot.** The published plot is
  nineteen participants' dots and the spread between them is most of what it is
  read for; the feed carries the middle value alone. So it is drawn as a path
  and called a median path.
- **The release calendar covers about six weeks, the meeting schedule covers two
  years.** Nasdaq answers for roughly three sessions back and a fortnight
  forward — this window is a request budget, one upstream read per day — while
  the Board publishes its calendar years ahead. So a meeting past the feed's
  horizon has a date and no figures, and the row draws a dash rather than
  hiding.
- **The Board says when the Fed meets; the release feed says what it decided.**
  Nasdaq's feed carries its own `Fed Interest Rate Decision` row, and the
  schedule is still never built from it — it reads the Board's page for dates
  and the feed for numbers. The feed seemed to disagree (September 2026's
  decision under the 17th against the Board's 15th–16th) because `date=D`
  answers for the day before D on a fixed UTC−5 clock; `sources/nasdaq.ts`
  corrects both at the read, so every release is on its own New York day.
- **The insider counters and the insider rows do not reconcile.** They are two
  different upstream tables: Nasdaq reports eleven open-market buys in three
  months for NVDA, and none appears in fifty rows of the transaction table. Both
  are shown as they came and the footnote says they are separate reads, because
  quietly adjusting one to agree with the other would invent a number.
- **A 13F register is filed per institution, not per quarter.** NVDA's largest
  holder reports to December while the rest of the top ten report to June, so a
  single "change" column would compare two different quarters. The filing date
  travels with the row and the ones that are behind are marked.
- **Search matches headline titles, not body text.** The design specifies
  "headline substring or tag prefix", so that is what `domain/search.ts` does.
- **Drawing tools are presentational.** The design specifies the row and marks the
  first icon active, but no behaviour.
- **Accounts need a Google Cloud project, or they live in memory.** With
  `IDENTITY_PLATFORM_API_KEY` and `GOOGLE_CLOUD_PROJECT` set, sign-up and
  sign-in go to Identity Platform and the watchlist to Firestore. Without them
  the app still runs and accounts are held in memory — it says so on the console
  and refuses to start that way under `NODE_ENV=production`. See
  [CLAUDE.md](CLAUDE.md#accounts).
- **There is no Google or SSO sign-in.** Both would need a registered client
  with a third party, which is the one thing this repository has never required
  of anyone running it. They were first drawn disabled with a label saying so;
  the owner had the buttons removed in October 2026, because a control that
  does nothing is a lie on the screen whose whole job is to be believed.
- **Meridian Plus is built, and off until the Stripe keys are set.** Two
  tiers, Free and Plus (owner, 4–8 December 2026, reversing the one-tier
  decision of October 2026): the Earnings tab, the Ownership tab, Macro,
  Congress, Notes and ten watchlists are Plus, and each is locked whole: a
  reader without Plus sees the lock card and nothing of the feature (owner, 10
  December 2026, replacing the free slices of 4 December) — only, under the
  card, a product screenshot of fictional example data (`static/plus/`,
  `npm run plus:shots`; owner, 10–11 December 2026). The option
  chain, the screener's columns, extended-hours prices, chatter history and
  Signal Read, whole, are free to everyone. Production runs with
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and the two prices unset, a state in
  which nothing is gated. See [CLAUDE.md](CLAUDE.md#billing-meridian-plus) and
  `design/plus.md`.
- **There is still no brokerage connection**, which is the half of the account
  screen's disclosure that stays true.
- **The chart is a line, not candles.** One line of closes with a crosshair and,
  on the daily ranges, the evidence three checks read: the 20-day and 200-day
  means, the earnings prints, the last price on the axis (#205). No candles,
  volume, zoom or other indicators, each of which would have meant a
  third-party library and a credit on the page.
- **`5D` intraday history is collected, not fetched, and starts empty.** No
  free source answers intraday prices for a past session, so a scheduled run
  stores each session's fifteen-minute closes as it closes
  (`deploy/collect-intraday.sh`) for the index funds, the S&P 500 and names
  readers opened recently. Until five sessions are stored for a name — a fresh
  deployment, a name nobody opened, a session whose read failed — and always
  without a database, `5D` is five daily closes, with a note on the chart
  saying which. A session the run missed is never backfilled.
- **TradingView attribution is missing in widget mode.** With
  `PUBLIC_TRADINGVIEW_CHART=on`, their embed terms ask for a
  `tradingview-widget-copyright` block and this implementation drops it.

## Design

`design/README.md` holds the design **intent** — the rules a new screen inherits,
the brand, the type pairing, the motion and state stances. It is deliberately
short: it carries only what cannot be derived from something else.

The **current look** is generated, not documented:

```bash
npm run design:snapshot -- --bundle    # drives the real app → design/current/ (gitignored)
```

That folder is captures of every view, a resolved token dump, and a `BUNDLE.md`
carrying all of it as one attachable brief — it is what to hand a design tool.
The full procedure is under "Catching a design session up" in
`design/README.md`. It replaced a committed set of prototype screenshots that
had drifted far enough to be actively misleading — a hand-maintained picture of a
running product always loses to the product.

`src/styles/tokens.css` is the source of truth for every colour, type step,
radius and duration.
