# Screener: the whole market, and one price store

Status: **approved for implementation** (owner, 5 November 2026), for issue
#125. Phase 1, the store, is being built. Figures marked **measured** were
taken on 5 November 2026 from the dev session's address, not production's,
through the app's own Nasdaq gate: before the pre-market (08:35–09:25 UTC)
and in the regular session (14:36–15:43 UTC, 09:36–10:43 ET). **Estimates**
say how they were reached. An earlier proposal for sentence search was not
pursued; this is the screener on its own.

> **Superseded in part, 26 November 2026 — see `design/chain-from-nasdaq.md`.**
> Cboe went behind Cloudflare on 25 November: the option chain moved to
> Nasdaq, implied volatility (and the screener's IV rank column) left the
> product, and `sources/cboe.ts` is deleted. Wherever this document says Cboe
> is kept for the chain, for implied vol or for IV rank, read it as history.
> It is not rewritten.

## In plain language

Today the Screener shows the 250 largest listings, which start at about $70B,
so "over $20B" matches every row and a mid-cap can never be found. Its
filters are four fixed chip groups run in the browser, and P/E, yield, RSI
and the other per-company columns load for the top 40 rows. Every other
feature prices names its own way, from Cboe or Nasdaq, one read at a time.

After this change:

- **Every US common-stock listing** (5,318 in session) is held in the
  server's memory with a current price, and **every feature reads its price
  from there**: the terminal headline, the watchlist rail, the map, the
  movers and the screener.
- **The Screener searches all of them**, with filters on any column as
  editable pills ("Mkt cap > $20B", "Chg % ≤ −3%", "Exchange is NYSE"), a
  count, pages of fifty, sorting across the whole result, and the filters in
  the URL so a link reruns the search at the current price.
- **Nasdaq is the one price source.** Cboe stays only for the option chain
  and implied volatility, which nothing else publishes.
- **No price is stored in a database.** The store is a few MB of memory,
  rebuilt from Nasdaq after a restart.

## The design: two tiers

```mermaid
flowchart LR
  subgraph Readers
    Term[Terminal headline and live chart]
    Rail[Watchlist rail and movers]
    Map[Market map]
    Scr[Screener: pills, table, count]
  end
  subgraph Server["The app's server, in memory"]
    Store[(Price store, every listing)]
    Fast[Fast tier, every 20 s]
    Slow[Slow tier, every 5 min]
    Cols[Column warmer, hourly]
    Search[Search endpoint]
  end
  Nasdaq[Nasdaq]
  Cboe[Cboe: chain and IV only]

  Fast -- 52 batch quotes --> Nasdaq
  Slow -- 216 batch quotes --> Nasdaq
  Cols -- per-company reads, over $2B --> Nasdaq
  Cols --> Cboe
  Fast --> Store
  Slow --> Store
  Cols --> Store
  Store --> Term
  Store --> Rail
  Store --> Map
  Store <--> Search
  Search --> Scr
```

- **Fast tier, every 20 seconds** in the session: the 1,000 largest common
  stocks, the S&P 500 members outside them, and the 15 index and sector
  funds (1,023 names measured, 52 batch requests), plus any symbol open in a
  terminal, added while it is open, because its headline and the tip of its
  live chart need it. Watchlist names are not promoted (owner: "if their
  watchlist contains slow stocks, then that's fine to have stale price"),
  and nothing reads the accounts store.
- **Slow tier, every 5 minutes** in the session: every other listing (4,312),
  mainly for the screener, at half the gate's rate.
- **Outside the session** each name holds its last regular close and that
  session's move, by the dated, price-checked join the map already uses.
- **The roster** (Nasdaq's screener feed: name, sector, industry, country,
  cap; one 0.7 s request every ten minutes, as today) and **membership lists**
  for exchange and analyst rating (eight requests an hour) give each row its
  identity. Their prices are a session late and never used for a move.
- **The column warmer** keeps P/E, yield, beta, RSI, IV rank and consensus
  for listings over $2B (1,995), every 90 minutes; five reads a company is
  why it is bounded. The table is backed up to Firestore so a restart does
  not wipe it.
- **The live day bar's open, high and low** come from the 1D intraday read
  the app already makes: open is the session's first minute, high and low
  that read's extremes, widened by each fast-tier price. The chart's live
  fold reads the store's Nasdaq price.
- **One search endpoint**, `GET /api/screen`, filters, sorts, counts and
  pages every row in memory, with no Nasdaq request per search (a
  three-filter search over 5,315 rows took 0.4 ms). A malformed filter or
  unknown column is a 404.

## Retiring Cboe as a price source

Cboe is read in four places today:

| Where | What it supplies | After |
| --- | --- | --- |
| The price snapshot behind the headline, rail and polled prices | price, day move, open/high/low, volume, IV30 | **Moves to the store** (Nasdaq); open/high/low from the 1D read |
| The screener's company row | IV30 for IV rank | Stays Cboe |
| The option chain | every contract, greeks, IV | Stays Cboe |
| The company read behind Signal Read and the rail's meters | IV30, options positioning | Stays Cboe |

**So Cboe is retired for prices, not removed.** Nasdaq's option chain carries
bid, ask, last, volume and open interest for every expiry (1,696 rows for
AAPL) but no implied volatility or greeks; its greeks table answered IV 0.0
on every row, before the open and again in the session; and nothing keyless
publishes a 30-day IV figure. Cboe also has no batch endpoint: each quote is
its own file, and every multi-symbol form answers "Access Denied", exactly
as an unknown ticker does. A Cboe-fed store would be ~51 requests a second.

**The switch makes prices fresher, measured.** 24 names (12 Nasdaq-listed, 12
NYSE), five samples from 09:36 to 09:46 ET:

- Nasdaq's batch quote was stamped to the current minute in all 120 readings,
  NYSE names included.
- Cboe's feed runs a **fixed ~15-minute delay**: at 09:46:50 its newest trade
  time was 09:31; until about 09:45 it still carried the previous session's
  15:59:59 trade, with that day's open, high, low and volume (AAPL's 89.6M
  shares at 09:37).
- The two prices differed by a median 0.4–0.7% per sample and up to 2.6%,
  and Cboe's 09:46 price matched Nasdaq's 09:36 better than Nasdaq's 09:46.

**What changes on screen:**

- The headline and day move in the session are Nasdaq's, about 15 minutes
  more current. The extended-hours print stays its own Nasdaq read.
- A rail row outside the fast tier is up to 5 minutes old. Today the app
  marks delay only app-wide, in the status chip; so, new: such a row shows
  its price's time ("10:35") in its secondary line and title, and the chip's
  tooltip says prices outside the fast tier refresh every 5 minutes.
- **CLAUDE.md's headline rule changes** (approved): "during the session they
  are Cboe's live quote" becomes "they are Nasdaq's batch quote from the
  price store", and the reason given there for avoiding Cboe outside the
  session becomes the reason it is not used for prices at all.

**Requests saved:** today about 1,170 Cboe quote reads per open symbol per
session (one every 20 seconds, shared by the cache); after, about none for
prices. The map's own 25 batches a minute and the screener's 13 while open
also go to zero, since both read the store.

## Measured

| Run (dev address) | Requests | Time | Failures | 403 / 429 |
| --- | --- | --- | --- | --- |
| Closed: one full sweep, half the gate | 266 | 53.2 s | 0 | 0 |
| Closed: a sweep every 5 min, 15 min | 798 | 53.1–53.3 s each | 0 | 0 |
| Session: a full sweep every 5 min, 15 min | 798 | 53.1–53.2 s each | 0 | 0 |
| Session: fast tier every 20 s, 30 min (90 sweeps) | 4,680 | 4.5 s median, 11.7 s worst | 0 | 0 |
| Session: fast tier every 10 s, 10 min (60 sweeps) | 3,120 | 4.4 s median, 5.6 s worst | 0 | 0 |
| Session: both tiers together, 15 min | 2,340 fast, 648 slow | 4.8 s fast, 45.9 s slow | 0 | 0 |

In all, about 11,700 Nasdaq requests in 67 minutes of session drew no
refusal and no failed request, and no sweep overran its interval. Fast-tier
batch latency (median 1.8 s, p95 4.1 s) includes time queued in the gate;
at half the gate a batch answered in 100–150 ms. 20 seconds is the cadence:
10 was as clean, but the browser polls every 20 seconds, so it would double
the load for nothing a reader sees.

## Nasdaq load and risk

| Read (estimate, per trading day) | Cadence | Requests |
| --- | --- | --- |
| Fast tier, 52 batches | every 20 s, 6.5 h | ~60,800 (2.6/s) |
| Slow tier, 216 batches | every 5 min | ~16,850 |
| Column warmer, 1,995 names | every 90 min | ~22,000 Nasdaq, ~10,000 Cboe |
| Roster, lists, closing join | 10 min, hourly, once | ~620 |
| **Total Nasdaq** | | **~100,000, ~4.3/s in the session, ~43% of the gate** |

None of it grows with readers. **The sustained rate is the main risk.**
Production reaches Nasdaq from one address, and Nasdaq's CDN refuses an
address that bursts and keeps refusing one that keeps asking. Today's clean
hour is from the dev address, not production's, which has been refused
before and carries the rest of the app's traffic. The gate's cool-down still
applies; while it holds, every feature serves the store's last prices with
their time, and the fast tier's cadence is the first thing to lengthen
(30–60 s) if refusals appear.

## Considered and set aside

- **A. Sweep everything every 5 minutes**, one tier. Flat (~35,000 a day,
  15% of the gate) and complete for the screener, but too slow to replace
  the terminal's 20-second price.
- **B. Price on demand**: hold only the roster and price a search's N largest
  candidates (measured: N = 500 is 25 requests and 2.0 s cold, nothing
  cached). Its load grows with searches, overtaking A near 2,000 a day and
  passing the gate near 10,000, and it cannot answer "anything up 3% today"
  without pricing everything. Nasdaq's screener feed cannot sort or filter by
  move or price (every such parameter tried was ignored), so B has no way out.

## Honest limits, stated on screen

- Fast-tier prices are at most about 25 seconds old in the session, slow-tier
  ones about 6 minutes; each result and rail row says which.
- **Per-company columns cover listings over $2B only**: "12 match among the
  1,995 listings over $2B; smaller listings not checked".
- **NYSE yield is missing** in Nasdaq's per-company read; a yield filter
  states how many listings it could not check.
- **Market cap is a session or more late**, from the roster: fine for size.

## Cost

No new Google Cloud service; no price is stored in a database (only the
per-company table is backed up, to the Firestore the app already uses). The
store measured 2.4 MB of heap for every listing with every column, on the
existing e2-small (2 GB); ~3 small answers a second and sub-millisecond
searches leave CPU at baseline. The monthly bill is unchanged.

## When something fails

| Case | What the reader sees |
| --- | --- |
| Nasdaq refusing (gate cool-down) or slow | The last prices with their time, "Nasdaq is refusing requests" |
| A sweep partly failed | Rows keep their last price and time; the screener says "5,100 of 5,318 priced" |
| Warmer behind | "among the 1,900 of 1,995 checked" |
| No store yet (first start with Nasdaq down) | 502 in Nasdaq's own words, and the stale banner |

A failed batch never replaces good prices; each row knows when it was priced.

## Rollout

No dark week (owner: "this website is not used by anyone besides me; it's in
development"). Build, release, and watch the sweep logs.

1. **The store**: both tiers, the roster and the lists. Underway.
2. **Every feature on the store**: headline, rail, map and movers read it;
   the day bar from the 1D read; Cboe kept for the chain and IV; CLAUDE.md's
   headline rule rewritten.
3. **The screener on the server**: the search endpoint, today's chips moved
   onto it, paging, counts and the URL. In parallel with 2.
4. **Filter pills and per-company columns over $2B**, with bounded counts,
   the phone layout and NYSE yield settled. In parallel with 3.

## Decided (owner, 5 November 2026)

1. **The slow tier covers every listing** (216 requests a sweep).
2. **Per-company columns cover listings over $2B** (1,995 names), refreshed
   every 90 minutes, with the table backed up to Firestore so a restart does
   not wipe it.
3. **Fifty rows a page**, with a count of the whole result.
4. **No on-demand per-company reads below $2B**: the one path where load
   would grow with readers.

## Out of scope

Sentence search; saved screens; alerts; ETFs and funds beyond the 15 the
app draws; Signal Read market-wide; new data.
