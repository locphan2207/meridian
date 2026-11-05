# Screener AI search: system design

Status: **proposed** (4 November 2026), for issue #125 and the four boards
linked from it (Ask, Results, Partly readable, Phone). Not built. Figures
marked **measured** were taken that day, 04:40–05:00 UTC, market closed,
against the live upstreams; **estimates** say so. Implementers: wire shapes,
modules, validation rules and the PR plan are in the
[implementation companion](ai-screener-implementation.md); this document wins
where they disagree.

## In plain language

A reader types what they want: "stocks bigger than $20B that are up a lot
today". Our server sends that sentence, and nothing else, to a small Claude
model. The model answers with structured filters, not prose: market cap over
$20B, a move that is "big", and "today". Our own code checks every part of
that answer, turns the vague words into thresholds we chose ("a lot" is 3%),
works out from the market's own status which session "today" means, and sends
the filters back. The browser runs them over the screener's rows exactly as it
runs the chips now. The reader sees the filters before the table and can edit
or remove any of them. Anything in the sentence that cannot become a filter is
shown as unread, with a reason. Nothing is dropped silently.

The model never sees a price, a date or a row. It cannot decide the calendar,
invent a column or write a word that appears on screen.

Recommended model: **Claude Haiku 5.5**, estimated at **$0.0002–0.0006 a
search** and **$4–13 a month at 1,000 searches a day**. With no API key the
screener still works, with filters built by hand. Two things the boards
assume are not true today (measured): the population starts at **$70.5B**, and
**yield is missing for NYSE listings** (see "Data and population limits").

## Goals and non-goals

**Goals.** A sentence becomes a screen the reader sees, checks and edits
before it runs. What runs is filters, never the sentence, so a link, a reload
or the back button repeats it without the model. Every number and date behind
a filter is the product's reviewed choice. The screener keeps working with no
key, a spent budget or a model that is down. A search costs a fraction of a
cent, and a bad day has a fixed ceiling.

**Non-goals.** No chat: one sentence, one screen, no follow-up. No new market
data: revenue, insider activity across the market and multi-day moves are
answered with an unread clause. No model-written text on screen. No change to
the table, except that on a phone the figure column follows the sort.

## The system at a glance

```mermaid
flowchart LR
  subgraph Browser
    Ask[Ask box and filter editor]
    Engine[Screener filter engine]
    URL[(URL: the filters)]
    Local[(Recent screens, signed out)]
  end
  subgraph Server
    Parse[Parse service]
    PCache[(Parse cache)]
    Facts[Session and calendar facts]
    Warmer[Column warmer]
    Market[Screener market data]
    Accounts[(Account store: recent screens)]
  end
  Model[Claude Haiku 5.5]
  Nasdaq[Nasdaq and Cboe]

  Ask -- sentence --> Parse
  Parse -- sentence only --> Model
  Model -- notions and time words --> Parse
  Parse <--> PCache
  Facts --> Parse
  Parse -- resolved filters --> Ask
  Ask --> Engine
  Engine <--> URL
  Market -- rows and columns --> Engine
  Warmer -- hourly --> Market
  Market --> Nasdaq
  Facts --> Nasdaq
  Ask <--> Local
  Ask <--> Accounts
```

**The browser screener.** The box, the pills and the table. It runs filters
over rows it already has, keeps the screen in the URL, and offers a filter
editor that never touches the model. It must never treat the sentence as the
screen; the sentence is a record of what was typed.

**The parse service.** One endpoint that turns a sentence into filters:
length cap, throttle, spend ceiling, parse cache, the model call, validation
of the answer as untrusted input, and resolution against current facts. It
fetches no market data and returns no rows. It must never pass the model
anything but the sentence, nor put the model's words on screen.

**The language model.** Claude Haiku 5.5 with a fixed instruction and a
fixed answer schema: which columns, which vague-word labels, which time
references, which unread reasons. It labels; it does not decide. It has no
tools and sees no data.

**Session and calendar facts.** The market's current session and the last
closed one, from the overview the map already keeps warm, plus the exchange's
date. They decide what "today" and "last Friday" mean. Nothing new is fetched.

**The screener's market data.** The 250 rows the screener already loads and
their per-symbol columns (P/E, yield, RSI, IV rank, consensus). It gains one
figure: the last session's move, outside the regular session.

**The column warmer.** An hourly job that keeps all 250 names' columns in the
server's cache, paced so it never queues in front of readers. It stores
nothing.

**The stores.** The parse cache is in memory, apart from the market-data cache
so a flood of unique sentences cannot evict quotes. Recent screens live with
the watchlist: the browser signed out, the account store signed in.

## The request flow

