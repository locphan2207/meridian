# The option chain from Nasdaq

Status: **approved** by the owner on 26 November 2026 ("Approve"), all eight
decisions as recommended. No product code yet.
Measured 25 November 2026, 22:15–22:40 UTC (after the close), from a cloud
container, with the headers `http.ts` already sends to `api.nasdaq.com`.
About seventy requests, each paced at least a second apart. Every claim about
the endpoint below is one of those answers; the requests are in the appendix,
and the answers worth keeping are fixtures under
`src/lib/domain/fixtures/nasdaq/`.

## Why

Cboe moved its delayed-quotes feed behind a `307` to `cdn-api.cboe.com`, and
Cloudflare there answers "Sorry, you have been blocked" to every non-browser
client. `/api/chain/AAPL` answers `502 cboe/options 403: CDN block page
(Cloudflare, you have been blocked, …)`. Both Cboe reads are dead: the chain and
`iv30`. Since #303 the Option Chain tab hides when the chain read fails, so it is
gone for every name. As a side effect, every company record comes back
`partial: ['chain']` and is rebuilt every few minutes instead of hourly
(`domain/partialBackoff.ts` exists because of this).

The owner chose (25 November 2026) to move the chain to Nasdaq's option chain.
Getting past Cloudflare is not an option, now or later.

## Decisions for the owner

1. **One read per name, the whole chain.** `fromdate=all&limit=10000`, held five
   minutes, serves every expiry of the tab *and* the company record's
   positioning. Recommended.
2. **The expected move goes, because it is `S × IV × √T`.** Replace it with the
   **at-the-money straddle**, the sum of the call's and put's bid/ask mids at the
   strike nearest spot, stated as a price ("Straddle $18.00 · 5.1% of spot")
   with the strike column's bracket at spot ± straddle. It is arithmetic on two
   published quotes, with no model behind it. Recommended. The alternative is
   to drop the tile and the bracket.
3. **Add Last and Change to the grid.** Nasdaq carries both, and the greeks'
   room is free. Desk: Last, Change, Bid, Ask, Volume, OI each side. Phone
   views: Quotes (Bid, Ask), Last (Last, Change), Volume and OI. Recommended.
4. **Implied volatility leaves the product.** No keyless source publishes it
   honestly (section 4). Nothing computes it from Nasdaq's prices, and
   Nasdaq's greeks endpoint is not read. Recommended.
5. **Signal Read stays at eleven checks.** The options-positioning check's
   verdict is the put/call ratio on open interest, which Nasdaq answers. It
   loses only its "· IV 42% vs realised" note. The denominator does not
   change. Recommended.
6. **The Signals tab's "Implied vol · 30d" tile is removed**, leaving Put / call
   OI and Short interest. Recommended. The alternatives are put/call on
   volume, which is already on the wire but blank on days with no volume, or
   realised vol, which is real but not positioning.
7. **The screener's IV rank column is removed**, and so are its filter and its
   sort. A URL that still names `ivr` becomes a 404, as any unknown column is.
   Recommended.
8. **Cboe is deleted entirely**: the source, its answer classifier, its fixture
   and every mention. The Cloudflare branch of `refusal.ts` stays, because any
   host can answer that page. Recommended over keeping a dormant path that can
   only ever fail.

## 1. The Nasdaq read

### The request

```
GET https://api.nasdaq.com/api/quote/{SYM}/option-chain?assetclass={class}&fromdate=all&limit=10000
```

`{class}` is `stocks` or `etf`, from the existing `nasdaq.assetClass()`, which
probes `/info` and caches the answer for a day. SPY asked as `stocks` answers
`1001 Symbol not exists.`. Leaving out `assetclass` answers
`1007 Bad or No parameterassetclass`. Index options (`SPX`, `assetclass=index`)
answer 1001, and the chain route's symbol pattern never allows an index anyway.

What the parameters actually do, as measured:

