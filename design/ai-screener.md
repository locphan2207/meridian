# Screener AI search on Google Cloud

Status: **proposed** (4 November 2026), for issue #125. Not built. What runs
where on Google Cloud, how a sentence becomes a search of the whole market,
and what it costs as traffic grows. Prices are Google's, read 4 November 2026
and cited [P1]–[P15]; Nasdaq figures marked **measured** were taken that day,
06:10–06:20 UTC (market closed); anything computed is an **estimate**. The
implementation companion predates this page and defers to it throughout.

## In plain language

A reader types "stocks bigger than $20B that are up a lot today". Our server
sends that sentence alone to Gemini on Vertex AI, which answers with labels
in a fixed shape: market cap over $20B, a move that is "big", "today". Our
server checks them, turns vague words into our thresholds ("a lot" is 3%),
decides from the market's status which session "today" is, and builds a
**search query**, which it runs against **every US-listed stock**, about
5,300, answering a sorted, paged result with a total. The reader sees the
query as editable pills; what could not become a filter is shown unread, with
a reason. The model never sees a price, date or row, and writes nothing on
screen. The URL carries the query, so a reload or link reruns the search at a
fresh price without the model. The chips build the same query.

**Recommendation:** Gemini 3.5 Flash-Lite in Vertex AI's `us` multi-region,
via the VM's service account: **$0.002 a call, $45 a month at 1,000 searches
a day**, ~$44,750 at a million, nearly all model (estimates). A search costs
Nasdaq **no requests**: prices for the whole market come from a shared sweep
every five minutes, and Nasdaq load stays flat, about 1.9 million requests a
month at every traffic tier (estimates).

## What Nasdaq can search (measured)

The roster the app already reads is Nasdaq's screener feed: **6,998 rows**,
one request, 357 KB compressed (2.2 MB raw), 1.4–1.7 s; 5,316 are common
equity with a sector and cap. Its filters, each tested on Nasdaq's side:

| Field | Nasdaq filters it? | Returned in the roster? | Our source, freshness |
| --- | --- | --- | --- |
| Sector | yes, 11 values | yes | roster |
| Market cap | 6 buckets only (mega ≥$200B: 78 rows; large $10–200B: 886) | yes, in dollars | roster, a session late; fine for size |
| Exchange | yes (Nasdaq, NYSE, AMEX) | **no** | a membership list per exchange |
| Analyst rating | yes, 5 values | **no** | a membership list per rating |
| Country, region | yes | country, yes | roster |
| Price, Chg % | **no** (not in its filter list; guessed parameters are ignored) | yes, **a session late** | the price sweep |
| P/E, yield, RSI, IV rank, consensus, Signal | no | no | per-symbol reads, five a name |

**The roster's prices are a session behind.** Read at 01:10 ET on Wednesday
it said "Last price as of Nov 2" while the batch quote answered Tuesday's
close. So it can place and size every name but cannot say what moved today.
**A fresh price** is the batch quote: 20 names a request, 1.2–2.2 s each,
through the Nasdaq gate (8 in flight, 10 starts a second), so ~5 requests a
second: 100 names are 5 requests (~2 s), 1,000 are 50 (~10 s), and every
listing is 266 (~55 s, or ~100 s at half the gate).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Ask[Ask box, pills, chips]
    Table[Results table, paged]
  end
  subgraph GCP["Google Cloud project, us-central1"]
    subgraph VM["Compute Engine VM (today's app)"]
      Parse[Parse service]
      Search[Search service]
      Index[(Market index: roster, sweep, columns)]
      Sweep[Price sweep, 5 min]
      Warmer[Column warmer, over $10B]
    end
    Vertex[Vertex AI: Gemini 3.5 Flash-Lite, us]
    FS[(Firestore: recent screens)]
    Ops[Cloud Logging, Monitoring, spend cap]
  end
  Nasdaq[Nasdaq and Cboe]

  Ask -- sentence --> Parse
  Parse -- sentence only --> Vertex
  Parse -- query --> Ask
  Ask -- query --> Search
  Search <--> Index
  Search -- page, total --> Table
  Sweep -- 266 batch quotes --> Nasdaq
  Warmer -- per-symbol reads --> Nasdaq
  Index -- roster, lists, 10 min --> Nasdaq
  Parse -- recent screens --> FS
  Parse -. length, hash, spend .-> Ops
