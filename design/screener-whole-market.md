# Screener: the whole market, without AI

Status: **proposed** (5 November 2026), for issue #125. Not built. It replaces
the AI search design, which the owner decided not to pursue ("people can just
talk to their AI outside this website"); that design is parked with a note of
what it found. What survives is the part that never needed a model: searching
every US listing on the server. Figures marked **measured** were taken on 5
November 2026, 08:35–09:00 UTC (03:35–04:00 ET, before the pre-market), from
the dev session's address through the app's own Nasdaq gate; **estimates**
say how they were reached.

## In plain language

Today the Screener shows the 250 largest listings, which start at about $70B,
so "over $20B" matches every row and a mid-cap can never be found. Its
filters are four fixed chip groups run in the browser over those 250, and
P/E, yield, RSI and the other per-company columns load for the top 40 rows.

After this change the reader gets:

- **Every US common-stock listing**: 5,315 measured, not 250.
- **Filters on any column**, as editable pills: "Mkt cap > $20B", "Chg % ≤
  −3%", "Sector is Technology", "Exchange is NYSE", "RSI < 30". The chips
  stay as one-click shortcuts that write a pill.
- **A count and pages**: "412 match", fifty rows a page, the sort applied to
  all 412 rather than to the page on screen.
- **Shareable links**: the URL carries filters, sort and page, so a reload or
  a pasted link reruns the search at the current price.
- **Provenance on every result**: which prices (live as of a time, or a dated
  close) and, for per-company columns, which listings were checked.

Unchanged: the table and its rows, opening a row into the terminal, the
population rule (common equity only), Nasdaq's sectors. **No design here
stores prices in a database.** Everything below lives in the server's memory
and is rebuilt from Nasdaq after a restart.

## Two ways to price it

The owner asked whether every listing's price has to be held. Two designs:

- **A. Sweep.** An index in memory of every listing, repriced every five
  minutes in the session. A search reads only memory.
- **B. On demand.** Hold only the roster (already cached today). Slow fields
  (sector, cap, exchange, rating, country) filter on it; price and move
  filters, and the rows shown, use batch quotes for the **N largest
  candidates** that pass the slow filters, single-flight and held a minute.

**Can Nasdaq sort or filter by move itself? No (measured).** Its screener
feed honours `limit`, `offset` and its own filters (exchange=nyse answered
2,672 rows, a rating 2,235, a cap bucket 1,148), but every sort or price/move
parameter tried (`sortColumn=pctchange`, `sortorder`, `sort`, `pctchange`,
`minPrice`) was ignored: the order stayed market cap, largest first. And its
moves are late: at 03:35 ET on Thursday it answered "Last price as of Nov 3",
Tuesday's close, with Wednesday's session already over. So B must price
candidates for any move-led query.

**What B costs per search (measured, full gate, distinct names each time):**

| Candidates N | Requests, cold | Time, cold | Cached (within a minute) |
| --- | --- | --- | --- |
| 100 | 5 | 0.2 s | 0 requests, under 1 ms |
| 500 | 25 | 2.0 s | 0, under 1 ms |
| 1,000 | 50 | 5.0 s | 0, under 1 ms |

Ten readers asking the same 500 at once cost one set of reads (2.5 s, single
flight). Past 100 the time is the gate's pace, ten starts a second, not
Nasdaq: B's searches queue behind each other and behind the terminal.

**Nasdaq load by traffic** (estimates: one candidate set per search, 30%
answered from the one-minute cache, 70% of searches in the 6.5-hour session;
requests a day, and the session's average rate against the gate's 10 a second):

| Searches a day | A, sweep | B, N = 100 | B, N = 500 | B, N = 1,000 |
| --- | --- | --- | --- | --- |
| 1,000 | ~35k, 1.5/s | 3.5k, 0.1/s | 17.5k, 0.5/s | 35k, 1.0/s |
| 10,000 | ~35k, 1.5/s | 35k, 1.0/s | 175k, 5.2/s | 350k, **10.5/s** |
| 100,000 | ~35k, 1.5/s | 350k, **10.5/s** | 1.75M, **52/s** | 3.5M, **105/s** |
| 1,000,000 | ~35k, 1.5/s | 3.5M, **105/s** | 17.5M, **523/s** | 35M, **1,047/s** |

Bold is past the gate: the requests cannot be sent, so searches wait and then
fail. B at N = 500 overtakes A at about 2,000 searches a day and hits half the
gate near 10,000. A is flat because the market has 5,315 names however many
people look at it.

**What B gives up.** "Anything up 3% today", with no other filter, cannot be
answered completely without pricing everything (on 2 November, 2,203 of 5,316
listings moved 3% or more either way). B answers it bounded and disclosed,
"38 match among the 500 largest listings; 4,815 smaller not checked", and can
offer the roster's move beside it only as a separate, dated result ("as of
the 3 November close"), never mixed into one column. Small caps, where the
big moves are, are exactly the names B leaves out.

**Memory.** A's index measured **2.4 MB** of heap for 5,315 rows with every
column; the roster's own cache (~9 MB when read) exists today under both. B
holds the roster and up to a few hundred one-minute quote entries.

**Recommendation: A**, the sweep. It is complete for move queries, a search
costs nothing upstream and answers in milliseconds, and its load (~35,000
requests a trading day, 1.5 a second) is flat and known in advance, which is
what a CDN that refuses bursts rewards. B is cheaper only below ~2,000
searches a day and fails past ~10,000. If the constant load is the worry, the
lever is A's bound and cadence (Decisions), not B: sweeping only listings over
$2B (1,995 names, ~100 requests a sweep) is ~8,000 requests a day, with
smaller names' moves bounded and stated as B would.

## How it works (A)

```mermaid
flowchart LR
  subgraph Browser
    Builder[Filter pills and chips]
    Table[Table, paged, with a count]
  end
  subgraph Server["The app's server, in memory"]
    Search[Search endpoint]
    Index[(Market index)]
    Sweep[Price sweep, 5 min]
    Warmer[Column warmer, hourly]
  end
  Nasdaq[Nasdaq]
  Cboe[Cboe]

  Builder -- filters, sort, page in the URL --> Search
  Search <--> Index
  Search -- page, total, provenance --> Table
  Sweep --> Index
  Warmer --> Index
  Index -- roster 10 min, 8 lists hourly --> Nasdaq
  Sweep -- 266 batch quotes --> Nasdaq
  Warmer -- per-company reads, over $10B --> Nasdaq
  Warmer --> Cboe
```

**The market index**, one row per listing, from four feeds refreshed apart:
the **roster** (Nasdaq's screener feed: name, sector, industry, country, cap;
one 0.7 s request, every ten minutes as today; its prices are late and never
used for a move); **membership lists** for exchange and analyst rating, which
the roster lacks (eight requests an hour); the **sweep**, the batch quote at
twenty names a request, every listing every five minutes in the session at
half the gate, and outside it each name's last regular close and move by the
dated, price-checked join the map already uses; and the **column warmer**,
P/E, yield, beta, RSI, IV rank and consensus for listings over $10B (918
measured), hourly in the session, since those are five reads a company.

**One search endpoint**, `GET /api/screen`, filters every row, sorts, counts
and answers one page with its total. It makes no Nasdaq request per search; a
three-filter search over 5,315 rows took 0.4 ms in isolation. A malformed
filter or unknown column is a 404, as every route rejects rather than
defaults. **The browser** keeps the table, adds the pills above it, and calls
the endpoint again to sort or page; the URL is the state.

## Honest limits, stated on screen

- **Freshness**: at most about six minutes old in the session ("prices as of
  10:35 ET"); the terminal's own 20-second price can briefly differ. Outside
  the session, the last regular close, dated.
- **Per-company columns over $10B only**: "12 match among the 918 listings
  over $10B; smaller listings not checked". Never presented as the market.
- **NYSE yield is missing** in Nasdaq's per-company read (of 40 rows checked
  for the AI design, the 8 with a yield were all Nasdaq listings); until
  fixed, a yield filter states how many it could not check.
- **Market cap is a session or more late**, from the roster: fine for size.
- **Analyst rating** uses Nasdaq's list; whether it agrees with the consensus
  column is checked before launch, else the column is used, bounded.

## Nasdaq load and risk

Production reaches Nasdaq from one address, and its CDN refuses an address
that bursts and keeps refusing one that keeps asking. A moves load from
per-reader to scheduled: **flat regardless of readers, but constant**, 266
batches every five minutes whether or not anyone is looking.

**Measured** (dev session's address, not production's; closed market):

| Run | Requests | Time | Priced | Failures | 403 / 429 |
| --- | --- | --- | --- | --- | --- |
| One full sweep, half the gate (4 in flight, 5 a second) | 266 | 53.2 s | 5,311 of 5,315 | 0 | 0 |
| 15 minutes, a sweep every 5 min (3 sweeps) | 798 | 53.1–53.3 s each | 5,311 each | 0 | 0 |

Per-batch latency: median 159–291 ms, p95 0.3–1.6 s, worst 3.0 s. The sweep
is bounded by its pace, not by Nasdaq. Production's address has been refused
before at burstier rates and carries the rest of the app's traffic, so a
quiet run here is evidence, not proof; phase 1 runs it dark there first.

**Budget** (estimates, per trading day, from measured request counts):

| Read | Cadence | Requests a day |
| --- | --- | --- |
| Sweep, 266 batches | every 5 min, 6.5 h | ~20,750 (0.9/s, in 53 s bursts at 5/s) |
| Closing sweep and dated join | once after the close | ~270 |
| Column warmer, 918 names | hourly in the session | ~13,800 Nasdaq, ~8,300 Cboe |
| Roster and eight lists | 10 min and hourly | ~350 |
| **Total Nasdaq** | | **~35,000 (~0.75M a month), 1.5/s, 15% of the gate** |

The warmer assumes today's cache times (daily bars hourly, fundamentals six
hours). Nothing here grows with readers; weekends the sweep does not run.