| Parameter | Measured | Use |
| --- | --- | --- |
| none | Only the **nearest month's** expiries (AAPL: Nov 25, 27, 30; 177 rows). Every strike. | No |
| `fromdate=all` | Every expiry (AAPL 25, 1,799 rows; SPY 32, 6,302 rows). | **Yes** |
| `fromdate=D&todate=D` | One expiry (AAPL Dec 18: 113 rows). A date with no expiry: 0 rows. | No, see below |
| `fromdate=D` alone | The same as `fromdate=D&todate=D`. | No |
| `todate` alone | `1014 Month should be greater than or equal to current month`. | No |
| `fromdate=today&todate=+4y` | The same 1,799 rows as `all`. | Fallback |
| `money=at` / `in` | Honoured with a date: 25 strikes near the money, or ITM only. Ignored without one. | No |
| `limit=N` | Honoured (`limit=10` → 10 rows, `totalRecord` 113). | `10000` |
| `callput`, `type`, `excode` | `callput=put` and `type=stad` changed nothing. `excode` defaults to Composite. | No |
| a malformed date | `1011 Bad or No parameter`. | — |

The expiry dropdown in `filterlist.fromdate` lists **months**
(`2026-12-02|2026-12-31`), not expiries. The expiries come from the rows.

**Why one whole read.** The company record's positioning is the put/call ratio
over *every* expiry, so it needs the whole chain anyway. Once that read is in the
cache, switching expiries in the tab costs nothing. Per-expiry reads would be
smaller (47 KB for AAPL's Dec 18) but would add a request for each chip a reader
clicks, on top of the whole read positioning needs. Cboe's read was also a whole
chain (~1.6 MB, 3,600 contracts for AAPL). Nasdaq's 1,799 strike rows are the
same ~3,600 contracts.

**Size and time.**

| Name | Rows | Expiries | Decoded | On the wire (gzip) | Time |
| --- | --- | --- | --- | --- | --- |
| AAPL | 1,799 | 25 | 714 KB | 71 KB | 1.7–3.9 s |
| SPY (`etf`) | 6,302 | 32 | 2.48 MB | 253 KB | 2.7–4.8 s |
| MSFT | 2,292 | 27 | — | 92 KB | 3.7 s |
| NVDA | 2,598 | 26 | — | 108 KB | 1.7 s |
| F | 383 | 15 | 150 KB | 14 KB | 1.6 s |
| BF.B | 63 | 5 | 26 KB | 3 KB | 2.4–3.4 s |

So the read takes `maxBytes: 8 MB` and a 20 s timeout, not the default 12 s.
Cboe's read had 25 s.

### The response

```json
{ "data": {
    "totalRecord": 1799,
    "lastTrade": "LAST TRADE: $355.58 (AS OF NOV 25, 2026)",
    "table": { "asOf": null, "headers": {…}, "rows": [
      { "expirygroup": "November 25, 2026", "strike": null, … },
      { "expirygroup": "", "expiryDate": "Nov 25", "strike": "270.00",
        "c_Last": "85.35", "c_Change": "3.09", "c_Bid": "84.75", "c_Ask": "87.15",
        "c_Volume": "15", "c_Openinterest": "18", "c_colour": true,
        "p_Last": "0.01", "p_Change": "--", "p_Bid": "--", "p_Ask": "0.01",
        "p_Volume": "5", "p_Openinterest": "799", "p_colour": false,
        "drillDownURL": "/market-activity/stocks/aapl/option-chain/call-put-options/aapl--261125c00270000" },
      … ] },
    "filterlist": { "fromdate": {…}, "money": {…}, … } },
  "message": null,
  "status": { "rCode": 200, "bCodeMessage": null } }
```

How it maps:

- **Expiry.** Each expiry opens with a header row whose `expirygroup` holds
  the full date ("November 25, 2026") and whose `strike` is `null`. The rows
  that follow belong to it until the next header. `expiryDate` ("Nov 25") has
  no year and is not read. The OCC symbol at the end of `drillDownURL`
  (`aapl--261125c00270000`) carries the same date. Across 1,774 AAPL rows it
  agreed with the header every time, so the parser checks one against the
  other and rejects a row where they differ.
- **Strike.** `strike`, a decimal string. One row is one strike, with the
  call (`c_`) and the put (`p_`) side by side, which is already the grid's
  shape. Rows come in ascending strike order within each expiry.
- **Figures.** Plain decimals with no commas, even for open interest over
  1,000. Checked over every cell of AAPL's 1,799 rows and SPY's 6,302. `--`
  means no figure: 975 of AAPL's call changes, 936 call volumes and 267 call
  open interests are `--`, and a literal `0` never appears. So `--` is
  **absent**, never zero, including for volume and open interest (see
  section 2).
- **`c_colour` / `p_colour`** is Nasdaq's in-the-money flag, against its own
  last trade. It disagreed with strike-versus-`lastTrade` on 1 of 1,774 rows,
  and it is not read. In-the-money is computed from our spot, as today.
- **`lastTrade`** is not read for a price. It is a display string and once
  answered `(AS OF DEC 31, 1969 19:00)`, the zero epoch. See the spot rule in
  section 2.
- **`asOf`** is `null`. Nothing in the answer says when the quotes are from,
  so the tab says when we read them (section 2).

### The four kinds of answer

| Answer | Example (fixture) | Meaning | Our answer |
| --- | --- | --- | --- |
| `data` with rows | `option-chain-F-all-2026-11-25.json` | A chain | 200 |
| `data` with `totalRecord: 0`, `rows: null`, `message: "Options are not available for this symbol"` | SEB, WTM (`…-SEB-no-options.json`) | No listed options | `null` → 404, the tab hides |
| `data: null`, `1001 Symbol not exists.` | ZZZZQ; SPY as `stocks` (`…-ZZZZQ-unknown.json`) | No such listing under this class | `null` → 404 |
| `data: null`, `rCode: 200`, `1000 Something went wrong.Please try again later.` | BRK.B 5 of 5 reads; BF.B 2 of 4 `all` reads, then fine (`…-BRKB-vendor-fault.json`) | The vendor failed | **thrown → 502** |
| `data: null`, `rCode: 400`, `1011`/`1014` | a malformed date (`…-AAPL-bad-param.json`) | Our bug | thrown → 502 |

**One fix rides along.** `domain/nasdaqEnvelope.ts` reads code `1000` as
*absent* today, because it knows only 3004 as a fault. Read that way, BRK.B
and a flaky BF.B would be cached as "no listed options". The envelope learns
`1000` as a fault. That also helps every other Nasdaq read that ever answers
it. The chain read then treats anything that is neither data nor 1001 as a
failure.

### Requests, TTL and the gate

- **Key and hold.** `nasdaq:chain:{SYM}`, held 5 minutes with 10 minutes of
  stale-while-revalidate, the same as Cboe's chain was. The tab's route keeps
  `max-age=120, swr=600`, shorter than the server's hold as `respond.ts`
  requires. Open interest moves once a day and delayed quotes move slowly, so
  a read every five minutes is plenty.
- **A tab open.** One chain read, plus the asset-class probe, which is already
  cached for a day by every other read of the name. Changing expiry reads
  nothing.
- **The company record.** `buildCompany` reads the same cache key for
  positioning. The record is held an hour, so a name on the watchlist rail
  costs one chain read an hour through `/api/read`, and none when its tab
  has just read it.
- **Load.** Even 50 different names an hour, each with its tab open the whole
  hour, is 600 reads an hour, about 0.17 a second. The gate admits ten a
  second, the price store takes up to half of that (~3.3 a second in the
  session), and the screener warmer takes 1–4 a second. The chain sits well
  inside the remainder. A read holds one of the gate's eight slots for 2–5 s,
  so the slot time is the real cost. Bursts are bounded because `cache.ts`
  single-flights each key.
- **The warmer gets cheaper.** It stops reading Cboe's `iv30` (~0.5 a second,
  ~10,000 a day) and adds nothing on Nasdaq.