```

**Compute Engine VM, unchanged.** Both services are endpoints on the one
e2-small VM: one long-lived process holding a shared cache, which the market
index and the sweep need too.

**The search service** answers a resolved query from the market index in
memory: it filters every listing, sorts, pages (50 rows) and counts, with no
upstream request. Results are cached 60 s, keyed on query and sweep.

**The market index** holds, for every listing: the roster (name, sector,
industry, country, cap; one read, 10 minutes); membership lists for the three
exchanges and five analyst ratings (eight more reads of the same feed with
Nasdaq's own filters, the only two fields worth pushing down, because the
roster does not carry them); the sweep's prices; and the per-symbol columns
where warm. Pushing sector or cap down would only return a smaller copy of
rows we already hold.

**The price sweep** reprices every listing with the batch quote every five
minutes in the session, at half the gate so readers never queue behind it.
Outside the session it holds each name's last regular close and move, by the
dated join the map uses for its 500. Every result says which prices it used.

**The column warmer**, widened from 250 names to every listing over $10B
(914 measured), keeps P/E, yield, RSI, IV rank and consensus warm hourly. A
filter or sort on one of them is answered among those listings and says so:
"12 match among the 914 listings over $10B; 1,820 smaller matches not
checked" (illustrative). It never presents that as the whole market.

**Vertex AI, Gemini.** One call per uncached sentence; no tools, minimal
thinking. The `us` multi-region keeps processing in the United States, at
10% over global. (Google now calls Vertex AI "Gemini Enterprise Agent
Platform" [P6]; the API is unchanged.)

| Gemini tier (Vertex, `us`) | In / out per 1M tokens [P1] | Per call (est.) | Note |
| --- | --- | --- | --- |
| 3.5 Flash-Lite, GA 21 Jul 2026 | $0.33 / $2.75 | $0.0021 | **Recommended**: newest, supported to Jul 2027+ [P2] |
| 3.1 Flash-Lite, GA 7 May 2026 | $0.275 / $1.65 | $0.0015 | Cheapest; ships if it scores the same [P3] |
| 3.5 Flash, GA 19 May 2026 | $1.65 / $9.90 | $0.0089 | Fallback if both Lite tiers misread |

All support structured output [P2][P3]. Latency (p50 1.5 s, p95 3 s, 8 s
timeout) is a target; the cheapest tier that gets the forty examples right
ships.

**Authentication: the VM's service account**, which already reaches
Firestore with no key file, gains the Vertex AI User role. It replaces the
Anthropic key the earlier design stored: nothing to leak or rotate.

**Firestore and the caches.** The account store keeps a signed-in reader's
last eight sentences; signed out, the browser does. The parse cache (seven
days, 1,000 entries) and the results cache are in memory.

**Cost and abuse controls**, in order: a 280-character cap; the parse cache;
a per-address throttle (20 misses per 10 minutes, 150 a day), as the endpoint
needs no sign-in; a daily model-spend ceiling, after which sentences pause
until 00:00 UTC; a Vertex per-minute quota; an alerts-only budget, which
stops nothing [P5]; and a **spend cap budget**, which pauses Vertex AI at a
monthly cap [P6].

**Observability.** One Cloud Logging line per parse and search (length,
hash, cache hits, tokens, latency, outcome; never the text); Vertex request
logging off [P7]; alerts on latency, errors, ceilings, sweep age. **Not needed:** Secret
Manager; Cloud Run or Memorystore before 1M a day; BigQuery or a search
engine (5,300 rows filter in milliseconds); API Gateway, Pub/Sub, Functions.

## From sentence to search

One example: "Stocks bigger than $20B that dropped a lot last Friday and
insiders are buying", typed on Saturday 31 October 2026.

**1. What we send.** A fixed instruction: the role (label, never answer);
the fields and units (cap in dollars, Chg %, P/E, yield, RSI, IV rank,
consensus, sector, exchange, Signal); the eight vague-word labels; the time
rules (name the reference, never compute a date); the unread reasons; the
sectors; worked examples. The sentence is the only user content; the schema
is structured output (`responseMimeType: application/json` and a
`responseSchema`). Gemini gets no date, price or row.

**2. What Gemini returns**: labels, each quoting the words it came from.

```json
{
  "filters": [
    { "field": "marketCap", "span": "bigger than $20B",
      "compare": { "op": ">", "value": 20000000000 } },
    { "field": "changePct", "span": "dropped a lot",
      "label": "big", "direction": "down",
      "when": { "span": "last Friday", "ref": "weekday", "day": "friday", "back": 1 } }
  ],
  "sort": null,
  "unread": [ { "span": "insiders are buying", "reason": "insiders" } ]
}
```

**3. How we check it.** Spans must be the reader's own words; fields and
sectors must exist; numbers finite, plausible and in the column's unit (a $20
market cap is rejected, not scaled). A failing filter becomes unread with its
reason; an answer with nothing valid is a failure, never cached.

**4. How we resolve it.** Vague words become numbers from our table: "big",
"down" is Chg % ≤ −3. The time reference becomes a session from the
market-status facts: that Saturday the index holds Friday 30 October's
closes, so "last Friday" stands; typed the next Wednesday it is not the held
session, and the clause is unread, naming 30 October. With no sort asked, the
sort is the move, largest first. The parse endpoint answers the query:

```json
{
  "session": { "date": "2026-10-30", "state": "closed" },
  "filters": [
    { "field": "marketCap", "op": ">", "value": 20000000000,
      "from": "bigger than $20B" },
    { "field": "changePct", "op": "<=", "value": -3,
      "from": "dropped a lot last Friday" }
  ],
  "sort": { "field": "changePct", "dir": "asc" },
  "unread": [ { "from": "insiders are buying", "reason": "insiders" } ]
}
```

**5. How that becomes the search.** The browser writes the filters and sort
into the URL and calls the search endpoint with them (`GET /api/screen`, a
new route; the screener stops calling `/api/universe` and `/api/rows`). The
search service filters all 5,316 listings in memory: cap from the roster,
the move from the sweep's closes for 30 October. It answers (figures
illustrative):

```json
{
  "total": 41,
  "page": { "offset": 0, "size": 50 },
  "rows": [ { "symbol": "…", "name": "…", "px": 0, "changePct": 0, "marketCap": 0 } ],
  "prices": { "kind": "close", "session": "2026-10-30" },
  "population": { "listings": 5316, "priced": 5316 },
  "bounded": null
}
```

`bounded` is set when a per-symbol field was used (`"among": "listings over
$10B", "checked": 914, "notChecked": 1820`); `priced` below `listings` counts
names the sweep missed. Sorting or paging calls the same endpoint again.