1. **The page loads the screener as today**, so the rows are usually in the
   browser before a sentence is sent and the wait is only the reading.
2. **The reader submits a sentence.** The button reads "Reading…" and the
   filter row shows skeleton pills. Nothing new animates.
3. **Cheap checks first**: non-empty, at most 280 characters. Then the cache:
   a sentence seen in the last week (ignoring case, spacing and trailing
   punctuation) skips the model and costs nothing against the throttle.
4. **On a miss, throttle and ceiling are checked** and the sentence alone
   goes to the model, which answers in labels, each quoting its words: "cap
   over $20B, from 'bigger than $20B'"; "move big, up, from 'up a lot'";
   "when: current, from 'today'".
5. **Validation.** Each quoted span must be words the reader typed; each
   column and sector must exist; each number finite, plausible and in the
   right unit (a $20 market cap is rejected, not converted). A failing filter
   becomes an unread clause; nothing valid at all is a failure, not cached.
6. **Resolution.** Vague words become numbers from one product table; time
   words become a session from the facts. "Today" while closed is the last
   session, and the explanation says so.
7. **The answer is filters**, a sort, the unread clauses and the facts used.
   Our copy writes the explanation from them, so it cannot disagree.
8. **The browser applies them** with the chips' engine, writes the URL and
   shows the table — or, if anything was unread, waits for "Run without it"
   or "Rephrase".
9. **Editing a pill or reopening the link** changes or reruns the filters,
   without the model.

**Why the model never sees a date, a price or a row.** Its answer then
depends on the sentence alone, so "up a lot today" reads the same on any day.
That makes the answer cacheable on the sentence, keeps every calendar mistake
out of the model's reach, and leaves a crafted sentence nothing to steer: no
tools, no data, and an output that is checked against the reader's own words.
The worst a prompt injection can do is produce a strange screen for the person
who typed it.

## Key decisions and trade-offs

### Which model: Claude Haiku 5.5

Short closed-vocabulary extraction — one sentence in, a few hundred tokens of
schema-constrained output over ten columns, eight vague-word labels and nine
unread reasons — where latency is visible. Sonnet 5.5 costs 15–20× more for
headroom the task should not need; Opus has no case. Measurement decides: the
forty recorded examples are scored on Haiku and Sonnet, and Haiku ships if it
gets every one right after validation. It is called over plain HTTP through
the same per-host gate as every upstream, not a vendor SDK, whose own retries
and timeouts would sit outside our bounds.

### The model labels; the server decides the numbers

*Alternative: let the model return thresholds and dates directly.* It lost
because the same words would get different numbers on different days — 2.5%
one day, 4% the next — which is the failure "reject, don't default" exists to
prevent, and a model told the date is a model that can get the date wrong. Our
table of thresholds is reviewed and tested. The eight: "a lot" 3%, mega cap
$500B, large cap $200B, cheap P/E under 15, high yield 4%, oversold RSI under
30, overbought over 70, high IV rank 80. All but "large" come from the boards
or the current code (owner decision 3).

### No key means the screener still works

*Alternatives: refuse to start (the accounts stance), or a dead box.* Nothing
a reader owns is lost without a key, and a dead box is a lie on screen. So the
server logs one line at startup, and the Ask board opens the filter editor
instead, chips setting filters directly, with a caption saying this server
does not read sentences. A fresh clone and the tests need no key. The filters
are the screener; the sentence is a faster way to write them.

### The server parses, the browser filters, the URL carries filters

*Alternative: the server runs the screen and returns rows.* Every reload and
share would be a paid call, the screen's meaning would sit in a sentence that
may read differently tomorrow, and the browser's filter engine would be
duplicated. So the URL holds the filters, with the sentence as display text: a
shared link runs what the sender saw, and an unreadable filter in a link is
rejected with a message, never trimmed. The parse call is a POST, keeping the
sentence out of access logs, and is never edge-cached, since it depends on the
session.

### Per-symbol columns kept warm, not loaded on demand