## 2. The tab, rebuilt

### Columns

| Column | Today | After | Why |
| --- | --- | --- | --- |
| Bid, Ask | Cboe | **Nasdaq** `c_Bid`/`c_Ask` | Published |
| Volume, OI | Cboe | **Nasdaq** `c_Volume`/`c_Openinterest` | Published |
| Last, Change | — | **New**, Nasdaq `c_Last`/`c_Change` (decision 3) | Published, and the greeks' room is free |
| IV | Cboe | **Removed** | No source |
| Delta, Gamma, Theta, Vega | Cboe | **Removed** | No source; the Greeks view goes too |

The **Greeks** view and the `showGreeks` preference go with the columns: from
`terminal.svelte.ts`, `session.svelte.ts`, `ApiPrefs` and `domain/account.ts`.
`prefsFromStore` already ignores a stored field it does not read, so stored
accounts need no migration. A `PATCH` naming `showGreeks` becomes a 400, as
any unknown field is.

### The context strip

| Tile | After | Why |
| --- | --- | --- |
| Expected move | **Replaced by the ATM straddle** (decision 2), or removed | `S × IV × √T` has no IV. A straddle is two published mids added |
| IV · at the money | **Removed** | No source |
| Put / call OI · this expiry | **Stays** | Open interest is published |
| Max pain | **Stays** | `maxPainOf` reads only strikes and open interest (`server/chain.ts`). AAPL Dec 18 from Nasdaq: 320 |

