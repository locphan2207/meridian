# Screener AI search on Google Cloud

Status: **proposed** (4 November 2026), for issue #125. Not built. What runs
where on Google Cloud, and what it costs as traffic grows. It replaces the
version that used Claude over Anthropic's API; behaviour and measured limits
are unchanged. Prices are Google's, read 4 November 2026 and cited [P1]–[P13];
anything computed from them is an **estimate**. The implementation companion
predates this page and defers to it on the model, authentication and cost.

## In plain language

A reader types what they want: "stocks bigger than $20B that are up a lot
today". Our server sends that sentence, and nothing else, to Gemini on
Vertex AI, which answers with labels in a fixed shape, not prose: market cap
over $20B, a move that is "big", and "today". Our server checks every part of
that answer, turns the vague words into thresholds we chose ("a lot" is 3%),
works out from the market's own status which session "today" means, and
sends back filters. The browser runs them over the screener's rows exactly as
it runs the chips now. The reader sees the filters before the table and can
edit or remove any; anything that cannot become a filter is shown as unread,
with a reason. The model never sees a price, a date or a row, and nothing it
writes appears on screen. What runs is the filters, never the sentence, so a
link or a reload repeats the screen without calling the model.

**Recommendation:** Gemini 3.5 Flash-Lite in Vertex AI's `us` multi-region,
via the VM's service account: **$0.002 a call, $45 a month at 1,000 searches
a day**, ~$44,700 at a million, nearly all model (estimates; levers below).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Ask[Ask box, pills, filter editor]
    Engine[Screener filter engine]
  end
  subgraph GCP["Google Cloud project, us-central1"]
    subgraph VM["Compute Engine VM (today's app)"]
      Parse[Parse service]
      PCache[(Parse cache, in memory)]
      Facts[Session facts]
      Warmer[Column warmer]
    end
    Vertex[Vertex AI: Gemini 3.5 Flash-Lite, us multi-region]
    FS[(Firestore: account records, recent screens)]
    Ops[Cloud Logging and Monitoring]
    Bill[Budget alerts and Vertex spend cap]
  end
  Nasdaq[Nasdaq and Cboe]

  Ask -- sentence --> Parse
  Parse <--> PCache
  Parse -- sentence only, service account --> Vertex
  Facts --> Parse
  Parse -- filters --> Ask
  Ask --> Engine
  Parse -- recent screens --> FS
  Parse -- length, hash --> Ops
  Vertex -. spend .-> Bill
  Warmer -- hourly, paced --> Nasdaq
  Facts --> Nasdaq