**6. Where it can fail** (see the table): Gemini errors, times out or
answers off-schema, a 502, uncached; partly readable, a 200 that waits;
Nasdaq refusing, the search answers from the last sweep, dated.

## Themes through Google Search

A clause no column holds ("AI data-center suppliers") is a **theme**, unread
without this. Google Search never answers a numeric clause: web pages are not
market data, and it would break "one source per fact".

**Owner's decision: show Google's answer as Google returns it, to the reader
who asked.** The theme alone goes to Gemini with Grounding with Google
Search; the answer appears in **its own panel, labelled as Google Search's**,
with its source links and the Search Suggestion chip, unmodified, as wide as
the answer, always visible, opening Google's results on tap [P15]. (The chip
may be omitted below 1M grounded prompts a day [P1]; we show it.) We never
parse, filter, reprice, re-rank or add to it: the terms forbid modifying or
interspersing it (§20(k)(i)(4.1)) or using it for another purpose
(§20(k)(i)(2)) [P14].

**The trade-off, plainly:** panel and table sit side by side, never merged.
The rest of the sentence ("down 3% today") runs as the normal whole-market
search beside it; there is no "AI suppliers that are also down 3%" table.

**Not cached, not shared** (§20(k)(i)(3)) [P14]: a shared link reruns the
call, labelled "may differ from what the sender saw"; the reader's own
history may keep it (3.1.2), and v1 does not.
Google keeps grounding queries up to three days, unavoidably (§20(k)(ii)).