"P/E under 15" needs P/E for all 250 names; today only the 40 on screen load.
Cold, that is about 2,000 Nasdaq requests, roughly 200 s through the shared
gate (measured: a cold batch of 40 took 31.6 s), queued ahead of every
reader's quotes, and every release starts cold. *Alternative: load on demand.*
It lost because the first such sentence after a restart would stall the
server for three minutes. Instead an hourly warmer keeps all 250 warm, two
names at a time so at most about 1.6 s of work queues ahead of a reader;
steady state is about 510 Nasdaq requests an hour (estimate), 1.4% of the
gate's rate. While columns are still landing the headline counts what is
known ("9 names match so far, among the 120 of 250 with a P/E loaded"); once
settled, rows with no value are withheld and counted ("19 of the 250 have no
P/E"), never listed as if they passed.

### Refuse past dates in v1

One session's move is held: the current one, or the last while closed. "Last
Friday" runs when Friday is that session, and is otherwise unread with the
date and the held session named; "this week" and "after hours" are always
unread. A holiday needs no calendar: it resolves to a date that is not the
held session. *Alternatives:* the 5D intraday store lost — a different
population and the last print rather than the official close, so its moves
would disagree with the map's. The daily closes already read per name would
make past and multi-day moves cheap once warm; that is v2, out because the
issue puts multi-day history out (owner decision 5).

### Recent screens stored like the watchlist

The last eight sentences, text only, deduplicated: the browser signed out,
the account store signed in, merged on first sign-in. They are one person's
private data, and the account store is the only place for that. A recent
screen re-reads through the cache, so "today" means today; a failed write
fails quietly. *Alternative: browser-only even signed in*, keeping sentences
off our server but not following the reader across devices (owner decision 6).

### The first keyed upstream

Every market upstream is keyless; this one costs money, can be revoked or
exhausted, and receives the reader's text. So the controls are a budget, its
failures have their own wording and never raise the stale banner, the page
discloses the sentence goes to Anthropic, and the setup guide marks it
optional. The key sits in VM metadata beside Stripe's, in a dedicated Console
workspace with its own monthly limit, and moves to a secret manager with
Stripe's.

## Data and population limits

**The $70.5B floor (measured).** The screener's 250 names run from $4.94T down
to $70.5B, median $125B. "Over $20B", the issue's own example, matches every
row; "under $10B" matches none. For v1 the Ask box says it reads "the 250
largest US listings, $70B and up", a size filter every row passes says so in
the explanation, and the size chips change to ones that split this population
(over $500B, $100–200B, under $100B). The fix is a larger population, up to
1,000 names: about four times the batch-quote traffic and a thirteen-minute
cold warm (owner decision 2).

**NYSE yield (measured).** In a batch of 40 rows, 8 had a yield and all 8 were
Nasdaq-listed; MS, CAT, IBM, MCD, ABT, GS and WFC had none. A yield filter
would quietly mean "Nasdaq-listed and yielding over 4%". Before launch we
either find a read that answers for both exchanges (the dividends read already
made per row is the first candidate, unconfirmed) or ship the yield filter
with its withheld count stated.

**Chg % outside the session.** While closed, the screener's move is exactly
the last session's (measured: all 183 screener names in the S&P 500 matched
the map's last-session figure). Before the open and after the close it is the
move since the last close, which is not the session's: NVDA showed +2.25%
after hours on a day it closed −0.29%. So screener rows gain the last
session's move outside the session, from the same join the map already uses —
one authority, not a second answer. Until then, "today" before the open would
screen on the wrong number.

**Signal is the screener's column**, a three-input rule, not Signal Read's
eleven checks, which are not proposed for 250 names; the pill says "Signal"
(owner decision 4).

## Cost, abuse and latency

The endpoint needs no sign-in, because nothing else in the screener does.

| Control or figure | Value |
| --- | --- |
| Length cap | 280 characters (longest on the boards: 66) |
| Parse cache | identical sentences for 7 days, in its own store capped at 1,000 entries; single-flight |
| Throttle, per address, misses only | 20 per 10 minutes, 150 a day |
| Daily spend ceiling | $2, then sentences pause until 00:00 UTC; filters keep working |
| Outer bound | the Console workspace's monthly limit |
| Cost per search (estimate) | $0.0002–0.0006 on Haiku 5.5; $0.003–0.012 on Sonnet 5.5 |
| Per month at 1,000 searches a day (estimate) | $4–13 on Haiku; $63–252 on Sonnet |
| Most a runaway day costs | $2 (at least 3,300 calls at the worst per-call price) |
| Latency, cache hit | p50 under 100 ms (target) |
| Latency, miss | p50 ≤ 1.5 s, p95 ≤ 3 s, hard timeout 8 s (targets) |

How: ~2,800 cached instruction tokens, ≤70 in, 120–600 out, 30% cache hits
assumed. Latency is a target until the live check measures it; the first
lever is turning the model's thinking off.

## Failure behaviour

Shown under the box in the route's words, never as the stale banner: the
prices are fine. The filter editor works in every case.

| Case | Status | What the reader sees |
| --- | --- | --- |
| No key on this server | 404 | The filter editor in place of the box, with a caption saying sentences are not read here |
| Empty or over 280 characters | 422 | An inline note naming the limit |
| Rate limited | 429 | "Too many sentences from this address; try again in N minutes. The filters still work." |
| Daily ceiling reached | 503 | "Sentences are not being read until 00:00 UTC; the filters still work." |
| Model down, overloaded or rate-limiting our key | 502 | "The sentence reader is unavailable (Anthropic: …)." The sentence stays; Try again resends it |
| Timeout at 8 s | 502 | The same notice, saying it did not answer in 8 s |
| Answer fails validation entirely | 502 | The same notice; the answer is not cached, so a retry asks again |
| Partly readable | 200 | The pills, the unread clause dashed with its reason, and Rephrase or Run without it; the table waits for the choice |
| Nothing readable | 422 | "None of that can be screened", each clause with its reason, and Rephrase |

Partly readable is a 200 because part is a valid screen; the page waits for
the reader. Nothing readable is a 422, not a 404: the sentence was understood
well enough to say why it cannot be screened.

## Privacy

- **Leaves our server:** the trimmed sentence, to Anthropic, and nothing
  else — no address, account, price or date. A line under the box says so.
- **Logged:** the sentence's length and a hash, never its text.
- **Stored:** the parse cache, in memory, up to a week, gone on restart; the
  last eight sentences in the browser or, signed in, the account record,
  erased with the account (browser-only if the owner prefers).
- **Never in the browser:** the key or the model's raw answer.

## How we'll know it works

- **About forty recorded examples**: every example in the issue and on the
  boards, every chip and card, each unread reason, each vague word both ways,
  each time word on a weekday, weekend, pre-market, post-market and holiday,
  and hostile cases (a span the reader never typed, a cap in billions, an
  unknown sector, an empty answer). Each pairs the model's recorded answer
  with the screen expected after validation and resolution.
- **No live model calls in CI.** Unit tests run the recordings through the
  real validator and resolver, and cover the filter engine, the URL and the
  parse service's controls with no network.
- **Recording is manual.** A script runs the forty against the live model and
  a person accepts each change; run on Haiku and Sonnet, it is the evaluation
  behind the model choice. About $0.02 a run (estimate).
- **An opt-in live check**, only with a key: five fixed sentences, checked
  against their recordings, with p50 and p95 printed. About $0.003 a run.
- **The UI check** renders every state from recordings, including at 390px.

## Rollout in phases

1. **The screener, generalised.** Filters on any column, the chips mapped
   onto them with no visible change; alongside, in parallel, the last
   session's move outside the session and NYSE yield fixed or disclosed. Each
   is worth having without AI search.
2. **Every column, every name; shareable screens.** The warmer makes column
   filters and sorts work across all 250 with the withheld count stated, and
   the URL carries the screen. After phase 1, in parallel with phase 3.
3. **The parse service, dark.** The thresholds, date resolution, validation,
   the evaluation set, then the endpoint and its controls, unused by the page.
   The model choice is confirmed here.
4. **The feature.** The Ask board, pills and editor, Partly readable, the
   phone layout, the no-key mode. Needs 1–3; can be built against the
   recordings while 3 is in review.
5. **Recent screens.** Browser, then the account store; the server half can
   run beside phases 3 and 4.

## Decisions for the owner

Each has a recommendation, and the rest of this document assumes it.

1. **Model: Haiku 5.5**, confirmed by the evaluation; Sonnet 5.5 if it
   misreads, at 15–20× the cost.
2. **Population: the 250 largest ($70.5B up) for v1**, floor stated, size
   chips changed; or 1,000 names at four times the quote traffic.
3. **Thresholds**: a lot 3%, mega $500B, large **$200B**, cheap P/E under
   15, high yield 4%, oversold 30, overbought 70, high IV rank 80. Only
   "large" is new.
4. **Signal is the screener's column, not Signal Read**, labelled "Signal".
5. **Dates: refuse other sessions in v1**, naming the date; past and
   multi-session moves from the daily closes are a cheap follow-up.
6. **The reader's text**: sent to Anthropic with a disclosure; length and
   hash logged; last eight kept in the account store signed in, or browser
   only if sentences should never rest on our server.
7. **Spend: $2 a day** plus a monthly limit in a dedicated Console
   workspace; and who holds that Console account.
8. **The boards change in four places**: the phone's figure column follows
   the sort; the size chips and the "over $20B" example change to split this
   population; the Partly readable buttons and the pill remove targets reach
   44px; the Ask hint names the population.

## Out of scope

- **New data sources**: revenue, multi-day history, insider activity across
  the market (from the issue).
- **Any chat or follow-up conversation** (from the issue).
- **Signal Read across the population.**
- **Named, saved screens.** Only recent sentences are kept.
- **Moves from the 5D intraday store**, which is the wrong close for this
  purpose.