```

**Compute Engine VM, unchanged.** The parse service is one more endpoint on
the one e2-small VM, which exists because the app must be one long-lived
process holding a shared cache, as the parse cache and the warmer need too.
Cloud Run returns only when readers need more than one process.

**Vertex AI, Gemini.** One call per uncached sentence, with a fixed system
instruction and a response schema, so the answer is JSON in our shape or an
error; no tools, minimal thinking. The `us` multi-region keeps processing in
the United States, at 10% over global. (Google's pages now call Vertex AI
"Gemini Enterprise Agent Platform" [P6]; the API is unchanged.)

| Gemini tier (Vertex, `us`) | In / out per 1M tokens [P1] | Per call (est.) | Note |
| --- | --- | --- | --- |
| 3.5 Flash-Lite, GA 21 Jul 2026 | $0.33 / $2.75 | $0.0021 | **Recommended**: newest, supported to Jul 2027+ [P2] |
| 3.1 Flash-Lite, GA 7 May 2026 | $0.275 / $1.65 | $0.0015 | Cheapest; ships if it scores the same [P3] |
| 3.5 Flash, GA 19 May 2026 | $1.65 / $9.90 | $0.0089 | Fallback if both Lite tiers misread |

All support structured output [P2][P3]. Google publishes no latency figures,
so p50 1.5 s, p95 3 s, 8 s timeout are targets to measure. The forty recorded
examples decide: the cheapest tier that gets all forty right ships.

**Authentication: the VM's service account**, which already reaches
Firestore and Identity Platform with no key file. It gains the Vertex AI User
role and uses short-lived tokens from the metadata server, replacing the
Anthropic key the earlier design kept in VM metadata: nothing to leak or
rotate, and removing the role switches the feature off.

**Firestore and the parse cache.** The account store keeps a signed-in
reader's last eight sentences beside the watchlist; signed out, the browser
does. The parse cache is in the VM's memory, apart from market data, seven
days and 1,000 entries; Memorystore only with more than one process.

**Cost and abuse controls**, in the order a request meets them: a 280
character cap; the parse cache; a per-address throttle (20 misses per 10
minutes, 150 a day), since the endpoint needs no sign-in; a daily ceiling on
estimated model spend, after which sentences pause until 00:00 UTC; a Vertex
requests-per-minute quota on the project, as a brake on a loop; an
alerts-only budget, which emails at 50%, 80% and 100% but stops nothing [P5];
and a **spend cap budget**, which does: Vertex AI is one of four services
Cloud Billing pauses when a monthly cap is reached [P6]. It replaces the
earlier design's Console workspace limit as the outer bound.

**Observability.** One Cloud Logging line per parse: the sentence's length
and hash, cache hit, tier, tokens, latency and outcome, never the sentence or
the answer; Vertex's request-response logging stays off, its default [P7].
Cloud Monitoring alerts on miss rate, p95 latency, errors and the ceiling.

**Not needed:** Secret Manager (no key); Cloud Run, a load balancer or
Memorystore before 1M a day; API Gateway or Cloud Armor (the throttle and
caps bound abuse); RAG, Pub/Sub, BigQuery or Cloud Functions.

## From sentence to search

One example: "Stocks bigger than $20B that dropped a lot last Friday and
insiders are buying", typed on Saturday 31 October 2026.

**1. What we send.** A fixed system instruction: the role (label a request,
never answer it); the columns and units (market cap in dollars, Chg %, P/E,
yield, RSI, IV rank, consensus, sector, Signal); the eight vague-word labels;
the time rules (name the reference, never compute a date); the unread
reasons; the current sectors; a few worked examples. The sentence is the only
user content; the schema goes in as structured output (`responseMimeType:
application/json` plus a `responseSchema`), thinking minimal. Gemini gets no
date, price or row.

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
market-status facts: that Saturday the screener holds Friday 30 October, so
"last Friday" stands; typed the next Wednesday it is not the held session,
and the clause is unread, naming 30 October. With no sort asked, the sort is
the move, largest first. The endpoint answers:

```json
{
  "session": { "date": "2026-10-30", "state": "closed" },
  "filters": [
    { "field": "marketCap", "op": ">", "value": 20000000000,
      "from": "bigger than $20B", "passesAll": true },
    { "field": "changePct", "op": "<=", "value": -3,
      "from": "dropped a lot last Friday" }
  ],
  "sort": { "field": "changePct", "dir": "asc" },
  "unread": [ { "from": "insiders are buying", "reason": "insiders" } ]
}
```

Our copy writes the pills and explanation from this ("every name here is
over $70B"; "insider buying is not screened across the market").

**5. How that becomes the search.** Running it calls no API. The screener
already loads its rows from the universe endpoint (`GET /api/universe`:
price, move, cap, sector, volume for the 250 largest) and P/E, yield, RSI, IV
rank and consensus from the rows endpoint (`GET /api/rows`, 40 symbols a
request). The browser filters those rows with the chips' engine (AND), then
sorts, unknown values last. This example needs universe fields only. What
changes: the chips are four fixed groups today and only the top 40 rows get
columns, so a filter on a per-symbol column loads it for every candidate
(warm on the server), rows without a value withheld and counted; and the URL,
which records no filters today, will hold them, so a reload or a shared link
reruns the screen without Gemini.

**6. Where it can fail** (the failure table): Gemini errors or passes 8 s, a
502 with the sentence kept; JSON off-schema or nothing valid, the same 502,
uncached; some clauses unread, a 200 waiting for Run without it or Rephrase.

## Why Gemini on Vertex AI

The owner asked for Google Cloud, and Gemini on Vertex fits the project as it
is: one project, one bill, one service account, a spend cap that pauses it,
and the same terms as Firestore. Short extraction into a fixed schema is what
the Flash-Lite tier is for. *Alternative:* Claude Haiku, on Vertex or on
Anthropic's API. Price does not decide it; on Vertex it adds a partner
model's second set of terms for no gain on a task this small, and Anthropic's
API brings back a stored key and a second bill. It stays the fallback if no
Gemini tier passes the forty.

**Data handling.** Google does not use prompts or answers to train or tune
models without permission (the Service Specific Terms' training restriction)
[P7]. It may log prompts for abuse monitoring; zero retention means asking
for that and caching to be turned off [P7]. In `us` the sentence is processed
in the United States [P2]; cache data lasts at most 24 hours [P7].

## Cost as it scales

Monthly, 30.4 days. Assumptions (estimates): ~3,000 input tokens a call (a
~2,900-token instruction and schema plus the sentence) and ~400 output (the
earlier 120–600 range); 30% of searches answered by the parse cache at every
tier, conservative where chips and examples repeat; 5 searches per reader a
day; 25% of searches signed in, one Firestore write each; a 500-byte log line
and a 2 KB response per search.

| Monthly (estimate) | 1k / day | 10k / day | 100k / day | 1M / day |
| --- | --- | --- | --- | --- |
| Gemini 3.5 Flash-Lite, 70% of searches [P1] | $45 | $445 | $4,448 | $44,475 |
| Saved by the parse cache (already netted) | $19 | $191 | $1,906 | $19,061 |
| Firestore writes, $0.09 per 100k [P8] | <$0.01 | $0.07 | $0.68 | $6.84 |
| Compute beyond today's VM, ~$17 [P9][P10][P11] | $0 | $0 | +$37 | +$208 |
| Cloud Logging, $0.50/GiB over 50 GiB free [P12] | $0 | $0 | $0 | $0–7 |
| Egress, $0.12/GiB after 1 GiB free [P13] | $0 | $0 | $0.56 | $6.67 |
| **Total added** | **≈ $45** | **≈ $445** | **≈ $4,490** | **≈ $44,700** |

**Compute grows with readers, not search.** Today's ~$17 VM is the e2-small
at $12.23 for 730 h [P9] plus its disk and address (~$4.45, deploy guide).
100k searches a day is ~20,000 readers, 1M ~200,000, and a parse mostly waits
on Vertex. At 100k, resize to e2-standard-2, $48.92 against $12.23 [P9]. At
1M, several processes need a shared cache: Memorystore Basic 2 GiB, ~$72
[P10], and Cloud Run, three always-on 1 vCPU / 1 GiB instances, ~$153 after
its free tier [P11], replacing the VM: an app change, not this feature.

**Levers on the model line:** Gemini 3.1 Flash-Lite, −29%; the global
endpoint, −9%, giving up US-only processing; a higher parse-cache hit rate.
Implicit caching bills a repeated prefix at a tenth of the input price, but
only above 4,096 tokens on Gemini 3 [P4], so our instruction gets none as
sized; padding past the floor is to be measured, not assumed. Batch and Flex
prices do not apply, since the reader is waiting.

**Nasdaq does not scale with search.** The parse service fetches no market
data; its session facts come from the overview the map keeps warm. What loads
Nasdaq is the hourly column warmer, ~510 requests an hour, 1.4% of the gate's
rate, the same at a thousand searches or a million. At 1M, per-process caches
would multiply that, which is why Memorystore comes first. **Daily ceiling:**
$3 is ~1,400 calls, room for 1,000 searches a day, raised with traffic.

Sources, all read 4 November 2026: [P1] [Vertex AI pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing),
non-global, promotions ignored; [P2](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite)
and [P3](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-1-flash-lite) model pages;
[P4] [context caching](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/context-cache/context-cache-overview);
[P5] [budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets); [P6] [spend caps](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps);
[P7] [data governance](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance); [P8] [Firestore](https://cloud.google.com/firestore/pricing), Iowa;
[P9] [E2](https://cloud.google.com/products/compute/pricing/general-purpose), Iowa, $0.016752855/h and $0.06701142/h, 730 h;
[P10] [Memorystore](https://cloud.google.com/memorystore/docs/redis/pricing), Iowa Basic M1, $0.049/GiB-h;
[P11] [Cloud Run](https://cloud.google.com/run/pricing), instance-based, $0.000018/vCPU-s, $0.000002/GiB-s;
[P12] [Logging](https://cloud.google.com/stackdriver/pricing); [P13] [network](https://cloud.google.com/vpc/network-pricing), Premium Tier, same-region Google services free.

## Data and population limits (measured, unchanged)

**The $70.5B floor:** the 250 names run from $4.94T to $70.5B, so "over $20B"
matches every row; the Ask box names the population and the size chips split
it. **NYSE yield is missing:** of 40 rows, the 8 with a yield were all Nasdaq
listings; fixed before launch, or the filter states its withheld count. **Chg %
outside the session** is the move since the last close; rows gain the last
session's move from the map's join first.

## Failure behaviour and privacy

Shown under the box, never as the stale banner; the filter editor works.

| Case | Status | What the reader sees |
| --- | --- | --- |
| Vertex not configured here | 404 | The filter editor in place of the box |
| Empty or over 280 characters | 422 | A note naming the limit |
| Throttled | 429 | "Too many sentences from this address; try again in N minutes." |
| Daily ceiling or spend cap reached | 503 | "Sentences are not being read until …; the filters still work." |
| Vertex down, out of quota or denied | 502 | "The sentence reader is unavailable (Vertex AI: …)." Try again resends |
| No answer in 8 s, or fails validation | 502 | The same notice; nothing is cached |
| Partly readable | 200 | Pills, the unread clause and its reason, Rephrase or Run without it |
| Nothing readable | 422 | "None of that can be screened", each clause with its reason |

**Leaves our server:** the sentence alone, to Vertex in the US, disclosed.
**Logged:** length and hash only. **Stored:** the parse cache, a week in
memory; the last eight in the browser or account record, erased with it.

## Rollout

1. **The screener, generalised**: filters on any column, shareable screens,
   the last session's move, NYSE yield settled; every column warm for 250.
2. **Google Cloud, dark**: Vertex enabled, the role, spend cap, budget, quota
   and alerts in place; the forty scored on three tiers and one chosen.
3. **The feature**: Ask box, pills, Partly readable and the phone layout.
4. **Recent screens** in the account store.

## Decisions for the owner

1. **Model: Gemini 3.5 Flash-Lite**, or 3.1 Flash-Lite if it scores the same
   (29% cheaper); 3.5 Flash if both misread, at about 4×.
2. **Population: the 250 largest ($70.5B up) for v1**, or 1,000 names at four
   times the quote traffic.
3. **Thresholds:** a lot 3%, mega $500B, large $200B, cheap P/E under 15,
   high yield 4%, oversold 30, overbought 70, high IV rank 80.
4. **Signal is the screener's column**, not Signal Read, labelled "Signal".
5. **Dates: refuse other sessions in v1**, naming the date.
6. **The reader's text:** to Vertex in `us`, disclosed (or global, 9% less);
   last eight kept signed in, or browser only; ask Google for zero retention?
7. **Spend:** $3 a day, a $100 monthly Vertex spend cap in the existing
   project, budget alerts, and who receives them.
8. **The boards change in four places:** the phone's figure column follows
   the sort; the size chips and the "over $20B" example; 44px touch targets;
   the Ask hint names the population.
9. **At 1M a day**, Cloud Run with Memorystore: a decision about the whole
   app, not this feature.

## Out of scope

New data sources (revenue, multi-day history, market-wide insider activity);
chat or follow-ups; Signal Read across the population; named, saved screens;
moves from the 5D intraday store; committed-use discounts or Provisioned
Throughput until traffic is known.