The straddle, measured: on AAPL's Dec 18 expiry at the 355 strike (spot
355.58), the call is 9.40/10.00 and the put is 7.95/8.65. The mids add to
**$18.00, 5.1% of spot**. With no two-sided market on either leg there is no
straddle, and it is never filled from `Last`. The footnote describes the
bracket as "spot ± the at-the-money straddle". `chainFootnote` already names
only the marks it draws.

### Spot, the window and in-the-money

- **Spot is the price store's**: the same composition the terminal header
  reads (`server/market.ts` `snapshot`), so the chain's spot rule and the
  header cannot disagree. That follows CLAUDE.md's "one price source".
  `lastTrade` is never parsed. If no snapshot answers, `spot` is absent: the
  grid draws no spot rule, no shading and no straddle, and windows on the
  middle strikes. `ApiChain.spot` becomes optional.
- **The window** stays `STRIKE_WINDOW = 8`: the 17 strikes nearest spot, in
  ascending order. **The at-the-money strike** is the listed strike nearest
  spot, as now.
- **In-the-money** shading stays computed from spot, and Nasdaq's colour flags
  are not read.
- **Expiries** are every group in the answer on or after New York's today
  (`marketToday`), as now. A same-day expiry is still listed that evening.

**Reject, don't default.** Today an `?expiry=` that is well-formed but not
listed silently falls back to the nearest expiry (`usable.find(…) ??
usable[0]`). That breaks the rule CLAUDE.md states. It becomes a 404.

### Provenance

The answer carries no time. `at` stays our read time, and the strip says so:
"Nasdaq · read 5:23 PM PST", on the reader's clock. Nasdaq's options delay is
**not measured** yet, because the market was closed. PR A measures it once in
the session against the price store before any "delayed" wording ships. A
weekend answer is also unmeasured.

### The wire: `ApiChain` and `ApiChainRow` (`lib/data/api.ts`)

```ts
export interface ApiChainRow {
  strike: number;
  callLast?: number;  callChange?: number;  callBid?: number;  callAsk?: number;
  putLast?: number;   putChange?: number;   putBid?: number;   putAsk?: number;
  callVolume?: number; putVolume?: number;   // were required; `--` is absent
  callOI?: number;     putOI?: number;
  // removed: callIv putIv callDelta putDelta callGamma putGamma callVega putVega callTheta putTheta
}

export interface ApiChain {
  symbol: string;
  spot?: number;                 // was required; the store's price
  expiries: ApiExpiry[];
  expiry: string;
  dte: number;
  rows: ApiChainRow[];
  straddle?: number;             // decision 2; replaces expectedMove
  maxPain?: number;
  putCallOI?: number;
  putCallVolume?: number;
  totalCallOI: number;           // sums of the figures given; a `--` adds nothing
  totalPutOI: number;
  at: number;                    // our read time
  // removed: atmIv, iv30, expectedMove
}
```