**Usage limit.** Five themed searches a day per signed-in account, a $10
daily theme ceiling (then paused to 00:00 UTC), the Vertex spend cap behind
both; signed out, themes are off. The first feature needing an account
(owner decision 12).

**Price.** 5,000 grounding queries a month free, then **$14 per 1,000**,
each model search counted, billed only with sources, tokens extra [P1]; both
Flash-Lite tiers support it [P15]. At 2 queries and ~$0.0017 of tokens, ~$0.03
a themed search; a reader at the cap, ~$4.50 a month. After the free queries:

| Theme users | 1 a day | 2 a day | 5 a day (cap) |
| --- | --- | --- | --- |
| 100 | $20 | $111 | $381 |
| 1,000 | $833 | $1,736 | $4,444 |
| 10,000 | $8,959 | $17,988 | $45,074 |

The $10 ceiling holds a month to ~$304; cells past it need it raised on
purpose. Latency is a target (p50 4 s, p95 8 s, 15 s timeout); the table
never waits for the panel.

**Recommendation: v1's last phase** if sign-in is accepted (as-is display
settles the terms, the cap bounds cost; themed eval cases remain), else v2.

## Why Gemini on Vertex AI

One project, one bill, one service account, a spend cap that pauses it, the
same terms as Firestore, and a tier made for short schema extraction.
*Alternative:* Claude Haiku. Price does not decide it: on Vertex it adds a
partner model's second set of terms, and Anthropic's API a stored key and a
second bill. It stays the fallback if no Gemini tier passes the forty.

**Data handling.** Google does not train or tune on prompts without
permission [P7]; it may log them for abuse monitoring, and zero retention
must be requested [P7]. In `us` the sentence is processed in the US [P2].

## Cost as it scales

Monthly, 30.4 days. Assumptions (estimates): ~3,000 input and ~400 output
tokens a model call; 30% of sentences answered by the parse cache; one search
per sentence plus one more per sort or page; 50% of searches answered by the
results cache (CPU only, since a search makes no Nasdaq request); 5 sentences
per reader a day; 25% signed in, one Firestore write each; a 500-byte log line
and a 4 KB page per search.

| Monthly (estimate) | 1k / day | 10k / day | 100k / day | 1M / day |
| --- | --- | --- | --- | --- |
| Gemini 3.5 Flash-Lite, 70% of sentences [P1] | $45 | $445 | $4,448 | $44,475 |
| Saved by the parse cache (already netted) | $19 | $191 | $1,906 | $19,061 |
| Nasdaq requests (free, flat) | ~1.9M | ~1.9M | ~1.9M | ~1.9M |
| Themes, capped by the $10 daily ceiling (see Themes) [P1] | ≤$304 | ≤$304 | ≤$304 | ≤$304 |
| Firestore writes, $0.09 per 100k [P8] | <$0.01 | $0.07 | $0.68 | $6.84 |
| Compute beyond today's VM, ~$17 [P9][P10][P11] | $0 | $0 | +$37 | +$208 |
| Cloud Logging, $0.50/GiB over 50 GiB free [P12] | $0 | $0 | $0–2 | $0–21 |
| Egress, $0.12/GiB after 1 GiB free [P13] | $0 | $0.22 | $3.28 | $33.80 |
| **Total added** | **≈ $45** | **≈ $445** | **≈ $4,490** | **≈ $44,750** |

