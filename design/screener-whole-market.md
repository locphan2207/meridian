# Screener: the whole market, without AI

Status: **proposed** (5 November 2026), for issue #125. Not built. It replaces
the AI search design, which the owner decided not to pursue ("people can just
talk to their AI outside this website"; the AI design is parked, with a
note of what it found). What survives
of that work is the part that was useful without a model: searching every US
listing on the server. Figures marked **measured** were taken on 5 November
2026, 08:35–09:00 UTC (03:35–04:00 ET, before the pre-market opened), from
the dev session's address through the app's own Nasdaq gate; **estimates** say
how they were reached.

## In plain language

Today the Screener shows the 250 largest listings, which start at about
$70B, so "over $20B" matches every row and a mid-cap can never be found.
Filters are four fixed chip groups (sector, today's move, size, signal), run
in the browser over those 250, and P/E, yield, RSI and the other per-company
columns load only for the top 40 rows on screen.

After this change the reader gets:

- **Every US common-stock listing**, about 5,300 (5,315 measured), not 250.
- **Filters on any column**, written as editable filters: "Mkt cap > $20B",
  "Chg % ≤ −3%", "Sector is Technology", "Exchange is NYSE", "RSI < 30". The
  chips stay as one-click shortcuts that add or replace one of these.
- **A count and pages**: "412 match", fifty rows a page, sorted on any
  column, the sort applied to all 412 rather than the page on screen.
- **Shareable links**: the URL carries the filters, the sort and the page, so
  a reload or a pasted link reruns the same search at the current price.
- **Every result says what it was measured on**: which prices (live as of a
  time, or a dated close), and, for the per-company columns, which listings
  were checked.

What does not change: the table and its row design, opening a row into the
terminal, the screener's population rule (common equity only, preferreds,
notes and warrants dropped by name), and Nasdaq's sectors.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    Builder[Filter builder and chips]
    Table[Table, paged, with a count]
    URL[URL: filters, sort, page]
  end
  subgraph Server["The app's server (today's VM)"]
    Search[Search endpoint]
    Index[(Market index in memory)]
    Roster[Roster read, 10 min]
    Lists[Exchange and rating lists, hourly]
    Sweep[Price sweep, 5 min in session]
    Warmer[Column warmer, hourly, over $10B]
  end
  Nasdaq[Nasdaq: roster, batch quote, per-company reads]
  Cboe[Cboe: implied vol]

  Builder --> URL --> Search
  Search <--> Index
  Search -- page, total, provenance --> Table
  Roster --> Index
  Lists --> Index
  Sweep --> Index
  Warmer --> Index
  Roster -- 1 request --> Nasdaq
  Lists -- 8 requests --> Nasdaq
  Sweep -- 266 batch quotes --> Nasdaq
  Warmer -- per-company reads --> Nasdaq
  Warmer --> Cboe