## Cost

**No new Google Cloud service and no database.** The index is ~2.4 MB in the
app's process on the existing e2-small (2 GB). The sweep parses 266 small
answers every five minutes and a search is under a millisecond, so CPU stays
at baseline; inbound transfer is free and a 50-row page is ~5 KB out. The
monthly bill is unchanged.

## When something fails

| Case | Status | What the reader sees |
| --- | --- | --- |
| Nasdaq refusing (gate cool-down) or slow | 200 | Last sweep's results, "prices as of 10:35 ET; Nasdaq is refusing requests" |
| Sweep incomplete (restart, failed batches) | 200 | "5,100 of 5,315 priced; 215 not checked" on any price filter |
| Warmer behind | 200 | "among the 870 of 918 checked" |
| Roster unreadable, index built | 200 | The held roster, with its time |
| No index at all (first start, Nasdaq down) | 502 | Nasdaq's own words and the stale banner |
| Malformed filter or unknown column | 404 | The empty state names the filter |

A failed batch never replaces good prices; each row knows when it was priced.

## Rollout

1. **Index and sweep, dark**: running in production with no reader for a
   week, timings and refusals logged. Outcome: production's real budget.
2. **Search on the server**: the endpoint; the screener moved onto it with
   today's chips, paging, counts and the URL. Every listing searchable.