`domain/options.ts` `chainView` follows: `toRow` loses the greeks; `maxOI` and
`maxVol` skip absent cells; `iv`, `em`, `emPct`, `emLo` and `emHi` become the
straddle's fields. `barShare` already draws no bar for a missing value, and a
missing cell prints a dash. `ChainGrid.svelte` drops the IV and greek columns,
`HEAD`, `SHORT` and the `second` class, and adds `last` and `chg`.
`ContextStrip.svelte` goes from four tiles to three. `ExpiryRow.svelte` is
unchanged.

## 3. Everything else that read Cboe

Found with `git grep -n "iv30\|ivRank\|cboe" -- src` at `277c1ec`.

| Where | Reads | Recommendation |
| --- | --- | --- |
| `server/chain.ts` | `cboe.chain` | **Replace**: `nasdaq.optionChain`. `positioningOf` and `maxPainOf` stay, typed on Nasdaq's shape |
| `server/market.ts` `buildCompany` | `cboe.chain` → positioning, and `iv30` → `volatility` | **Replace** the chain with Nasdaq's (`SOURCE_NAMES` keeps `'chain'`). **Remove** `iv30` and `rankVsRealised` |
| `server/market.ts` `snapshot` | `cboe.iv30` on every snapshot, every 20 s per open name | **Remove**. `ApiSnapshot.iv30` and `SymbolView.iv30` (`data/view.ts`) are read by nothing |
| `ApiVolatility` (`data/api.ts`, `market.ts` `Volatility`) | `iv30`, `rankVsRealised`, realised fields | **Remove the type and `ApiCompany.volatility`**. Once IV is gone nothing draws the realised fields (decision 6) |
| `domain/checks.ts` `positioningCheck` | put/call OI for the verdict, `rankVsRealised` for a note | **Keep the check**. Drop the `volatility` parameter and the note. Still eleven checks (decision 5) |
| `domain/signalRead.ts` | passes `company.volatility` | **Remove** the field from `CheckInput` |
| `domain/sentiment.ts` | `iv30`, `ivRank`; `sentimentRows`'s "Implied vol" row | **Remove** both fields. `sentimentRows` has no caller outside its tests and is deleted |
| `terminal/drawer/signals/Positioning.svelte` | "Implied vol · 30d" tile | **Remove** the tile (decision 6) |
| `server/screen.ts` | `cboe.iv30` → `ivRank` | **Remove** the read and the column. Fundamentals and bars are unchanged |
| `server/screener.ts`, `routes/api/screen` `WARMED_FIELDS` | `ivRank` | **Remove** |
| `domain/screenColumns.ts` | the backup's row, 11 positional fields | **Ten fields**: `ivRank` goes. `unpackRow` also accepts an 11-field row and drops its eighth field, so the first load after the release is warm. The legacy branch is deleted in PR C, because every row is rewritten within seven days (`MAX_AGE_MS`) |
| `domain/marketScreen.ts`, `domain/screenerQuery.ts`, `ScreenColumn` in `api.ts` | the `ivr` column | **Remove** (decision 7) |
| `screener/ScreenerTable.svelte`, `ScreenerRow.svelte`, `routes/(app)/screener/+page.svelte` | the column and the caption "P/E, yield, RSI, IV rank and consensus" | **Remove**; the caption loses "IV rank" |
| `domain/stats.ts` `rollingVol`, `percentileRank` | only the two IV ranks | **Delete** if nothing else imports them after PR B (checked then) |
| `domain/cboeAnswer.ts` (+ test), `fixtures/cboe/` | Cboe's answers | **Delete** (decision 8) |
| `server/refusal.ts` | Cloudflare's block page | **Keep**; reword the comment so it no longer cites Cboe |
| `server/http.ts`, `prices.ts`, `dayMove.ts`, `nasdaq.ts:1702`, `data/meridian.ts`, `data/provider.ts`, `failure.ts`, `partialBackoff.ts`, `state/chain.svelte.ts`, `OptionChainTab.svelte`, `auth/AuthForm.svelte` | comments and copy naming Cboe | **Reword**, with no code change |
| tests: `chain`, `company`, `extended`, `snapshot`, `screen`, `http`, `respond`, `nasdaq`, `dayMove`, `failure`, `sentiment`, `signalRead`, `screenColumns` | Cboe fakes and `iv30` | Follow their modules |