**Nasdaq load is flat by design.** Pricing candidates per search would grow
with traffic and stall: a broad query ("up 3% today") matches thousands (on
2 November, 2,203 of 5,316 moved 3% or more either way) and would cost 266
requests and a minute each time. The sweep pays that once per five minutes
for everyone: 78 a session plus the closing join, ~21,300 requests a trading
day (~0.45M a month). The warmer over 914 names is ~1,900 an hour (~1.36M a
month, scaled from the 250-name estimate); the roster and lists ~1,300 a day.
In the session that is ~1.4 requests a second, 14% of the gate, at any
traffic. At 1M, the sweep and warmer run once and share via Memorystore.

**Compute grows with readers.** Today's ~$17 VM is the e2-small, $12.23 for
730 h [P9], plus disk and address (~$4.45, deploy guide). 100k sentences a day
is ~20,000 readers: resize to e2-standard-2, $48.92 [P9]. 1M is ~200,000:
Memorystore Basic 2 GiB, ~$72 [P10], and three always-on 1 vCPU / 1 GiB
Cloud Run instances, ~$153 after the free tier [P11], replacing the VM.

**Levers on the model line:** Gemini 3.1 Flash-Lite, −29%; the global
endpoint, −9%, giving up US-only processing; a higher parse-cache hit rate.
Implicit caching bills a repeated prefix at a tenth of the input price, but
only above 4,096 tokens on Gemini 3 [P4], so our instruction gets none as
sized; Batch and Flex do not apply. **Daily ceiling:** $3 is ~1,400 calls,
raised with traffic.