```

**The market index** is one table held in the server's memory, one row per
listing, built from four feeds that each refresh on their own:

1. **The roster**: Nasdaq's screener feed, the one the app already reads.
   One request answers every listing with name, sector, industry, country
   and market cap (measured: 0.7 s, 5,315 common-equity rows). Read every ten
   minutes as today. Its prices are a session late, so it sizes and places a
   name but never says what it did today.
2. **Membership lists** for the two fields the roster does not carry:
   exchange (Nasdaq, NYSE, AMEX) and analyst rating (five values). Each is the
   same feed with Nasdaq's own filter applied, eight requests an hour.
3. **The price sweep**: the batch quote, twenty names a request, reprices
   every listing every five minutes during the regular session, at half the
   gate so a reader opening the terminal never queues behind it. Outside the
   session each name holds its last regular close and that session's move,
   by the same dated, price-checked join the map already uses for its 500.
4. **The column warmer** keeps P/E, yield, beta, RSI, IV rank and analyst
   consensus fresh for a bounded set, every listing over $10B (918
   measured), once an hour in the session. These are five reads a company,
   and only that bound keeps them affordable.

**One search endpoint**, `GET /api/screen`, takes the filters, sort and page
from the query string, filters every row of the index, sorts, counts and
answers one page with its total. It makes **no Nasdaq request per search**:
everything it reads is already in memory, so the hundredth reader costs
Nasdaq what the first did. A search over all 5,315 rows takes well under a
millisecond of CPU (measured in isolation, 0.4 ms for a three-filter search,
sorted). A malformed filter, an unknown column or an out-of-range page is a
404, as every other route rejects rather than defaults. The screener stops
calling today's universe and rows endpoints.

**The browser** keeps the table and adds a filter builder above it: a filter
is a column, a comparison and a value, shown as a removable, editable pill.
The four chip groups become shortcuts that write pills. Sorting or paging
calls the endpoint again; the URL is the state, so back and forward work and
a link is the search.

## Honest limits, stated on screen

- **Price freshness.** In the session a price is at most about six minutes
  old (the five-minute cadence plus the minute a sweep takes); the result
  says "prices as of 10:35 ET". The terminal keeps its own 20-second price
  for the open name, so a row and the terminal can differ by that much,
  briefly. Outside the session prices are the last regular close, dated.
- **Per-company columns cover listings over $10B only.** A filter or sort on
  P/E, yield, beta, RSI, IV rank, consensus or Signal is answered among those
  918 and says so: "12 match among the 918 listings over $10B; smaller
  listings not checked". It is never presented as the whole market.
- **NYSE yield is missing.** Nasdaq's dividend read answers a yield for its
  own listings and none for NYSE's (measured during the AI design: of 40 rows,
  the 8 with a yield were all Nasdaq listings). Until that is fixed a yield
  filter states how many listings it could not check, rather than reading
  missing as zero.
- **Market cap is a session late**, from the roster. Fine for size; it is
  never used for a move.
- **Analyst rating** comes from Nasdaq's membership list, and whether it
  agrees with the per-company consensus column is to be checked before launch;
  if not, the filter uses the column and is bounded like it.

## Nasdaq load and risk

Production reaches Nasdaq from one address, and Nasdaq's CDN refuses an
address that bursts and keeps refusing one that keeps asking. The gate (eight
in flight, ten starts a second, a cool-down after any 403 or 429) exists
because of that. This design moves load from per-reader to scheduled, which
makes it **flat regardless of readers**, but it also makes it **constant**:
the sweep asks for 266 batches every five minutes whether or not anyone is
looking. That is the risk to weigh.

**Measured** (dev session's address, not production's; before the
pre-market opened, so Nasdaq was answering closed-market prices):

| Run | Requests | Time | Priced | Failures | 403 / 429 |
| --- | --- | --- | --- | --- | --- |
| One full sweep, half the gate (4 in flight, 5 a second) | 266 | 53.2 s | 5,311 of 5,315 | 0 | 0 |
| Fifteen minutes, a sweep every 5 min at the same rate | RUN_REQUESTS | RUN_TIME | RUN_PRICED | RUN_FAIL | RUN_REFUSED |

Latency per batch was 159 ms at the median and 402 ms at p95 (max 1.4 s).
At half the gate the sweep is bounded by the pace, not by Nasdaq: 266
requests at five a second is 53 s. Production's address has been refused
before at higher, burstier rates, and it also carries the rest of the app's
traffic, so a quiet run here is evidence, not proof. Phase 1 runs the sweep
dark in production for a week before the screener reads it.

**The budget** (estimates, per trading day, from the measured request counts):

| Read | Cadence | Requests a day | Average in the session |
| --- | --- | --- | --- |
| Price sweep, 266 batches | every 5 min, 6.5 h | ~20,750 | 0.9 a second, in 53 s bursts at 5 a second |
| Closing sweep and the map's dated join | once after the close | ~270 | — |
| Column warmer, 918 names | hourly in the session | ~13,800 Nasdaq, ~8,300 Cboe | 0.6 a second |
| Roster and eight lists | 10 min and hourly, all day | ~350 | — |
| **Total Nasdaq** | | **~35,000 (~0.75M a month)** | **~1.5 a second, 15% of the gate** |

The warmer figure assumes the per-company reads keep today's cache times:
daily bars refreshed hourly, fundamentals and targets every six hours. None of
these grow with readers. Weekends and holidays the sweep does not run.

## Cost

**No new Google Cloud service.** The index lives in the app's process on the
existing e2-small VM. Memory: the roster's rows measured 9.4 MB of heap when
first read; with prices and the warmer's columns the index is an estimated
15–25 MB against the VM's 2 GB, and replaces the 250-row universe it
supersedes. CPU: the sweep parses 266 small JSON answers every five minutes,
and a search is under a millisecond, so neither moves the VM off its baseline
at today's traffic. Egress grows by the sweep's downloads (~266 answers of a
few KB every five minutes, an estimated 1–2 GB a month, inbound, which is
free) and by result pages to readers (a 50-row page is about 5 KB). The
monthly bill is unchanged.

## When something fails

Shown above the results, in the upstream's own words, never as an empty table.

| Case | Status | What the reader sees |
| --- | --- | --- |
| Nasdaq refusing (gate cool-down) or slow | 200 | Results from the last sweep: "prices as of 10:35 ET; Nasdaq is refusing requests" |
| Sweep incomplete (a restart, some batches failed) | 200 | Results, "5,100 of 5,315 priced; 215 not checked" for any filter on price or move |
| Warmer behind or partly failed | 200 | The bounded count shrinks and says so: "among the 870 of 918 checked" |
| Roster unreadable, index already built | 200 | The held roster, its time; caps a session older |
| No index at all (first start, Nasdaq down) | 502 | Nasdaq's own words and the stale banner, as for any feed failure |
| Malformed filter, unknown column, page past the end | 404 | The table's empty state names the filter |

A failed sweep never replaces good prices: each batch keeps its last answer
until a new one lands, and each row knows when it was priced.

## Rollout

1. **The index and the sweep, dark.** The roster, lists and sweep run in
   production with no reader; the sweep's timings and every refusal logged
   for a week. Outcome: a measured Nasdaq budget from production's address.
2. **Search on the server.** The search endpoint; the screener moved onto it
   with the chips as they are, paging, counts and the URL. Outcome: every
   listing searchable by sector, size, move, exchange and rating.
3. **The filter builder.** Pills on any column, edited in place; the phone
   layout at 390px. Can run in parallel with phase 2 once the endpoint's
   query shape is fixed.
4. **Per-company columns over $10B.** The warmer widened from 250 to 918
   names, bounded counts on screen, NYSE yield settled. Can run in parallel
   with phase 3.

## Decisions for the owner

1. **Sweep cadence: five minutes** in the session (~20,750 requests a day).
   One minute is five times that, ~4.4 a second continuously, near half the
   gate; fifteen minutes is a third of it and a staler table.
2. **Bound for per-company columns: over $10B** (918 names, ~13,800 Nasdaq
   requests a day). Over $2B is 1,995 names and about twice the warmer.
3. **Page size: fifty rows**, with a count of the whole result.
4. **Should the map share the sweep?** It already prices its 500 by the same
   batch quote, every minute while anyone has it open. Reading the sweep
   would make it flat too, at five-minute-old colours instead of one-minute.
5. **Run the sweep dark in production for a week first** (phase 1), or ship
   phases 1 and 2 together and watch.
6. **No on-demand per-company reads for smaller names.** Hydrating a page of
   small caps on request would be the one path where Nasdaq load grows with
   readers; the bounded count is offered instead.

## Out of scope

AI or sentence search; saved screens; alerts; ETFs and funds; Signal Read
across the market; new data (revenue history, market-wide insider activity).