## 4. Implied volatility

**No keyless source publishes it honestly.**

- **Nasdaq's chain** carries none.
- **Nasdaq's greeks endpoint**
  (`/api/quote/AAPL/option-chain/greeks?assetclass=stocks&date=2026-12-18`)
  answers `IV 0.00000` on all 48 rows, and on all 54 for the default expiry.
  It also lists every strike twice, and puts the put's delta under the call's
  heading on each row whose link is the put. Its delta, gamma and vega come
  from a model whose own IV column reads zero. A figure we cannot account for
  is not one we can state. The design doc of 5 November
  (`design/screener-whole-market.md`) found the same zeros in and out of the
  session. Not read. (`option-chain-greeks-AAPL-2026-12-18.json`.)
- **Cboe** is behind Cloudflare. Getting past it is off the table.

**Computing it from Nasdaq's mids is not recommended.** Black–Scholes inverted
on a mid needs a risk-free rate, a dividend forecast and an exercise model
(US equity options are American, so early exercise matters for puts and
dividend payers). It also needs quotes that are simultaneous, while ours
carry no time and are delayed by an amount nobody has measured. After hours
the spreads are wide, so the mid itself is a guess. Every one of those inputs
moves the answer, and the result would look exactly like the published
figure it imitates. That is what rule 2 of `design/README.md` forbids, and
it is the "caricature of Black–Scholes" `domain/options.ts` was written to
remove. A 30-day IV like `iv30` is further still: an interpolation across
expiries by a methodology of our choosing. If a source ever publishes IV, it
comes back as that source's figure.

## 5. Removing Cboe

Delete it: `sources/cboe.ts`, `domain/cboeAnswer.ts` and its test,
`fixtures/cboe/`, and `cboeSymbol`. Cboe has no gate of its own in `http.ts`;
its reads used the default cap, so the gate table does not change. A dormant
path could only ever answer a Cloudflare page, and the rule is that every
line of code stays honest about what it does.

Sentences that change, with line numbers at `277c1ec`:

| File | Line | Change |
| --- | --- | --- |
| `CLAUDE.md` | 21 | "Cboe, Nasdaq, CNN and Stocktwits all answer without a key" → drop Cboe |
| `CLAUDE.md` | 62 | `sources/{cboe,…}` → drop `cboe` |
| `CLAUDE.md` | 425 | "Cboe stays for the option chain and implied vol only." → "The option chain is Nasdaq's too; nothing on screen is implied volatility." |
| `CLAUDE.md` | 810, 843 | the column list loses "IV rank"; "and Cboe's `iv30`" is deleted |
| `CLAUDE.md` | 1161–1165 | "Cboe is not a price source … read for the option chain and `iv30` alone" → a short dated note: Cboe went behind Cloudflare (25 November 2026), the chain moved to Nasdaq, and IV left the product |
| `CLAUDE.md` | 1177–1180 | the screener bullet loses "IV rank" and "IV stays Cboe's `iv30`, no Cboe price" |
| `CLAUDE.md` | 1189 | "Cboe down, a refusal" → "Nasdaq failing, a refusal" |
| `CLAUDE.md` | 1283 | the bullet "IV rank is ranked against realised vol" is deleted |
| `CLAUDE.md` | new bullet | "The chain has no implied vol and no greeks", with the reason from section 4 |
| `README.md` | 13 | the Cboe row → Nasdaq's option chain |
| `README.md` | 101, 134, 167, 229–230 | implied vol and the IV rank gap are restated or deleted |
| `SETUP.md` | 9, 40, 167, 186 | the Cboe row, its delay note, "~1.6 MB from Cboe", "Cboe serves chains per options root" |
| `deploy/README.md` | 32 | "Nasdaq and Cboe" → Nasdaq |
| `design/README.md` | 176, 548, 902, 1552, 1899, 2732, 2823 | IV, greeks and the IV rank column in the responsive notes |
| `design/screener-whole-market.md` | 29–30, 96–113 | historical: a dated note saying it is superseded by this doc, with no rewrite |
| `scripts/README.md`, `check:api` | — | its Cboe checks become Nasdaq chain checks (PR A) |