Sources, all read 4 November 2026: [P1] [Vertex AI pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing),
non-global, promotions ignored; [P2](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite)
and [P3](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-1-flash-lite) model pages;
[P4] [context caching](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/context-cache/context-cache-overview);
[P5] [budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets); [P6] [spend caps](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps);
[P7] [data governance](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance); [P8] [Firestore](https://cloud.google.com/firestore/pricing), Iowa;
[P9] [E2](https://cloud.google.com/products/compute/pricing/general-purpose), Iowa, $0.016752855/h and $0.06701142/h, 730 h;
[P10] [Memorystore](https://cloud.google.com/memorystore/docs/redis/pricing), Iowa Basic M1, $0.049/GiB-h;
[P11] [Cloud Run](https://cloud.google.com/run/pricing), instance-based, $0.000018/vCPU-s, $0.000002/GiB-s;
[P12] [Logging](https://cloud.google.com/stackdriver/pricing); [P13] [network](https://cloud.google.com/vpc/network-pricing), Premium Tier, same-region Google services free;
[P14] [Service Specific Terms](https://cloud.google.com/terms/service-terms), §k; [P15] [grounding with Search](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/grounding/grounding-with-google-search).

## Data and population limits

The $70.5B floor is gone: the population is every common-equity listing
with a sector and a cap, **5,316 of the roster's 6,998 rows** (measured; 674
rows have no sector and 1,240 no cap, and preferreds, notes and warrants are
dropped by name). What bounds a search instead:

- **Freshness.** Prices are at most five minutes old in the session (the
  sweep) and the last regular close outside it; caps are a session late.
- **Per-symbol fields** cover listings over $10B only, stated with the count
  not checked; a query on them over smaller names is answered as bounded.
- **Exchange and analyst rating** are Nasdaq's own membership lists. Whether
  the rating list agrees with the per-symbol consensus column is to be
  checked before launch; if not, the filter uses the column, bounded.
- **NYSE yield is missing** (measured: of 40 rows, the 8 with a yield were all
  Nasdaq listings); fixed before launch, or stated with its withheld count.

## Failure behaviour and privacy

Shown above the results; the stale banner only if every price source is down.

| Case | Status | What the reader sees |
| --- | --- | --- |
| Vertex not configured here | 404 | The chips in place of the box |
| Empty or over 280 characters | 422 | A note naming the limit |
| Throttled | 429 | "Too many sentences from this address; try again in N minutes." |
| Daily ceiling or spend cap reached | 503 | "Sentences are not being read until …; the chips still work." |
| Vertex down, out of quota or denied | 502 | "The sentence reader is unavailable (Vertex AI: …)." Try again resends |
| No answer in 8 s, or fails validation | 502 | The same notice; nothing is cached |
| Partly readable | 200 | Pills, the unread clause and its reason, Rephrase or Run without it |
| Nothing readable | 422 | "None of that can be screened", each clause with its reason |
| Nasdaq refusing (gate cool-down) or slow | 200 | Results from the last sweep, "prices as of 10:35 ET; Nasdaq is refusing requests" |
| Sweep incomplete (after a restart, or a batch failed) | 200 | Results, with "5,100 of 5,316 priced; 216 not checked" |
| No roster and no sweep at all | 502 | Nasdaq's own words; the stale banner, as for any feed failure |

**Privacy:** only the sentence leaves, to Vertex in the US, disclosed (a
theme also to Google Search, which keeps queries up to three days); logs hold
length and hash; the last eight sit in the browser or the account record.

## Rollout

1. **Whole-market search, no AI**: the search endpoint over the roster, the
   lists and the sweep; the chips moved onto it; server paging and counts;
   the query in the URL; NYSE yield settled. Worth having on its own.
2. **Per-symbol fields over $10B**: the warmer widened, bounds disclosed.
3. **Google Cloud, dark**: Vertex enabled, the role, spend cap, budget, quota
   and alerts in place; the forty scored on three tiers and one chosen.
4. **The feature**: Ask box, pills, Partly readable and the phone layout.
5. **Recent screens** in the account store; then **themes**, signed in.

## Decisions for the owner

1. **Model: Gemini 3.5 Flash-Lite**, or 3.1 Flash-Lite if it scores the same
   (29% cheaper); 3.5 Flash if both misread, at about 4×.
2. **Population: the whole market**, 5,316 listings, priced by a five-minute
   sweep (~21,300 Nasdaq requests a trading day, flat); per-symbol fields
   over $10B (914 names). Alternatives: a one-minute sweep (5×, near the gate's limit), or
   per-symbol fields over $2B (2,000 names, ~2.2× the warmer).
3. **Thresholds:** a lot 3%, mega $500B, large $200B, cheap P/E under 15,
   high yield 4%, oversold 30, overbought 70, high IV rank 80.
4. **Signal is the screener's column**, not Signal Read, labelled "Signal";
   it needs RSI and consensus, so it is bounded like them.
5. **Dates: refuse other sessions in v1**, naming the date.
6. **The reader's text:** to Vertex in `us`, disclosed (or global, 9% less);
   last eight kept signed in, or browser only; ask Google for zero retention?
7. **Spend:** $3 a day, a $100 monthly Vertex spend cap in the existing
   project, budget alerts, and who receives them.
8. **The boards change:** paged results with a total; the phone's figure
   column follows the sort; size chips for the whole market; 44px targets.
9. **At 1M a day**, Cloud Run with Memorystore: an app-wide decision.
10. **No on-demand per-symbol reads in v1** (≤40 smaller names, ~200 reads):
    the one path where Nasdaq load would grow with searches.
11. **Themes: v1's last phase**, Google's answer in its own panel, never
    merged or cached; 5 a day per account, $10 a day. v2 if 12 is no.
12. **Sign-in for themes**, the first feature needing an account; signed
    out, off (or 1 a day per address).

## Out of scope

New data (revenue, history, market-wide insider activity); chat; Signal Read
across the market; saved screens; ETFs and funds; committed-use discounts.