3. **Filter pills** on any column, and the 390px layout. In parallel with 2
   once the query shape is fixed.
4. **Per-company columns over $10B**: the warmer widened to 918, bounded
   counts on screen, NYSE yield settled. In parallel with 3.

## Decisions for the owner

1. **A or B: A, the sweep** (flat ~35,000 Nasdaq requests a day, complete
   answers). B is cheaper below ~2,000 searches a day, exceeds the gate near
   10,000 at N = 500, and cannot answer a broad move query completely.
2. **Sweep bound: every listing** (266 requests a sweep), or over $2B (1,995
   names, ~100), with smaller names' moves bounded and disclosed.
3. **Cadence: five minutes.** One minute is 5× (~4.4/s continuously, near half
   the gate); fifteen is a third and a staler table.
4. **Per-company bound: over $10B** (918 names); over $2B is about 2×.
5. **Page size: fifty rows**, with a count of the whole result.
6. **Should the map read the sweep?** It prices its 500 by the same batch
   quote every minute while open; sharing would make it flat too, at
   five-minute-old colours.
7. **A week dark in production first**, or ship phases 1 and 2 together.
8. **No on-demand per-company reads for small names**: the one path where
   load would grow with readers.

## Out of scope

AI or sentence search; saved screens; alerts; ETFs and funds; Signal Read
across the market; new data (revenue history, market-wide insider activity).