## 6. Phasing

| PR | What | Owns | After |
| --- | --- | --- | --- |
| **A — chain read and tab** | `nasdaq.optionChain` plus fixtures tests; envelope learns `1000`; `server/chain.ts` on Nasdaq; `buildCompany`'s chain line; the route (unknown expiry → 404); `ApiChain`/`ApiChainRow`; `options.ts`; `ChainGrid`, `ContextStrip`, `OptionChainTab`; `showGreeks` out of prefs; the straddle; `check:api`'s chain check; measure the delay | `sources/nasdaq.ts`, `domain/nasdaqEnvelope.ts`, `server/chain.ts`, `routes/api/chain`, `domain/options.ts`, `terminal/drawer/chain/*`, `state/terminal`, `state/session`, `domain/account.ts`, the chain block of `api.ts`, `ApiPrefs` | — |
| **B — implied vol out** | snapshot and company `iv30`; `ApiVolatility`; the check's note; sentiment; the Positioning tile; screener column, query, backup row (10 fields, 11 read) | `server/market.ts` (snapshot and the volatility block), `domain/{checks,signalRead,sentiment,screenColumns,marketScreen,screenerQuery,stats}.ts`, `server/{screen,screener}.ts`, `routes/api/screen`, `screener/*`, `signals/Positioning.svelte`, `data/view.ts`, the volatility, snapshot and screen blocks of `api.ts` | runs **in parallel** with A |
| **C — Cboe deleted, docs** | delete the source, classifier, fixture and legacy row branch; reword comments; every sentence in section 5 | `sources/cboe.ts`, `domain/cboeAnswer*`, `fixtures/cboe`, comments, `*.md` | A and B merged |

A and B both touch `server/market.ts` and `api.ts`, in different blocks: A owns
`buildCompany`'s chain read, B owns the snapshot, the volatility block and
`iv30`. Whichever merges second takes a merge commit. A ships the user-visible
fix, so it goes first if they collide.

## Appendix: requests and answers

All requests used `User-Agent` Chrome 156 (macOS), `Accept: application/json,
text/plain, */*`, `Origin: https://www.nasdaq.com`, `Referer:
https://www.nasdaq.com/`, as `http.ts` sends. Times are the whole request.
`B = https://api.nasdaq.com/api/quote`.

| Request | HTTP | Gzip | Result |
| --- | --- | --- | --- |
| `B/AAPL/option-chain?assetclass=stocks` | 200 | 8 KB | 177 rows, Nov 25/27/30, strikes 110–435 |
| `…&limit=1000`, `…&money=all`, `…&type=stad`, `…&callput=call` | 200 | 8 KB | identical: 177 rows |
| `…&fromdate=2026-12-18&todate=2026-12-18` | 200 | 5.6 KB | 113 rows, strikes 5–600 |
| `…&fromdate=2026-12-18&todate=2026-12-18&money=at` | 200 | 2.3 KB | 25 rows, 322.5–390 |
| `…&fromdate=2026-12-18&todate=2026-12-18&money=in` | 200 | 3.2 KB | 76 rows, 5–355 |
| `…&fromdate=2026-12-18&todate=2026-12-18&limit=10` | 200 | 1.3 KB | 10 rows of `totalRecord` 113 |
| `…&fromdate=2026-12-02&todate=2026-12-31` | 200 | 21 KB | 516 rows, 8 expiries |
| `…&fromdate=all` (`&limit=5000`, `&limit=10000`) | 200 | 71 KB | 1,799 rows, 25 expiries to Jan 19 2029 |
| `…&fromdate=2026-11-25&todate=2029-12-31` | 200 | 71 KB | the same 1,799 rows |
| `…&fromdate=2026-12-19&todate=2026-12-19` | 200 | 0.7 KB | `totalRecord` 0 |
| `…&todate=2026-12-18` | 200 | — | `rCode 400, 1014 Month should be greater than or equal to current month` |
| `…&fromdate=2026-13-45&todate=x` | 200 | — | `rCode 400, 1011 Bad or No parameter` |
| `B/AAPL/option-chain` | 200 | — | `1007 Bad or No parameterassetclass` |
| `B/SPY/option-chain?assetclass=etf` / `&fromdate=all&limit=10000` | 200 | 28 / 253 KB | 711 / 6,302 rows, 32 expiries |
| `B/SPY/option-chain?assetclass=stocks`, `B/AAPL/…?assetclass=etf` | 200 | — | `1001 Symbol not exists.` |
| `B/QQQ/option-chain?assetclass=etf` | 200 | 29 KB | 738 rows |
| `B/{MSFT,NVDA,TSLA,F,JPM,KO}/…stocks&fromdate=all`, `B/IWM/…etf&fromdate=all` | 200 | 14–108 KB | 383–2,598 rows each |
| `B/ZZZZQ/option-chain?assetclass=stocks`, `B/BRK-B/…`, `B/SPX/…?assetclass=index` | 200 | — | `1001 Symbol not exists.` |
| `B/SEB/option-chain?assetclass=stocks`, `B/WTM/…` | 200 | — | `totalRecord 0`, "Options are not available for this symbol" |
| `B/BRK.B/option-chain?assetclass=stocks` (default, `fromdate=all`, `&limit=10000`, Dec 18, `%25sl%25`), `B/BRK.A/…` | 200 | — | `rCode 200, 1000 Something went wrong.Please try again later.` every time |
| `B/BRK%2FB/option-chain?…` | 404 | 0 | empty body |
| `B/BRK.B/info?assetclass=stocks` | 200 | — | `symbol: "BRK.B"`, so the listing exists |
| `B/BF.B/option-chain?assetclass=stocks` | 200 | 1.4 KB | 13 rows, Dec 18 |
| `B/BF.B/…&fromdate=all` | 200 | — | `1000` twice, then 63 rows on a third read |
| `B/BF.B/…&fromdate=all&limit=10000` | 200 | 3 KB | 63 rows; `lastTrade` "(AS OF DEC 31, 1969 19:00)" |
| `B/AAPL/option-chain/greeks?assetclass=stocks` / `&date=2026-12-18` | 200 | 1.2 / 2.3 KB | 54 / 48 rows, every IV `0.00000`, strikes doubled |

Trimmed sample, AAPL Dec 18, at the money (`option-chain-AAPL-2026-12-18.json`):

```json
{ "expirygroup": "", "expiryDate": "Dec 18", "strike": "355.00",
  "c_Last": "9.70", "c_Bid": "9.40", "c_Ask": "10.00", "c_Openinterest": "8100",
  "p_Last": "8.12", "p_Bid": "7.95", "p_Ask": "8.65", "p_Openinterest": "4064" }
```

Whole chain, AAPL, from `fromdate=all`: call OI 2,800,185, put OI 2,616,620,
put/call on open interest **0.93**, on volume 1.46. That is the figure the
positioning check would read.

Fixtures saved (`src/lib/domain/fixtures/nasdaq/`):
`option-chain-F-all-2026-11-25.json`, `option-chain-BFB-all-2026-11-25.json`,
`option-chain-BFB-all-epoch-stamp-2026-11-25.json`,
`option-chain-AAPL-2026-12-18.json`, `option-chain-SEB-no-options.json`,
`option-chain-ZZZZQ-unknown.json`, `option-chain-SPY-wrong-class.json`,
`option-chain-BRKB-vendor-fault.json`, `option-chain-AAPL-bad-param.json`,
`option-chain-greeks-AAPL-2026-12-18.json`.
