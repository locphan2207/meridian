# Alerts and the bell: a declined design

Single-tier note (2026-10-31): every "Pro", "free" and "upgrade" below is a proposal
for a paid tier that does not exist. Meridian has one tier, free to everyone, and
no monetization plan yet; read the tiers as design history.

Status: **Declined by the owner, 31 October 2026 — not built.** Written 29
October and revised 30 October (email in v1, a Scaling section, and the
scaled architecture on Google Cloud), then declined because of what scaling it
would cost. It is kept as a record: the reasoning and the measurements are
what the next person who asks for alerts will need. Nothing under `src/` was
changed for it. The `Alert` button and the bell still go nowhere, and whether
to remove them is the owner's call (`design/README.md`, Open candidates).
Mockups of every surface, in all three states, are the private Artifact page
[Meridian Alerts Mockups](https://claude.ai/artifact/2v3sm5EDswjGDrzJjEixhp)
(private; the owner opens it and shares it from its Share menu).

## Why it was declined

The owner declined it because **alerts are the one feature in Meridian whose
cost grows with its users**. Everything else either costs the same for one
reader as for a thousand, because it is cached and shared, or stays inside a
free tier. Alerts don't, on three fronts, every figure from sections 7 and 11
below:

- **Email grows linearly with accounts.** It costs about **$20 a month** at
  1k accounts, **about $170** at 10k and **about $1,150** at 100k (Resend's
  own price list, 25 mails per account a month). The owner made email part of
  v1 because it is the one channel that reaches every phone, so this cost is
  not optional.
- **The free Nasdaq feed stops supporting one-minute checks early.** Above
  600 distinct symbols the evaluator has to rotate. That happens at around
  **1.5k–2k accounts** (modelled), after which "checked once a minute" is no
  longer true. The real ceiling is one egress address against Akamai, and
  the only honest way past it is a **licensed streaming feed** at
  **$1,750–4,500 a month**: Databento Plus with external distribution, up to
  Massive's business plan with a real-time expansion, before exchange fees.
- **The scaled Google Cloud architecture adds about $140–375 a month**
  before email (stage 2, at 10k to 100k accounts): Memorystore, always-on
  Cloud Run, Cloud NAT, Pub/Sub, Eventarc and Cloud Tasks.

At 100k accounts that comes to roughly **$1,525 a month before a feed**, and
**about $6,000 with one**, for a feature the pricing in section 8 gives free
accounts five of.

**What would reopen it:**

- **A licensed feed bought for another reason.** The terminal's own display
  licensing (`MONETIZATION.md`) is the likely one. With a feed already paid
  for, the largest line goes, the one-minute promise holds at any size, and
  the evaluator only swaps its `PriceSource`.
- **Revenue that covers it.** For example, Pro subscribers paying for email
  alerts, with the free tier limited to the bell and push. That is
  decision 3's option (c), which this design argued against for iPhone
  readers.
- **A narrower first version.** Signal Read alerts alone, delivered to the
  bell and push only. They run on daily bars, which `MONETIZATION.md` places
  in the licence-exempt tier, once a session, two names at a time. They need
  no feed, no per-minute evaluator and no email. That is the one part of this
  design whose cost does not grow with users in any of the three ways above.
- **Cheaper email.** A provider whose price at scale changes the first
  bullet: Amazon SES at about $0.10 per 1,000 would be about $250 a month at
  100k accounts, at the cost of a second cloud account.

Every figure below is marked as one of three kinds. **Measured** means a
live request made while writing this (two of them, both on 29 October 2026 at
21:26 UTC, after the close), or, for the index's memory, a Node 22 heap
measurement. Vendor prices are quoted from the vendors' own pages, linked
where used, as read on 30 October 2026. **Counted** means read off the code at `main` as it
stands (`1bab642`). **Modelled** means arithmetic on assumptions that are
stated beside it, because there are no users of a feature that does not exist.

## In plain language

The quote header has had an `Alert` button since the first prototype, and it
does nothing; the top bar has had a bell, and it opens nothing. This design
gives the button a destination and the bell an inbox.

You open a name, press **Alert**, and say what you want to hear about: the
price crossing a level, the day's move passing a percentage, the company's
earnings coming up or landing, or — on Pro — its **Signal Read changing
side**, which is the alert only Meridian can send. Our server checks every
alert once a minute while the market is open, whether or not your browser is,
using one Nasdaq request for every twenty names anyone has an alert on. When
one fires it lands in the bell, goes to your email, and appears as a
notification on any phone or desktop that allowed one. Every alert says **what price it fired on, at what time, from
which feed, and that the price is delayed**, and when we could not check — Nasdaq
refused us, the feed was down — the alert says so rather than going quiet.

Alerts need an account, because something has to remember them while your
browser is closed. Five are free; Pro holds a hundred and adds Signal Read
alerts. Email is in the first version because it is the one channel that
reaches every phone. On an iPhone, Web Push works only after you add
Meridian to your Home Screen. Email makes Resend the first third-party
credential beyond Google Cloud and Stripe, and the one cost here that grows
with every account.

---

## 1. Goal and non-goals

**Goal.** A reader can ask Meridian to tell them when something they would
otherwise have to keep checking has happened, and be told — with the browser
closed — in words that say exactly what was observed, when, and from where.

**Non-goals.**

- **No order path.** An alert is never a stop, a limit or a "buy when". The
  chain reads and does not trade (`design/option-chain-ticket.md`), and an
  alert that looked like an order would be the one kind of dishonesty the
  product is built to avoid. The alert's sentence says "traded at or above",
  never "triggered".
- **No extended-hours evaluation in v1.** Price conditions are checked against
  the regular session only (section 3). Extended-hours prices are a Pro
  feature with their own per-symbol feed, and the batch quote, outside the
  session, prices the after-hours print (measured, section 3). That is a later
  condition, not a silent one.
- **No indicator conditions** (RSI crosses 70, MACD crosses signal) in v1.
  Signal Read *is* those checks reduced to one sentence; an alert on the
  sentence is the product's answer, and eleven alerts on its parts is a
  charting platform's.
- **No intraday tick-level accuracy.** We sample a last sale once a minute.
  A move that crosses a level and comes back between two samples is not seen,
  and the design says so in the popover rather than implying otherwise
  (section 5).
- **No alerts for signed-out readers.** Section 7 says why.

## 2. What comparable products do

From the products' own help pages as recalled, not re-verified for this
document. **TradingView** is the reference for semantics: a condition
(crossing, crossing up/down, greater/less than, entering a channel, moving
up/down N% in a window) plus a *trigger* — "Only once", "Once per bar", "Once
per bar close", "Once per minute" — and an expiry, with the count of active
alerts capped by plan. **Robinhood** offers price and daily-%-move alerts that
fire once and must be re-enabled, delivered by push. **Yahoo Finance** offers
price-target and %-change alerts on a watchlisted name, push and email.
**finviz Elite** alerts on events rather than levels — new screener matches,
insider trades, SEC filings, news — by email, and that is what it charges for.
**Koyfin** alerts on price, % change and fundamental thresholds, by email and
in-app.

Two things are common to all of them and are taken: **one-shot is the default
for a level** (a level once reached has answered the question it was set to
ask), and **the alert count is the tier lever**. One thing none of them does is
say what they *could not* check; that is section 5, and it is the part that is
Meridian's.

## 3. Which conditions

### v1

| Condition | Plan | Evaluated | Fires on | Re-arms |
| --- | --- | --- | --- | --- |
| **Price crosses a level** (above / below) | Free | every minute, regular session | first sample at or past the level from the armed side | no — one-shot, re-arm by hand |
| **Session move** (up / down / either, ≥ N%) | Free | every minute, regular session | first sample with \|move vs previous close\| ≥ N | yes, next session (at most once a session) |
| **Earnings: upcoming** (N sessions before, 1–10) | Free | 07:30 ET, session days | the scheduled date entering the window | per scheduled date |
| **Earnings: reported** | Free | 07:30 and 16:45 ET | the calendar carrying an actual EPS for the print | per print |
| **Signal Read changes side** | Pro | 16:30 ET, once a session | the stance's sign changing on a read with no failed inputs | yes, every change |

Reasons, per row:

- **Price level.** The question every alert product answers first, and the
  one the button has been promising since the prototype. The *side* is decided
  by the server from the current price at creation (`basis`, section 8), not
  typed: a reader sets "$190" and the alert reads "at or above $190.00" because
  AAPL is at $187.42. A level equal to the current price is a `422`, not a
  guess at which way they meant (reject, don't default).
- **Session move.** The batch quote carries the move against the previous
  close (`pct`, `BatchQuote` in `sources/nasdaq.ts`), so it costs nothing
  beyond the price check. It re-arms each session because "tell me when NVDA
  moves 5% on a day" is a standing question; it fires at most once a session
  because a move wobbling on 5.0% is one event.
- **Earnings.** Meridian already reads the next scheduled report
  (`earningsDate`, with Zacks' `estimated` flag and the `bmo`/`amc` slot) and
  the per-day calendar (`calendarDay`, one request answering for every name
  that reports that day — counted). So "upcoming" and "reported" for every
  alerted name cost **one or two requests a run, independent of how many
  names or users** (section 4). An estimated date fires with the word
  "estimated" in its sentence.
- **Signal Read changes side** — the Meridian alert. It fires when the
  stance's sign changes (bearish or evenly split → bullish, and so on) — the
  `stepFor` step in `domain/theRead.ts` crossing zero — not when "tilt" becomes
  "lean", which is the read breathing. It is read **once a session, at 16:30
  ET**, because its slow inputs (daily bars, earnings, ownership) change at the
  close and its fast ones (the quote, the crowd) would flip a marginal read
  back and forth through the day: once-at-the-close *is* the hysteresis for
  this condition. And **a read with any failed input is not a basis for
  firing** (`partial` non-empty, `/api/read`'s own field): a failed ownership
  read turns two checks absent, which can move the step by one, and an alert
  must never fire on a change made by an outage. That evening's evaluation is
  recorded as "not read: ownership failed" instead (section 5).

### Deferred, and why

| Condition | Why not v1 | What it needs |
| --- | --- | --- |
| Discretionary insider buy (`isDiscretionary` in `domain/ownership.ts`) | One Nasdaq read per name per day, and Form 4s land up to two business days after the trade — the alert would be a day-late digest, which is what the Ownership tab already is | A daily 17:00 ET pass; Pro. **v2 candidate, cheap.** |
| 13F filing | Quarterly, 45 days after quarter end, and the register's own staleness rule (`staleAgainst`) says filers land over weeks. Not an event anyone waits on to the minute | Nothing; not recommended |
| Macro release / FOMC decision (`domain/macro.ts`) | Market-wide, not per name, so it needs a different creation surface (the Macro view, not the quote header). Cheap: the Board's schedule is cached a day and the decision is at 14:00 ET | A "Notify me" on the Macro view's next-decision row. **v2 candidate.** |
| Chatter spike | Free upstream (the hourly ingest already holds the snapshot), but "spike" needs a definition that respects `gaps` — a name returning after a missing hour is not a spike — and chatter history is Pro | A rule in `domain/social.ts` over the stored series; Pro. v2 |
| Conviction change (tally moves by N) | Without a side change it is noise; the meter has no percentage on purpose | Not recommended |
| Extended-hours price | Per-symbol `extendedHours` read (no batch), and `extended-hours` is already a Pro feature | v2, Pro, priced against the gate |
| News headline about a name | GDELT plus Nasdaq produce ~730 `about` headlines a day; an alert per headline is a feed, not an alert | Not recommended |

### What the batch quote says outside the session (measured)

One live 20-name batch at 17:26 ET: every row `"marketStatus": "After Hours"`,
and `lastSalePrice` is **the after-hours print** — AAPL $350.678 with
`previousClosePrice` $347.10 (yesterday's close) and `netChange` +1.768 against
*today's* close. A second request mixing ETFs and stocks (`spy|etf`,
`qqq|etf`, `aapl|stocks`, `brk/b|stocks`, `zzzzq|stocks`) answered four rows:
**mixed asset classes work in one batch**, `brk/b` comes back spelled `BRK.B`,
and the unknown symbol is **dropped without a word** (asked five, answered
four). Three consequences:

1. Price conditions evaluate only rows whose status is the regular session.
   Outside it, nothing is evaluated — not "condition not met", **not
   evaluated**, and the alert's line says "Checked at the close, 16:00 ET".
2. The evaluator must ask for ETFs as `|etf` — today's `quotes()` hard-codes
   `|stocks` because its callers price screener rows. `assetClass()` already
   resolves a symbol's class; the alert stores it at creation.
3. A symbol missing from its batch is a **miss for that symbol**, not a
   failure of the tick (section 5).

## 4. Who evaluates, and when

**Server-side, on a schedule, like the collectors.** An alert that needs the
tab open is a reminder. The evaluator runs inside the app process, because that
process holds the upstream cache, the gate and the Firestore client — the
reasoning `/api/ingest/social` gives for being an endpoint rather than a worker.

**One Cloud Scheduler job, every minute, 07:00–17:59 ET on weekdays**
(`* 7-17 * * 1-5`, `America/New_York`), calling `POST /api/ingest/alerts` with
the existing `INGEST_TOKEN`. The route decides what is due from the clock and
`isSession()` / `marketHolidays()` in `domain/macro.ts`:

| When (ET) | Pass |
| --- | --- |
| each minute 09:31–16:00, session days | price and session move |
| 16:05 | price and move, once more, against `lastClose` — the closing print |
| 07:30 | earnings: upcoming, and reported (before-the-open prints) |
| 16:30 | Signal Read side (Pro) |
| 16:45 | earnings: reported (after-the-close prints) |
| any other minute | nothing; the route answers `{ due: [] }` in microseconds |

One job rather than three because Cloud Scheduler bills per job: the fifth job
is **$0.10 a month** (three free, four in use — two warmers, social, news).
Every minute rather than every 20 seconds because the batch cache holds a
batch for 60 s (`BATCH_TTL_MS`, counted) and the scheduler's floor is a minute;
a faster evaluator would only re-read the same cached answer.

**Turned down: an in-process `setInterval`.** It would work on one VM, but a
release or the monthly reboot silently stops it until the process returns,
nothing outside the machine records whether it ran, and there is no pause
switch. The scheduler is the house's external clock, its logs are where a
missed minute shows, and `deploy/collect-alerts.sh --off` is the switch.

### The request budget

**Measured cost of one batch:** 20 names, **8,149 bytes**, **1.52 s**; the
mixed five-name batch 1,744 bytes in 2.54 s. So a batch is ~0.4 KB a name and
one to three seconds.

**Per tick** the evaluator prices the **union of alerted symbols**, sorted, in
batches of 20: `ceil(U / 20)` requests, whatever the number of users or alerts
on each name. A thousand people with an alert on NVDA is one twentieth of one
request.

The gate allows 8 in flight and 10 starts a second (counted, `http.ts`). At the
measured ~2 s a batch, eight in flight is **~4 batches a second** in practice,
so a tick's batches occupy the gate for `ceil(U/20) / 4` seconds of every
minute, during which a reader's own reads queue behind them.

| Distinct alerted symbols (U) | Requests / tick | Gate time / minute (modelled) | Requests / session day (391 ticks) |
| --- | --- | --- | --- |
| 50 | 3 | < 1 s | 1,173 |
| 200 | 10 | ~2.5 s | 3,910 |
| 600 | 30 | ~7.5 s | 11,730 |
| 1,000 | 50 | ~12.5 s | 19,550 |
| 5,300 (every common stock) | 265 | ~66 s — over the minute | — |

U saturates: it is bounded by the listed universe, not by users × alerts, and
in practice by what people watch — the 50-name free watchlist and the S&P 500
cover most of it. **The ceiling: 30 batches a tick (600 symbols, about an
eighth of the gate's minute).** Past it the evaluator rotates — each symbol is
priced every `ceil(U / 600)` minutes, oldest-checked first — and every alert's
line reads its own `checkedAt`, so a two-minute cadence is disclosed rather
than implied to be one. At the modelled 1,000-symbol point that is every other
minute. A Signal Read pass is separate: ~15 upstream reads per name cold
(counted: eight for the company record, the daily bars, Stocktwits, two for
ownership, three or four for the earnings history), most of them already in
the cache for names someone has open; it runs **two names at a time** after
the close so it never holds more than a quarter of the gate's slots, and 100
names finish in about four minutes (modelled at the measured latencies).

**Earnings passes cost one or two requests each** — today's `calendarDay` and,
for "upcoming", each next-scheduled date is already on the company record the
cache holds (`earningsDate`, one per symbol, an hour fresh) — so for U names
the first run of the day is at most U reads and every later one is cache.

**The batch cache's stale-while-revalidate is a hazard** the evaluator must
handle: `batchQuotes` may answer a batch up to five minutes old while it
refreshes in the background (`BATCH_SWR_MS`, counted). Firing on that would put
a five-minute-old price under "fired at 14:32". So the evaluator reads the
quote's own `lastTradeTimestamp` (it is in every row — measured — and today's
`BatchQuote` drops it; section 10 adds it as `at`), records **that** as the
time the alert fired on, and treats a row whose `at` has not advanced since the
last tick as "nothing new", not as a new sample.

### Outside the session, and during a cool-down

- **Outside the session** price and move alerts are not evaluated. The first
  tick at 09:31 ET sees the opening prints: a name that gapped through a level
  overnight fires at the open, at the opening price, and the sentence says
  "at the open". 09:31 rather than 09:30 so the batch has a print from the
  session rather than the pre-market's last.
- **During a Nasdaq cool-down** (`GateClosed`, 30 s doubling to five minutes)
  the tick fails at once with the refusal's status and words. **A refusal is
  not "condition not met"**: no alert is evaluated, none fires, and the tick is
  recorded as a gap (section 5). The next tick tries again — the gate itself
  sends the one probe, so the evaluator adds no load to a refusing host.
- **A per-symbol miss** (a name missing from an answered batch — delisted,
  renamed, halted) leaves that alert unevaluated for the tick. After a full
  session of misses the alert becomes `stalled` with the reason in Nasdaq's
  terms ("Nasdaq's quote feed did not answer for XYZ today"), written once.

## 5. Honesty rules

These are the product's existing rules, applied to something that speaks
while the reader is not looking.

**Every fire states its observation, its time and its feed.** The sentence is
built in `domain/alerts.ts` from the sample, never from the condition:

> **AAPL traded at or above $190.00**
> $190.12 at 14:32 ET, 29 Oct · Nasdaq last sale, delayed

> **NVDA is down 5.3% on the session** (your alert: 5% either way)
> $171.40 at 10:07 ET · move vs. the previous close $181.00 · Nasdaq, delayed

> **MSFT's signals changed side: now tilt bullish** (were evenly split)
> Read at the close, 29 Oct, on 10 of 11 checks

> **AMZN reports in 2 sessions** — Thu 30 Oct, after the close (estimated date)

The time is the **quote's** timestamp, not the evaluator's clock. (The status
chip whose word "Delayed" this borrowed was removed in November 2026; the
terminal now states a price's time on the reader's clock beside it, which a
notification should follow if this is built.) A notification is short of room; the full line is in the inbox, and the
notification's body is at least "$190.12 at 14:32 ET (delayed)".

**A failed read never fires and never disappears.** Three records, written
only when something changes (so they cost writes per incident, not per tick):

- **Tick gaps** (`alertLedger/ticks`, section 6): when ticks start failing, the
  first failure's time, status and words; when they recover, the end. The
  inbox and the manage list read it: "Not checked 14:20–14:38 ET — Nasdaq
  refused our requests (403)." Same stance as news `gaps`: a gap is minutes we
  did not read, never "nothing happened".
- **Late fires.** An alert that fires on the first tick after a gap says so:
  "First price we saw past your level after Nasdaq refused us from 14:20 to
  14:38 ET." A cross that happened *and reversed* inside the gap is not seen,
  and nothing pretends it was.
- **Stalled alerts** (a name unpriced for a session, a stance read failing
  three sessions running): state `stalled`, the reason, shown in the list with
  the first action ("Remove", or "Keep watching").

**Sampling is disclosed where the alert is set.** Under the level field, in
caption type: "Checked once a minute during the regular session against
Nasdaq's last sale, which is delayed. A move that crosses and returns between
checks is not seen." That is rule 6, stating the gap rather than filling it,
in the place a reader would assume otherwise.

**Re-arm and hysteresis.**

- **Price level: one-shot.** It fires once and becomes `fired`; the list offers
  "Re-arm", which re-reads the price and re-decides the side. A price wobbling
  on the level therefore cannot fire twice, which is the whole hysteresis
  problem solved by the common default rather than a band nobody can see. A
  re-arming level ("every time it crosses") is deferred: it needs a visible
  hysteresis band (e.g. re-arms once the price is 0.5% back on the armed side)
  and it is the condition that produces notification fatigue.
- **Session move: once a session**, re-armed by the first tick of the next.
- **Earnings: once per scheduled date / per print.** If the date moves after
  "upcoming" fired, the new date fires again, saying "moved from 30 Oct".
- **Signal Read: on every side change**, which by construction happens at most
  once a session.

**Expiry.** A price level expires **90 days** after it was set (the owner may
choose otherwise — section 12): a level from last quarter answers a question
the reader may no longer be asking, and a hundred stale levels is the Pro
list's failure mode. Expiry is a state (`expired`), shown, never a silent
delete; the list keeps expired and fired alerts for 30 days and then drops
them. Move, earnings and Signal Read alerts are standing questions and do not
expire.

**Provenance and data terms.** A push notification carrying a price is that
price displayed off our page. It is the same Nasdaq last sale the terminal
already shows, under the same terms question `MONETIZATION.md` raises for the
terminal itself; this design does not change the answer, and it is noted so
nobody believes alerts are a new redistribution channel by accident.

## 6. Storage and privacy

An alert says what one person watches and at what price — private data. So
it lives in the **accounts store**, reached only through
`lib/server/accounts/`, beside the watchlist and the subscription. It is not
the public history store and shares nothing with it. The `memory` driver works
on a fresh clone and **refuses to start under `NODE_ENV=production`**, as the
accounts layer already does: an alert that was accepted and lost at the next
release is a failure the user discovers at the worst possible moment.

### Documents

```
users/{uid}/alerts/{alertId}      one alert, its state and its last fire
users/{uid}/inbox/recent          the last 100 notifications, one document
users/{uid}/devices/{deviceId}    one Web Push subscription
users/{uid}/outbox/{notifId}      one fire's deliveries still pending, deleted once settled
alertLedger/ticks                 the evaluator's gaps of the last 14 days
alertLedger/lease                 (two processes only) who evaluates — section 11
```

`users/{uid}/alerts/{alertId}`

```jsonc
{
  "id": "a_7f3c2e",                       // string: random, 6 bytes hex
  "symbol": "AAPL",
  "assetClass": "stocks",                 // "stocks" | "etf": how the batch asks for it
  "condition": { "kind": "price", "direction": "above", "level": 190 },
  "repeat": "once",                       // "once" | "session"
  "state": "armed",                       // armed | fired | paused | expired | stalled
  "basis": { "px": 187.42, "at": 1793294340000 },  // the server's price at creation
  "createdAt": 1793294345000,
  "expiresAt": 1801070345000,             // absent for standing conditions
  "lastFired": {                          // absent until it fires
    "at": 1793298720000,                  // the quote's own timestamp, epoch ms
    "px": 190.12,
    "source": "nasdaq/watchlist",
    "late": { "since": 1793297600000, "status": 403 }   // absent unless after a gap
  },
  "pausedReason": "plan",                 // absent unless paused
  "stalledReason": "…",                   // absent unless stalled
  "updatedAt": 1793298721000
}
```

`users/{uid}/inbox/recent` — packed for the reason the news documents are:
the bell is read whole, newest first, and one document is one read.

```jsonc
{
  "unread": 2,
  "readUpTo": 1793290000000,
  "items": {                              // map: notification id -> item, ≤ 100, trimmed oldest
    "n_19ab": {
      "alertId": "a_7f3c2e",
      "symbol": "AAPL",
      "title": "AAPL traded at or above $190.00",
      "detail": "$190.12 at 14:32 ET, 29 Oct · Nasdaq last sale, delayed",
      "at": 1793298720000
    }
  }
}
```

Per item ~250 bytes, so a full inbox is ~25 KB (modelled from the news items'
measured 252 bytes, which carry similar fields).

`users/{uid}/devices/{deviceId}` — `deviceId` is the first 16 hex characters of
the SHA-256 of the push endpoint, so re-subscribing the same browser replaces
itself. Holds `endpoint`, `keys`, `createdAt`, `lastOkAt`. Deleted when the push
service answers `404` or `410`, which is how a browser says the subscription is
gone.

### How the evaluator finds alerts without reading them every minute

The evaluator needs "every armed alert, for every user" — a cross-user read
that the accounts store has, today, exactly once (`readByCustomer`). Three ways
were weighed:

| | Firestore reads/day at 5,000 alerts | Turned down because |
| --- | --- | --- |
| Collection-group query every tick | 5,000 × 391 ≈ **1.96 M** | forty times the free 50,000 |
| One packed registry document, read every tick | 391, plus a second write on every edit | a hot document every edit contends on, a 1 MiB ceiling, and private data from every account in one place |
| **An in-process index**: one collection-group query at startup, then written through by every create, edit, fire and plan change | **5,000 per process start** — a few starts a week | — chosen |

The index is safe because **every write to an alert passes through this one
process**: the routes under `/api/me/alerts`, the evaluator, and the billing
webhook that changes a plan. It writes Firestore first and the index second,
so a crash between the two leaves the store right and the next start rebuilds
the index from it. It costs memory: **540 bytes an alert, measured** (a
Node 22 heap holding the alert objects in two maps, by id and by symbol), so
2.6 MiB at 5,000 and 257 MiB at 500,000. It
rests on the same one-process assumption `cache.ts` already rests on
(`deploy/README.md`, "When to go back"): the day there are two processes, the
index moves to the shared cache with everything else. It needs one
collection-group single-field index on `state`, declared by the deploy script.

The inbox's unread count is held the same way, per uid, so the bell's poll
(`GET /api/me/inbox?since=`, every 60 s while a tab is visible) is answered
from memory and reads Firestore once per user per process start.

### The Firestore budget (modelled)

Assumptions, stated: **1,000 accounts with alerts, 5 alerts each (5,000), 1,000
distinct symbols, one fire per account per session day** (generous: a level is
one-shot, a move alert fires on volatile days only), 200 edits a day, and 300
daily active readers with the bell open.

| | reads/day | writes/day |
| --- | --- | --- |
| index rebuild at process start (≈1 a day, averaged) | 5,000 | — |
| a fire: alert + inbox + outbox entry (one transaction) | 1,000 | 3,000 |
| a fire's deliveries settle: outbox updated, then deleted | — | 1,000 (+ 1,000 deletes) |
| push devices, read with the index | ~1,500 | — |
| inbox, first read per active user | 300 | — |
| create / edit / delete | 200 | 200 |
| marking read | — | 300 |
| channel settings, bounces, unsubscribes | — | < 50 |
| tick ledger (written on gap start and end only) | — | < 20 |
| **total** | **~8,000** | **~4,500**, and ~1,000 deletes |

Against the free **50,000 reads and 20,000 writes a day**, beside chatter
history's ~2,000 writes and news's ~1,700 (counted from their designs). The
total stays under the free tier up to roughly **four times** the modelled
usage. The first thing to bind is writes, and only on days when many alerts
fire, which is a cost that grows only as the feature gets used. Per account
that is about 8 reads, 4.5 writes and 1 delete a day, the rates section 11
prices at 10k and 100k accounts.

Expired and fired alerts are dropped after 30 days by a Firestore TTL on
`expireAt` (a field set when the alert leaves `armed`), as the news documents
do; inbox items are trimmed inside the document on every write.

### Signed out

Alerts need an account, and the popover says why in one line: **"Alerts are
checked on our server while your browser is closed, so they need an account."**
with "Create account" and "Sign in". The alternative — keeping a signed-out
reader's alerts in `localStorage` and checking them in the open tab — was turned
down: it would be an alert that only works while you are looking, which is the
thing an alert exists to replace, and it would teach a reader that Meridian's
alerts are unreliable on the first day they closed the tab. (A watchlist can
live in `localStorage` because it is only read while you look at it.)

Deleting an account deletes its alerts, inbox, outbox and devices with the
rest of the subtree (`deleteAll`). It unsubscribes nothing remotely: a deleted
device record is enough, since the push service is only ever addressed by us,
and an address with no account behind it is never mailed. Resend keeps its
own delivery logs under its retention policy. Nothing else about the account
leaves our store.

The account's email settings sit on the user document, beside the
subscription and for the same reason: one per account, never growing, and
read with `/api/me`: `email: { on, status: 'ok' | 'unverified' | 'bounced' |
'complained', reason?, sentToday, sentDay }`.

## 7. Delivery

Three channels, and **email and push are both pointers to the bell** (owner's
decision of 30 October 2026, "email + push"). The bell is the record: every
fire lands there first, in the same transaction that marks the alert fired,
whether or not anything else delivers it. Email and push are sent afterwards
from a queue (section 11), and a delivery that fails is noted on the inbox
row and does not undo the fire.

| Channel | Third party | Reaches a closed browser | Reaches every phone | v1 |
| --- | --- | --- | --- | --- |
| **In-app — the bell** | none | no (read on return) | yes, when opened | **yes** |
| **Web Push** (VAPID) | none to sign up for; delivered by the browser vendor's push service | yes | **no**: iOS needs Add to Home Screen | **yes** |
| **Email** (Resend) | a provider account and an API key | yes | **yes** | **yes** |

The owner's reason for email is the iPhone. Web Push works there only after a
reader adds Meridian to the Home Screen, which most readers will not do, so
on iPhone email is the only channel that reaches someone with Meridian closed.

### Web Push

**No account with anyone.** VAPID is a key pair we generate once. The public
half is served to the page. The private half is a VM environment variable that
the deploy script mints, the way `collect.sh` mints `INGEST_TOKEN`. The
browser's vendor (Google, Mozilla, Apple) runs the push service and charges
nothing. Push needs two things Meridian does not have yet:

- **A service worker that only handles push.** It has a `push` and a
  `notificationclick` handler and **no `fetch` handler**, so it can never serve
  a cached quote or page. An SPA whose worker answered fetches would be one
  stale-price bug away from breaking rule 2.
- **A web app manifest**, which iOS requires (below).

**Pushes carry no payload in v1.** The push wakes the worker, and the worker
fetches `GET /api/me/inbox?since=` with the session cookie and shows the
newest item. That avoids implementing RFC 8291 payload encryption: the VAPID
JWT is one ES256 signature with `node:crypto`. Browsers require a notification
for every push, so if the fetch fails the worker shows "An alert fired. Open
Meridian to see it." That is still true. The cost of this choice is that every
push brings a request back to our server. Section 11 says when that stops
being acceptable and the push starts carrying its own payload.

**iOS and iPadOS.** Web Push works from iOS 16.4, **only for a site added to
the Home Screen** as a web app, with a manifest, and only after a user gesture
asks for permission. Safari tabs cannot receive it. On an iPhone the "Notify
this device" control therefore says "Add Meridian to your Home Screen first"
instead of drawing a button that cannot work (the Google sign-in rule: a
control that does nothing is a lie). Vendors report that iOS push sometimes
stops until the app is reopened. The bell and email make that survivable.

### Email

**Provider: Resend.** It has a REST API and needs no SDK, the same stance as
Stripe in `lib/server/billing/`. It has a batch endpoint, signed webhooks for
bounces and complaints, and the cheapest paid tier at our volumes. The figures
below are from its own pages, read on 30 October 2026:

- **Pricing** ([resend.com/pricing](https://resend.com/pricing)):
  - Free: $0, 3,000 a month, **100 a day**.
  - Pro: $20 for 50,000 a month, or $35 for 100,000, then $0.90 per 1,000.
    No daily limit.
  - Scale: $90 for 100,000, $160 for 200,000 ($0.80 per 1,000 over),
    $350 for 500,000 ($0.70), $650 for 1M ($0.65), $1,150 for 2.5M ($0.46).
- **Rate limit** ([API introduction](https://resend.com/docs/api-reference/introduction)):
  "10 requests per second per team" by default, across every key, answered
  with a `429`, and raisable for trusted senders on request.
- **Batch** ([send batch emails](https://resend.com/docs/api-reference/emails/send-batch-emails)):
  up to **100 emails in one request**, no attachments, and an
  `Idempotency-Key` header that holds for 24 hours. At 10 requests a second
  that is **1,000 emails a second**, which section 11 needs.
- **Webhooks** ([event types](https://resend.com/docs/dashboard/webhooks/event-types),
  [verifying](https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests)):
  `email.bounced`, `email.complained`, `email.delivery_delayed`,
  `email.suppressed`, `email.failed` and others. They are signed with Svix
  headers (`svix-id`, `svix-timestamp`, `svix-signature`) over the raw body.

The free tier's 100 a day is used up on the first busy morning, so a
deployment that sends alert email pays Resend from the start: **$20 a month**
up to about 2,000 accounts (section 11's model).

Turned down: **Postmark** (100 a month free, about $15 for 10,000, the
strongest deliverability reputation, dearer than Resend from 50,000 a month up),
and **Amazon SES** (cheapest per message, but it means an AWS account, which
is a second cloud with its own credentials and console). Either can replace
Resend behind the same port (below) if Resend's deliverability disappoints.

**A `Mailer` port with two drivers**, the accounts layer's pattern:

- `resend` sends for real.
- `memory` records what would have been sent, so `npm test` and `npm run dev`
  need no key. In dev it also logs each mail's subject and recipient once.

**With no key configured there is no email channel, and the UI says so.**
That matches billing with no Stripe keys, not the accounts store's refusal. A
deployment without email loses no one's data; the alert still fires into the
bell and to push. So `RESEND_API_KEY` unset in production means:

- `/api/me` reports `channels: ['bell', 'push']`.
- The email settings read "Email alerts aren't set up on this server".
- Nothing refuses to start.

Which driver runs is decided once, from the key alone. With a key it is
`resend`. Without one it is `memory` on a developer's machine and **no
mailer at all** under `NODE_ENV=production`. A production process therefore
never pretends to send mail into memory.

**Credentials.** One new third-party credential, `RESEND_API_KEY`, and the
first that sends mail as us. It brings two more values, neither of them a
second account:

- `RESEND_WEBHOOK_SECRET`, the signing secret Resend shows for our webhook
  endpoint.
- `EMAIL_LINK_KEY`, a key we mint ourselves (as `collect.sh` mints
  `INGEST_TOKEN`) to sign unsubscribe links.

All three are VM metadata keys, set by a new `deploy/email.sh` and left alone
by `release.sh`, as the ingest token is.

**The domain: `meridianstock.app`, from `alerts@meridianstock.app`.** Resend's
domain page generates the DNS records, and they go on the zone once:

- DKIM, a TXT record under `resend._domainkey`.
- SPF, an MX and TXT pair on the sending subdomain Resend uses for bounces.
- DMARC, `_dmarc` with `p=none` and a reporting address for the first month,
  then `p=quarantine` once the reports show only Resend sending as us.

Gmail and Yahoo refuse unauthenticated mail from bulk senders, so these
records are what lets the mail arrive at all. `deploy/email.sh --check` reads
them back with `dig`, the way `provision.sh` checks the A record.

**Only a verified address is mailed.** An account's address is whatever was
typed at sign-up. Meridian has never verified one: `emailVerified` is stored,
and nothing sets it. An alert mail to an unverified address is mail to
whoever owns that address, and their spam complaint lands on our domain's
reputation. So the first time someone turns email on, Identity Platform sends
its own verification mail (`sendOobCode` with `VERIFY_EMAIL`, the same
service that already sends the reset mail, so Resend is not needed for it).
Email alerts start once the address is verified, and the setting says
"Waiting for you to confirm …@… — resend the link" until then.

**What an email says.** It is the inbox row, nothing more:

```
From:    Meridian Alerts <alerts@meridianstock.app>
Subject: AAPL traded at or above $190.00

AAPL traded at or above $190.00
$190.12 at 14:39 ET, 29 Oct · Nasdaq last sale, delayed

Open AAPL in Meridian: https://meridianstock.app/terminal/AAPL

You set this alert on 29 Oct. It fires once; re-arm it from the bell.
Stop emails for this alert · Stop all alert emails · Manage alerts
```

- The **subject is the title**. The body opens with the same title and the
  same provenance line as the push and the inbox. A late fire carries its
  late line ("first price we saw past your level after Nasdaq refused us
  14:20–14:38 ET").
- It is plain text with a minimal HTML twin: no images, no **open or click
  tracking** (both off in Resend). An alert about what someone watches is
  private, and a tracking pixel would report when they read it.
- It carries no figure beyond what fired. It does not add a chart, the day's
  other prices, or an advertisement for Pro. A paywall line in a mail someone
  asked for would make it look like marketing, which is what spam filters
  look for.

**One-click unsubscribe (RFC 8058).** Every mail carries:

```
List-Unsubscribe: <https://meridianstock.app/api/email/unsubscribe?t=…>, <mailto:unsubscribe@meridianstock.app?subject=…>
List-Unsubscribe-Post: List-Unsubscribe=One-Click
```

- `t` is an HMAC (`EMAIL_LINK_KEY`) over the uid, the scope (`all` or one
  alert id) and the issue date. A mail client's one-click `POST` therefore
  needs no session, and a token cannot be forged for someone else's account.
- The header's scope is **all alert email for the account**: one click,
  nothing to confirm, as RFC 8058 requires.
- The footer's "Stop emails for this alert" uses the same route with an
  alert-scoped token, through a `GET` page with one button. Link scanners
  follow `GET`s, so a `GET` must never act.
- `/api/email/unsubscribe` answers `200` for a valid token whether or not it
  changed anything. The `mailto:` is the fallback mail clients still use, and
  it reaches no inbox, so it is a Resend inbound route or simply dropped.
  The `POST` is what Gmail and Yahoo use.

**Bounces and complaints.** `POST /api/email/webhook` verifies the Svix
signature with the raw body (the billing webhook's stance: the signature is
the whole of its authentication) and acts:

| Event | Effect on the account |
| --- | --- |
| `email.bounced` (permanent) | email turned off, `emailStatus: 'bounced'` with the receiving server's words; the settings show them and offer to verify a new address |
| `email.complained` | email turned off, `emailStatus: 'complained'`; turned back on only by its owner, explicitly |
| `email.suppressed` | as bounced: Resend will not send to that address |
| `email.delivery_delayed` | nothing; Resend retries |
| `email.failed` | the inbox row notes "Email not sent" with the words |

The webhook only ever turns email *off*. It is idempotent by construction,
because turning off an off channel changes nothing, and its events need no
ordering guard.

**Channel settings**, per account and per alert:

- **Account.** In the bell's footer (the account sheet on a phone):
  - Email: on or off, with its address and status.
  - Push: on or off for *this device*. Each device is a separate
    subscription (`users/{uid}/devices`).
- **New alert.** It takes the account's channels. The popover shows them as
  two checkboxes under Create ("Email me · Notify this device"), so a reader
  can turn one off for a noisy alert.
- **Per alert.** `channels: { email?: false, push?: false }`, absent meaning
  "the account's setting". An alert therefore never claims a channel the
  account has turned off.
- **Default.** Email is on for an account's first alert once the address is
  verified, because the owner chose email as the channel that reaches
  everyone. Push is off until the reader grants permission, which a browser
  will not let us assume.

**The free account's daily cap** (open decision 3): five alert emails a day.
The fifth mail's footer says "Further alerts today go to your inbox and this
device only." The cap resets at 00:00 ET. Push and the bell are not capped.

## 8. Pricing

| | Free (signed in) | Pro |
| --- | --- | --- |
| Active alerts | **5** | **100** |
| Price, session move, earnings | yes | yes |
| Signal Read changes side | — | yes |
| Bell and Web Push | yes | yes |
| Email | yes, **up to 5 a day** (decision 3) | yes, uncapped |

**Why five.** Enough for a reader to set an alert on each name they are
actually deciding about, and to learn what an alert here says; small enough
that the free tier's worst case is 5 × accounts, which the index and the
budget above absorb. **Why a hundred, not unlimited**: the watchlist is 250
on Pro, and a hundred alerts is already more than anyone reads; the cap
bounds the index and the inbox, not revenue.

**The gate** is the same table read three ways (`domain/billing.ts`):
`entitlements()` gains `alertLimit` (5 / 100) beside `watchlistSize`, and
`PRO_FEATURES` gains `'signal-alerts'`. `POST /api/me/alerts` calls
`requireFeature(session, 'signal-alerts')` for a stance condition (402 with
"Signal Read alerts are part of Meridian Pro") and refuses a create past
`alertLimit` with `409 alert_limit` naming the limit. With no Stripe keys
configured nothing is gated, as everywhere: `alertLimit` is Pro's.

**When a subscription lapses** (status leaves `ENTITLING`, via the signed
webhook that already writes it): Signal Read alerts and every alert past the
first five (oldest first, by `createdAt`) become `paused` with
`pausedReason: "plan"` — **never deleted**. They resume, as they were, when the
subscription entitles again. The webhook already passes through the accounts
store, so it updates the index in the same breath. This is the watchlist's
stance taken one step further: the watchlist keeps a lapsed Pro's 250 names
and refuses only *additions*; an alert, unlike a list, *acts*, so the overflow
has to stop acting, but what someone set up is theirs and is kept.

## 9. UI

Mockups for every surface below, at desk width and 390px, in all three states:
[Meridian Alerts Mockups](https://claude.ai/artifact/2v3sm5EDswjGDrzJjEixhp) (private; the owner opens it, and shares it from its Share menu).

### The Alert button's destination

**A popover under the button** from 768 up; **a bottom sheet** below 768
(the search sheet's construction). It opens on the open name, with:

- **The basis**, first and plain: "AAPL $187.42 · 14:32 ET · delayed" — the
  same `QuoteView` the header draws, so it cannot disagree with it.
- **The condition**, as a segmented control: *Price* · *Day move* ·
  *Earnings* · *Signal Read* (the last with a small "Pro" chip when not
  entitled; choosing it shows the denial sentence and the upgrade link, the
  screener columns' pattern). One field per condition:
  - *Price*: a level, prefilled with the current price rounded to the
    nearest 1% step; the sentence under it states the side the server will
    pick — "Alert when AAPL trades at or above $190.00, 1.4% above the last
    price."
  - *Day move*: a percentage and up / down / either.
  - *Earnings*: "when it reports" or "N sessions before" (1–10), with the next
    date shown ("Thu 30 Oct, after the close — estimated").
  - *Signal Read*: no field; the line states the rule: "When AAPL's signals
    change side, read at each close. Now: tilt bearish."
- **The disclosure** in caption type (section 5's sampling sentence).
- **Where it goes**: two checkboxes above Create, "Email me" and "Notify
  this device", set from the account's channels (section 7). If email is not
  available the first one is replaced by a line, never a dead checkbox.
  The line is "Verify …@… to get email" for an unverified address,
  "Email stopped: the address bounced" for a bounced one, and nothing at all
  on a server with no email configured.
- **Create alert**, and under it this name's existing alerts as removable
  rows, so the popover is also where one is undone.

The button itself stays "Alert"; with armed alerts on the name it reads
"Alert · 2" — a count in chrome, the accent's job, never a colour of its own.
The condensed bar does **not** gain the button: every control on it is a
convenience for something above it, and Alert is one scroll away.

**States.** *Pending* (quote not yet in): the basis line is a skeleton and
*Create* is disabled — a level cannot be sided without a price. *Absent* (no
earnings date scheduled; a fund with no earnings): that condition's segment
reads "No report scheduled" and cannot be chosen, rather than accepting an
alert that can never fire. *Failed* (the create was refused): the server's
words in the popover's footer — "Nasdaq is refusing our requests (403); try
again in a minute", "You have 5 of 5 alerts — remove one or upgrade".

### The bell's inbox

From 768 up the bell opens a **panel under the top bar**, 360px wide; it is
the inbox first and the manage list second, two tabs: **Inbox** · **Alerts
(7)**.

- **Badge**: unread count on the bell in `--accent` (chrome), never red; red
  is loss.
- **Inbox rows**: title on the first line in Onest — it reports what was
  observed, which is data, not the product's opinion, so not Newsreader;
  detail on the second in label ink, age on the right. A row opens the terminal on the name and marks it read.
  Opening the panel marks nothing read; reading a row does.
- **Gap notice**, as body copy at the top when the ledger has one in the last
  session: "Alerts were not checked 14:20–14:38 ET — Nasdaq refused our
  requests (403)." In label ink with the down-coloured dot the stale banner
  uses, because it *is* the stale state, scoped to this panel.
- **Footer: the channels**, two lines.
  - **Email.** "Email alerts to l…@gmail.com · On", or one of its other
    states: "Confirm your address — resend the link", "Stopped: the address
    bounced (550 mailbox unavailable) — use another", "Stopped after a spam
    report — turn back on", "4 of 5 today" on a free account near its cap.
    On a server with no key: "Email alerts aren't set up on this server."
  - **Push.** "Notify this device", or its iOS sentence, or "Notifications on
    for this browser".
  Each state is a sentence, and none of them is a toggle that does nothing.
- **An inbox row whose email failed** keeps its row and adds a third line in
  label ink, "Email not sent: Resend answered 422 …", in the provider's
  words. The fire stands; only the pointer to it failed.

**Alerts tab (manage list)**: one row per alert — the condition as a sentence
("AAPL at or above $190.00"), its state on the second line ("Armed · checked
14:32 ET", "Fired 14:32 ET at $190.12", "Paused — Signal Read alerts are part
of Meridian Pro", "Stalled — no quote for XYZ today", "Expires 27 Jan"), and
Re-arm / Remove. Sorted by symbol then creation, not by state, so rows do not
move when a state changes (no rows on sort).

**States.** *Pending*: three skeleton rows of the row's shape. *Empty*: the
first action, not an apology — "No alerts yet. Open a name and press Alert."
with the open name as a link when there is one. *Failed*: an `ErrorPanel`
inside the panel with the server's words; the badge shows nothing rather than
a stale count.

### At 390px

The bell is **not drawn below 768** today, and the top bar has 8px spare at
360 (counted, `design/README.md`). So on a phone the inbox moves to the
**avatar**: a signed-in reader's avatar carries the unread count as a small
accent dot, and a tap opens an **account sheet**: Inbox and Alerts tabs as
above, the two channel lines, then "Sign out" at its foot. On an iPhone the
email line comes first, because there it is the channel that works. Today the avatar signs out on one tap
with no confirmation, so the sheet fixes that too. The sheet is full height,
rows are 44px targets, and each row's detail line wraps rather than truncating
(answer 2, "a second line"). Nothing scrolls sideways; `check:ui`'s phone
suite gains the sheet and the Alert sheet as panels to measure.

### Motion

None new. The popover, the panel and the sheets appear and disappear without
transition — the ⌘K panel's rise was removed for exactly this (Motion, "Turned
down"). The badge does not pulse or count up: a figure that animates to its
value cannot be read until it stops. A new inbox row is not animated on
arrival either, because a poll is not a change the reader chose. Under
reduced motion nothing changes, because nothing moves.

## 10. Wire contract, endpoints, and the build

### Wire (sketch, `lib/data/api.ts`, additive)

```ts
export type ApiAlertCondition =
	| { kind: 'price'; direction: 'above' | 'below'; level: number }
	| { kind: 'move'; direction: 'up' | 'down' | 'either'; percent: number }
	| { kind: 'earnings'; event: 'reported' }
	| { kind: 'earnings'; event: 'upcoming'; sessionsBefore: number }
	| { kind: 'stance'; event: 'side' };

export type AlertState = 'armed' | 'fired' | 'paused' | 'expired' | 'stalled';

/** What an alert observed when it fired. `at` is the quote's time, not ours. */
export interface ApiAlertFire {
	at: number;
	px?: number;
	percent?: number;
	stance?: string;
	source: string;
	/** The first sample after a gap: when the gap began and why. */
	late?: { since: number; status: number; error: string };
}

export interface ApiAlert {
	id: string;
	symbol: string;
	condition: ApiAlertCondition;
	repeat: 'once' | 'session';
	state: AlertState;
	/** The server's price when the alert was armed; absent for non-price kinds. */
	basis?: { px: number; at: number };
	createdAt: number;
	expiresAt?: number;
	/** When the evaluator last read this alert's input. Absent before the first. */
	checkedAt?: number;
	lastFired?: ApiAlertFire;
	/** The sentence to render for `paused` / `stalled`, in the reason's words. */
	reason?: string;
	/** Per-alert opt-outs. Absent: the account's channels. */
	channels?: { email?: false; push?: false };
}

/** The account's channels, on `/api/me`. `email` is absent with no mailer configured. */
export interface ApiChannels {
	email?: {
		on: boolean;
		address: string;
		status: 'ok' | 'unverified' | 'bounced' | 'complained';
		/** The receiving server's or provider's words, for `bounced`. */
		reason?: string;
		/** Free accounts only: today's count against the cap. */
		sentToday?: number;
		dailyCap?: number;
	};
	/** VAPID public key; absent with no keys configured. */
	pushKey?: string;
}

/** `POST /api/me/alerts`. The server decides `direction` for a price level. */
export interface ApiAlertDraft {
	symbol: string;
	condition:
		| { kind: 'price'; level: number }
		| Exclude<ApiAlertCondition, { kind: 'price' }>;
}

export interface ApiNotification {
	id: string;
	alertId: string;
	symbol: string;
	title: string;
	detail: string;
	at: number;
	read: boolean;
	/** Only a channel that failed is named, in the provider's words. */
	undelivered?: { channel: 'email' | 'push'; error: string }[];
}

/** A span the evaluator could not read, in the upstream's words. */
export interface ApiAlertGap {
	from: number;
	to?: number;
	source: string;
	status: number;
	error: string;
}

export interface ApiInbox {
	items: ApiNotification[];
	unread: number;
	gaps: ApiAlertGap[];
}
```

`ApiMe` gains `channels: ApiChannels`. `ApiEntitlements` gains `alertLimit: number`; `PRO_FEATURES` gains
`'signal-alerts'`. Absent means absent throughout: no `lastFired` is "has not
fired", never a zero-dated fire.

### Endpoints

| Route | Does | Notes |
| --- | --- | --- |
| `GET /api/me/alerts` | the list, the limit, the gaps | `private, no-store` |
| `POST /api/me/alerts` | create; reads the price for a level | `422` level at the price; `409 alert_limit`; `402` stance on free; `404` unknown symbol |
| `PATCH /api/me/alerts/[id]` | `{ state: 'armed' }` re-arms; `{ state: 'paused' }` pauses | re-arm re-reads the side |
| `DELETE /api/me/alerts/[id]` | remove | `204` |
| `GET /api/me/inbox?since=` | the inbox, from the in-process copy | polled 60 s while visible |
| `POST /api/me/inbox/read` | `{ upTo }` or `{ id }` | |
| `PUT` / `DELETE /api/me/devices/[id]` | the push subscription | `checkRevoked` as every `/api/me` write |
| `GET /api/push/key` | the VAPID public key | public, cacheable a day |
| `PATCH /api/me/channels` | `{ email: { on } }` | turning email on for an unverified address sends Identity Platform's verification mail |
| `POST /api/me/email/verify` | resend the verification mail | throttled as `reset` is |
| `GET` / `POST /api/email/unsubscribe?t=` | `GET`: a page with one button; `POST`: unsubscribe (RFC 8058 one-click for `scope=all`) | no session, HMAC token; `200` whether or not anything changed |
| `POST /api/email/webhook` | Resend's events | Svix signature over the raw body is the whole authentication; only ever turns email off |
| `POST /api/ingest/alerts` | one evaluator tick | `INGEST_TOKEN`; answers a report: due passes, symbols priced, fired, missed, gap |

### The build, PR-sized

| # | PR | Files | Size | Depends on |
| --- | --- | --- | --- | --- |
| 1 | **Rules, pure.** Condition evaluation (crossing from an armed side, session move, once-a-session), the side of a new level, expiry, lapse selection (which five stay armed), the sentences, the schedule of passes from a clock; the `PriceSample` type every `PriceSource` yields | `lib/domain/alerts.ts` + test | M | — |
| 2 | **Wire.** The shapes above, `alertLimit`, `'signal-alerts'` and its denial | `lib/data/api.ts`, `domain/billing.ts` + test | S | — (parallel with 1) |
| 3 | **Store and routes.** Ports, memory and Firestore drivers for alerts, inbox, devices; the `AlertIndex` seam and its in-process implementation, with a contract test a Memorystore implementation must later pass; `/api/me/alerts`, `/api/me/inbox`; lapse handling in the webhook path | `lib/server/accounts/{ports,store-memory,store-firestore,index}.ts`, new `alerts.ts` there, `routes/api/me/{alerts,inbox}/` | L | 1, 2 |
| 4 | **Evaluator.** Batch pricing of the union with `|etf`, the quote's `at` on `BatchQuote`, the rotation past 600 and the 45 s budget, single-flight, gaps, late fires, stalls; earnings passes; the `PriceSource` seam (batch quote) and the `NotificationQueue` seam (the outbox, drained in-process at each channel's rate, with backoff and `failed`; section 11), with the bell as its only channel until 7 and 8 land; `POST /api/ingest/alerts`; `deploy/collect-alerts.sh` (job with no retries, `--on/--off/--now`, the collection-group indexes, the TTL) | `lib/server/alerts.ts`, `lib/server/delivery.ts`, `lib/server/sources/nasdaq.ts`, `routes/api/ingest/alerts/`, `deploy/` | L | 3 |
| 5 | **The Alert popover and sheet.** | `lib/terminal/AlertPopover.svelte`, `QuoteHeader.svelte`, `lib/state/alerts.svelte.ts` | M | 2; builds against the memory driver in parallel with 4 |
| 6 | **The bell, the account sheet, the manage list.** | `lib/shell/{StatusCluster,Inbox,AccountSheet}.svelte`, `lib/state/alerts.svelte.ts`, `scripts/` phone suite | M | 2; parallel with 5 |
| 7 | **Email.** The `Mailer` port (`resend` over REST, `memory`), batches of 100 at 8 req/s with `Idempotency-Key`, the mail's text and HTML from `domain/alerts.ts`'s sentences, the free cap, `List-Unsubscribe` and the unsubscribe route, the Svix-verified webhook, Identity Platform's verification mail, `ApiChannels`, the email lines in the popover and the bell's footer; `deploy/email.sh` (keys, `--check` for DKIM/SPF/DMARC) | `lib/server/email/{ports,resend,memory,index}.ts`, `lib/server/accounts/{identity-gcp,index}.ts`, `routes/api/email/`, `routes/api/me/channels/`, `lib/domain/alerts.ts`, `lib/shell/Inbox.svelte`, `lib/terminal/AlertPopover.svelte`, `deploy/` | L | 4 (the outbox); the UI half after 5 and 6 |
| 8 | **Web Push.** VAPID config and minting, the push-only worker, the manifest, devices, the push sender on the outbox | `src/service-worker.ts`, `static/manifest.webmanifest`, `lib/server/delivery.ts`, `routes/api/{push,me/devices}/`, `deploy/` | M | 4; parallel with 7 |
| 9 | **Signal Read alerts (Pro).** The 16:30 pass over `signalRead()`, two at a time, `partial` refusing a fire | `lib/server/alerts.ts`, `domain/alerts.ts` | S–M | 4 |
| 10 | **Docs.** CLAUDE.md (a third "what we store" entry, a `## Alerts`, Resend beside Stripe as a credential), README's known gaps, `deploy/README.md`, `SETUP.md`, this file's status | docs | S | last |

1 and 2 run in parallel. 5 and 6 run in parallel with 3 and 4 against the
memory driver. 7, 8 and 9 follow the evaluator, and 7 and 8 run in parallel.

**The first release is 1–7: alerts that fire into the bell and by email**,
as the owner asked. Email is in it rather than after it because email is the
channel that reaches an iPhone with Meridian closed, so a release without it
has no out-of-app alert for most phone readers. Web Push (8) and Signal Read
alerts (9) are the second release, and 8 can join the first if it is ready,
since it shares 7's queue. The DNS records and the Resend account (`deploy/email.sh`)
need the owner's hands before the first release ships.

## 11. Scaling

The owner's worry is that polling will not scale with users. The answer
depends on the resource, and it is worth giving head-on. **Nasdaq load scales
with distinct symbols, not users. It hits its ceiling early (one address
against Akamai) and then stays flat.** Email cost is the one figure that grows
linearly with accounts. The in-process index is the main architectural
ceiling, and it is reached by process count, not user count. Everything else
is cheap at every size modelled.

### The table

Assumptions (**modelled**):

- **Alerts.** Five per account on average.
- **Fires.** One per account per session day, about 21 a month, plus about
  four earnings mails a month. So **25 emails per account per month**. That is
  generous, because a price level is one-shot.
- **Distinct alerted symbols.** These grow far more slowly than accounts and
  level off near what people actually watch. Nasdaq's common-equity universe
  is 5,322 listings (counted, `design/gdelt-news.md`); with ETFs the realistic
  ceiling is about 6,000.

| | **1k accounts** | **10k accounts** | **100k accounts** |
| --- | --- | --- | --- |
| Alerts | 5,000 | 50,000 | 500,000 |
| Distinct symbols (modelled) | ~800 | ~2,500 | ~4,500 (saturating at ~6,000) |
| Batches a full pass needs | 40 | 125 | 225 (300 at saturation) |
| **Nasdaq: rotation at the 30-batch ceiling** | **every 2 min** | **every 5 min** | **every 8 min (10 at saturation)** |
| Nasdaq requests / session day | ~11,700, capped | ~11,700, capped | ~11,700, capped |
| Index memory per process (**measured**, 540 B/alert) | 2.6 MiB | 26 MiB | 257 MiB |
| Worst burst (10% of alerts fire at 09:31) | 500 fires | 5,000 | 50,000 |
| Email / month (25 per account) | 25k → **$20** | 250k → **$170** | 2.5M → **$1,150** |
| Firestore (section 6's per-account rates) | **$0** (free tier) | **~$1 / month** | **~$19 / month** |
| Push | $0 | $0 | $0 |
| Cloud Scheduler | $0.10 | $0.10 | $0.10 |
| **What binds first** | nothing; 2-min rotation | **Nasdaq freshness** | Nasdaq freshness, then the index's memory and the burst |

How the money rows were reached:

- **Email** is from Resend's price list above:
  - 1k accounts: Pro, $20 for 50,000.
  - 10k accounts: Pro's $35 for 100,000, plus 150,000 × $0.90 per 1,000.
  - 100k accounts: Scale, $1,150 for 2.5M.
- **Firestore** is from [Firestore pricing](https://cloud.google.com/firestore/pricing)
  for `us-central1`, the project's location (`deploy/config.sh`), read on
  30 October 2026:
  - $0.03 per 100,000 reads, $0.09 per 100,000 writes, $0.01 per 100,000
    deletes.
  - Storage $0.000205 per GiB-hour, about $0.15 a GiB-month.
  - Free each day: 50,000 reads, 20,000 writes, 20,000 deletes and 1 GiB
    stored.
  - Section 6's rates come to about 8 reads, 4.5 writes and 1 delete per
    account per day.
  - At 100k accounts that is 800k reads ($0.225 a day over the free tier),
    450k writes ($0.39) and 100k deletes ($0.008): about $0.62 a day, so
    **~$19 a month**, plus about 2.7 GiB stored (~$0.26).

### Nasdaq: bounded by symbols, ceilinged by one address

A tick prices the union of alerted symbols, so a thousand readers on NVDA
cost what one does. What grows is **U**, and U saturates. The evaluator never
asks for more than **30 batches a tick**: 600 symbols, about 7.5 s of the
gate's minute at the measured two seconds a batch and eight in flight. Past
that it rotates, oldest-checked first. So Nasdaq sees at most **~11,700 alert
requests a session day at every size in the table**. What degrades instead is
**freshness**: every 2 minutes at 1k accounts, 5 at 10k, 8 to 10 at
saturation. Each alert shows its own `checkedAt`, so a five-minute cadence is
disclosed and never implied to be one minute.

**The real ceiling is not the gate. It is one egress address against
Akamai.** Production reaches Nasdaq from one VM, and Nasdaq's CDN refuses an
address that asks too much, for about ten minutes at a time (`http.ts`).
Raising the 30-batch ceiling would buy freshness by spending the same address
the terminal's own readers depend on. A block caused by alerts would take
quotes away from every open tab. Spreading the evaluator across more
addresses to stay under Akamai's thresholds would be evading a rate limit,
and this design does not propose it.

**The upgrade path is a licensed feed with a streaming API.** Only the
evaluator's *input* changes:

- Today the input is a batch of last sales every minute. With a feed it is a
  stream of trades for the alerted symbols.
- The rules in `domain/alerts.ts` — crossing from an armed side, the session
  move, once a session — take a price and a time either way.
- Evaluating on every trade also removes section 5's sampling gap: a level
  touched for one print is seen.

Candidates, from their own pages on 30 October 2026:

| Feed | Price | What it is | Fit |
| --- | --- | --- | --- |
| **Massive** (formerly Polygon.io; `polygon.io` now redirects) — [business](https://massive.com/business) | **Stocks Business $2,499/mo** ("No Exchange Fees or Approvals", streaming fair-market-value and minute aggregates); real-time trades and quotes are expansions: **Full Market $1,999/mo**, **Nasdaq Basic $1,999/mo**, **IEX $499/mo**, **Full Market Delayed $499/mo**, each plus exchange fees | business licence, streaming | **the best fit**: one vendor, priced for showing data to users |
| Massive Stocks Advanced — [pricing](https://massive.com/pricing) | $199/mo | real-time and websockets, **individual use only** | not licensed for a product |
| **Databento** — [pricing](https://databento.com/pricing) | Standard **$199/mo** with live data and "No license fees"; **Plus $1,750/mo** licence fees, annual, which adds "External distribution" | institutional-grade; equities live terms not itemised on the page | a strong second; needs a sales conversation |
| **Alpaca** — [data](https://alpaca.markets/data) | Free (IEX, 30 websocket symbols) · **Algo Trader Plus $99/mo** (all US exchanges, unlimited symbols) | built for its own traders; display to third parties not addressed | not a basis for a product |

A feed also answers the question `MONETIZATION.md` already raises: Meridian
shows Nasdaq's last sale without a display licence. A licensed feed fixes
alerts and the terminal at once, and its cost is a business decision, not
an alerts decision. Note what does *not* need one: **Signal Read alerts run on
daily bars**, which `MONETIZATION.md` places in the licence-exempt T+1 tier.
The product's own alert is the one that scales for free.

**Trigger for the move**: rotation above two minutes on most session days
(about 1,200 distinct symbols, modelled at 1.5k–2k accounts), or one Nasdaq
cool-down in a session that the tick ledger ties to the evaluator.

### Ticks never overlap

- **Single-flight.** The route holds the running tick as a promise. A call
  that arrives while one runs answers `200 { skipped: 'running' }` at once and
  is counted in the ledger. It is not queued, because a queued tick would
  price the same minute twice.
- **A time budget, not a timeout.** A tick stops *starting* batches at 45 s
  and returns. The symbols it did not reach are oldest-checked, so the next
  tick takes them first. The rotation already works this way, so a slow
  Nasdaq minute makes the cadence longer and disclosed, never a tick that
  runs into the next.
- **The scheduler** is set to `--attempt-deadline=60s` and `--max-retry-attempts=0`,
  so a slow tick is never sent twice. The next minute is the retry.
- **Two processes later.** The single-flight becomes a lease: a Firestore
  document `alertLedger/lease`, taken in a transaction with a 60 s expiry, or
  `SET NX PX` once Redis exists. Only the holder evaluates.

### Bursts: delivery is decoupled from evaluation

Fires cluster:

- at **09:31**, after an overnight gap;
- on **earnings mornings**, when every "reported" alert for a mega-cap fires
  in one pass;
- on **CPI and FOMC days**, when the tape moves together.

At 100k accounts a 10% open is 50,000 fires in one minute. The evaluator must
not wait on a mail server, and a mail server must not decide whether an
alert was recorded. So:

1. **The fire is recorded first, in one transaction per account**: the alert
   becomes `fired`, the inbox item lands, and an **outbox** entry
   (`users/{uid}/outbox/{notificationId}`, one field per channel:
   `pending | sent | failed`) is written. After this step the fire exists, so
   a crash after it loses no alert, only time.
2. **Writes are paced.** Firestore's documented ramp guidance for a database
   is 500 operations a second, growing 50% every five minutes. Fire
   transactions go through a queue at 400 a second, oldest fire first. The
   50,000-fire open is therefore recorded in about **six minutes**, and each
   record carries the quote's own time, so the inbox is late, never wrong.
3. **A send queue drains the outbox** at each channel's rate:
   - **Email**: Resend batches of 100 at 8 requests a second, under the 10
     limit, so up to **800 a second**. A burst of 5,000 takes 7 s; 50,000
     takes about a minute.
   - **Push**: 100 a second (below). The vendors publish no hard per-sender
     rate, and the cap is ours, for the reason the next list gives.
4. **Retry and dead letter.**
   - A `429` or `5xx` retries with exponential backoff (1 s, 4 s, 16 s, 1 min,
     5 min) under the same `Idempotency-Key` (the notification id), so a
     retried batch cannot mail twice inside Resend's 24-hour window.
   - After five attempts, or at once on a `4xx` that is not `429`, the entry
     is **`failed` with the provider's words**. The inbox row shows "Email not
     sent — Resend: …". The fire itself stands.
   - Push answers `404` or `410` delete the device and are not failures.
   - On restart, one collection-group query for `outbox` entries still
     `pending` refills the queue. Those are few, because entries are deleted
     once every channel has settled.

**The service-worker herd.** A payload-less push makes every woken worker
fetch `/api/me/inbox`. 50,000 pushes would be 50,000 authenticated requests
on one e2-small inside a few minutes. Pacing push at 100 a second turns the
herd into 100 requests a second. Each is answered from the in-process inbox:
a local cookie signature check and a map lookup, no Firestore. Even so, a
50,000-push morning takes eight minutes to deliver, and that is too late for
an alert. **Threshold:** when a burst exceeds about 5,000 pushes, pushes carry
an encrypted payload (RFC 8291, through the MIT `web-push` library). The
worker then shows the notification without calling us, and push can be paced
by the vendors' tolerance instead of our VM's. v1 stays payload-less
because at 1k accounts the herd is 500 requests.

### The index: one process now, shared state at two

The in-process index (section 6) is right while there is one process, and
`deploy/README.md` says there is one until the cache needs sharing. A second
process breaks it in two ways. Writes that land on process B are invisible
to A's evaluator. And two evaluators would fire twice. The second is the
lease's job (above). For the first, two paths, costed at 100k accounts
(500,000 alerts):

| | How | Cost | Turned down / chosen because |
| --- | --- | --- | --- |
| **Firestore snapshot listeners** | each process runs `onSnapshot` on the collection group `alerts where state == 'armed'`; the listener delivers adds and changes, and the index is kept in sync with no write-through | an initial read of every armed alert per listener start (500k reads = **$0.15**), then one read per changed document per process: ~100k changes a day × 2 processes = 200k reads ≈ **$0.06 a day**. A server listener that reconnects re-reads its whole result set (Firestore bills a fresh query after a disconnect), so a flapping connection costs $0.15 a time | **the cheaper path**, no new infrastructure; but each process still holds the whole index (257 MiB at 100k accounts), so it does not fix memory |
| **Memorystore (Redis)** | the index lives in Redis: armed alerts in a hash per symbol, the lease as `SET NX PX`; processes hold nothing | [Memorystore pricing](https://cloud.google.com/memorystore/docs/redis/pricing), Iowa: Basic M1 (1–4 GiB) **$0.049 per GiB-hour** ≈ **$36/month for 1 GiB**; Standard (replicated, failover) M1 **$0.064** ≈ **$47/month**. A VPC path from the VM is needed | **chosen at two processes**, because `deploy/README.md` already names Memorystore as the shared cache the second process will need. The index rides along for one more key space, and memory stops being per process |

**Thresholds:**

- **Now (one process):** in-memory index, write-through. Memory: 26 MiB at
  10k accounts.
- **At a second process, for any reason:** Redis (Standard, ~$47/month),
  because the upstream cache moves there too. If the second process comes
  *before* the cache needs sharing, the listener path is the stopgap.
- **At about 1M alerts (200k accounts), whatever the process count:** the
  in-process index would be **~512 MiB per process** (measured 540 B/alert),
  a quarter of the e2-small's 2 GB beside a ~2,000-entry cache. That alone
  moves it to Redis.

### The scaled architecture on Google Cloud

The owner asked what this looks like if it is designed for scale on Google
Cloud. The lead's sketch, the lower half of
[Meridian Alerts Mechanism](https://claude.ai/artifact/VvAFHXFtJWwQ1fUuJFNgN3),
is the starting point. It is checked here, and corrected where it was
wrong.

**The flow does not change.** The system gets prices, checks them against
alerts, records what fired, then delivers it. At scale each step becomes its
own service, joined by queues, so each step can grow, fail and be replaced on
its own.

```
Cloud Scheduler ─▶ price poller (Cloud Run, max 1 instance) ─▶ Cloud NAT, one static address ─▶ Nasdaq
                        │                                      (stage 3: a licensed stream replaces both)
                        ▼
                Pub/Sub topic `prices`: one message per 20-symbol batch, each sample with its own time
                        │  push subscription
                        ▼
                evaluator (Cloud Run, autoscaled) ── ZRANGEBYSCORE ─▶ Memorystore: alert index · cache · gate
                        │  Firestore transaction: fire only if still `armed`
                        ▼
                Cloud Tasks `email` and `push` queues (rate = provider's) ─▶ notifier (Cloud Run) ─▶ Resend · Web Push

Firestore `users/*/alerts/*` ── Eventarc ─▶ indexer (Cloud Run) ─▶ Memorystore    (plus a rebuild job)
Web and API (Cloud Run, autoscaled) ─▶ Firestore, Memorystore (unread counts, the shared cache, the gate)
```

**What each piece is for, and what was checked:**

- **Price poller.** Cloud Run with `max-instances=1` and `concurrency=1`. That
  setting *is* the single-flight rule: a second scheduler call cannot start a
  second tick. It keeps the 30-batch ceiling, the rotation and the 45 s
  budget. It publishes each batch with every sample's own `lastTradeTimestamp`.
- **Cloud NAT on one static address.** Cloud Run reaches the VPC by Direct
  VPC egress, which Memorystore needs anyway, and leaves through the NAT
  gateway. Every instance of every service then looks to Nasdaq like the one
  client it is today. **The design will not spread requests over several NAT
  addresses to stay under Nasdaq's limits.** That is evading a rate limit by
  another name. The honest way past one address is a licensed feed (stage 3).
- **Pub/Sub `prices`.** This is the seam that lets stage 3 swap the source.
  Pub/Sub delivers at least once and, without ordering keys, in any order. That
  is safe here for two reasons. A crossing is judged against the side the
  alert was armed on, not against the previous sample. And the evaluator keeps
  each symbol's newest sample time in Memorystore and drops an older one, the
  "nothing new" rule from section 4.
- **Evaluator.** Cloud Run, autoscaled, on the push subscription. For each
  sample it asks Memorystore for the alerts that sample crosses:
  - `above:SYM` and `below:SYM` are sorted sets scored by level. Every
    triggered alert is `ZRANGEBYSCORE above:SYM -inf <px>` (or
    `below:SYM <px> +inf`), O(log n + k), as the sketch says.
  - **Session moves need two more sets the sketch left out**, `moveUp:SYM`
    and `moveDown:SYM`, scored by threshold percent.
  - Earnings and Signal Read alerts are not price-driven. They stay daily
    passes that scan their own small sets.
  - Each hit is recorded in **a Firestore transaction that fires only if the
    alert is still `armed`**. That is what makes the evaluator idempotent
    under redelivery, and what stops a just-deleted alert that the index has
    not dropped yet. A second message for the same symbol a moment later
    matches the same alert, reads `fired`, and does nothing. The duplicate
    costs one read.
- **Cloud Tasks**, one queue per channel. A queue's `maxDispatchesPerSecond`
  goes up to 500 (Cloud Tasks' own default, in its
  [queue docs](https://cloud.google.com/tasks/docs/configuring-queues)).
  Email is set to 8 tasks a second, one Resend batch of 100 each. Push is set
  to 100 a second. Retries use the queue's backoff. **Correction: Cloud Tasks
  has no dead-letter queue.** Its docs say that once a task has been tried
  `maxAttempts` times and `maxRetryDuration` has passed, "no further attempts
  are made, and the task is deleted". So the dead-letter path is ours: the
  notifier reads `X-CloudTasks-TaskRetryCount`, and on the last attempt it
  writes `failed` with the provider's words to the outbox entry and returns
  `200`. The record of a dead letter is the outbox, as in v1. (Pub/Sub has
  real dead-letter topics, but no dispatch rate limit, and the rate limit is
  the reason to use a queue here.)
- **Notifier.** Cloud Run. It sends through Resend and Web Push, with the
  notification id as the idempotency key.
- **Index sync: Eventarc to an indexer.** Verified: Eventarc's Firestore
  triggers take a **path pattern** with one-segment wildcards. The docs give
  `users/{userId}` and `users/**` as examples, so `users/{uid}/alerts/{alertId}`
  matches every alert. It is not a collection-group query, but alerts live at
  one fixed depth, so it does not need to be. The trigger must be in the
  database's region (`us-central1`). Two things the sketch did not say:
  - **Events arrive at least once and unordered**, like Stripe's webhooks. So
    the indexer applies an event only if the document's `updateTime` is newer
    than what Memorystore holds for that alert: billing's `supersedes`, again.
  - Seconds can pass between a write and the index catching up. That is
    harmless in both directions. A new alert cannot fire on the price it was
    sided against anyway. A deleted or paused one is stopped by the
    transaction's `armed` check.
  - A **rebuild job** (a Cloud Run job) reloads the index from one
    collection-group query when Memorystore is new or was flushed. At 500,000
    alerts that is 500k reads, $0.15, and a few minutes without evaluation,
    which are recorded as a gap.
- **Memorystore** holds the alert index, the upstream cache, the unread
  counts and **the Nasdaq gate as a shared token bucket**, a short Lua script
  doing what `gate.ts` does in-process. **One addition to the sketch:** the
  gate's *cool-down* must be shared as well as its rate. A `403` seen by any
  instance has to close the gate for all of them, or ten instances each send
  their own probe into a block. **Standard tier, not Basic.** Basic loses
  everything on a restart, and losing the gate's state and the index at once
  means minutes of unevaluated alerts.
- **Web and API.** Cloud Run. **One correction:** `deploy/README.md` left
  Cloud Run because the cache refreshes stale entries *after* the response
  has gone, which needs CPU between requests. With the cache in Memorystore
  that still holds. The web tier runs with **instance-based billing** (CPU
  always allocated) and `min-instances=2`, which is also the uptime reason
  for stage 2. It answers the bell's unread count from Memorystore.
- **Cloud Monitoring** alerts on:
  - tick lag: the newest sample's age, from a log-based metric;
  - queue depth on both Cloud Tasks queues;
  - outbox entries marked `failed` per hour;
  - the evaluator's rotation interval;
  - Nasdaq cool-downs.

  These are a handful of log-based metrics, too small to change the totals
  below. They are not priced separately here.
- **Stage 3, the stream.** A licensed feed's websocket consumer needs a
  long-lived outbound connection, so it is an instance-billed Cloud Run
  service with `min-instances=1`. It reconnects on every revision. It must
  **not** publish every trade. It conflates to each symbol's latest price
  once a second and publishes only symbols that moved, in messages of a few
  hundred samples. That is a few GB a day of Pub/Sub, a few dollars a month.
  The poller is retired, and the evaluator does not change.

**Prices** (Google's pricing pages, `us-central1`, read on 30 October 2026):

| Service | Price |
| --- | --- |
| [Memorystore for Redis](https://cloud.google.com/memorystore/docs/redis/pricing) | Basic M1 (1–4 GiB) $0.049 / GiB-hour; Standard M1 $0.064 / GiB-hour. So 1 GiB is **$36** Basic or **$47** Standard a month; 3 GiB Standard is $140 |
| [Memorystore for Valkey](https://cloud.google.com/memorystore/docs/valkey/pricing) | per node: shared-core-nano (1.4 GB) $0.0318 / hour, about $23 a month, $46 with one replica; standard-small (6.5 GB) $0.1425 / hour, about $104 |
| [Cloud Run](https://cloud.google.com/run/pricing) | instance-based: $0.000018 / vCPU-s and $0.000002 / GiB-s, so a 1 vCPU / 1 GiB instance always on is **~$52.60 a month**; free 240k vCPU-s and 450k GiB-s a month. Request-based: $0.000024 / vCPU-s active, $0.40 per million requests after 2M free; idle min-instance time $0.0000025 / vCPU-s |
| [Cloud NAT](https://cloud.google.com/nat/pricing) | gateway $0.0014 / hour per VM instance using it (capped at 32); **$0.045 / GiB processed**; each NAT address $0.005 / hour (**$3.65 a month**, [VPC pricing](https://cloud.google.com/vpc/network-pricing)) |
| [Pub/Sub](https://cloud.google.com/pubsub/pricing) | first 10 GiB of throughput a month free, then $40 / TiB; **a minimum of 1 KB is billed per request** |
| [Cloud Tasks](https://cloud.google.com/tasks/docs/pricing) | first 1M billable operations a month free, then $0.40 per million (chunked at 32 KB) |
| [Eventarc](https://cloud.google.com/eventarc/pricing) | events from Google sources **$0**; first 50,000 chargeable events a month free; the Pub/Sub transport billed at Pub/Sub rates |

**Stage 2, per month** (modelled; the in-process cache is assumed to need
about 1 GiB in Memorystore at 10k accounts and 3 GiB at 100k):

| | 10k accounts | 100k accounts |
| --- | --- | --- |
| Memorystore for Redis, Standard | 1 GiB: $47 | 3 GiB: $140 |
| Cloud Run web, instance-based, 1 vCPU / 1 GiB | 2 always on: ~$100 | ~4 on average: ~$205 |
| Cloud Run poller, evaluator, notifier, indexer (request-based) | within the free tier | ~$15 |
| Cloud NAT: gateway, one address, ~1 GiB a day of upstream traffic | ~$8 | ~$12 |
| Firestore (section 11's table) | ~$1 | ~$19 |
| Pub/Sub, Cloud Tasks, Eventarc | $0 (free tiers) | ~$2 |
| Cloud Scheduler, Monitoring | ~$0.20 | ~$0.20 |
| The e2-small VM it replaces | −$17 | −$17 |
| **Total, excluding email** | **~$140** | **~$375** |
| Email (Resend) | $170 | $1,150 |
| **Total, including email** | **~$310** | **~$1,525** |

(The VM's own line, about $17 a month, is saved because stage 2 retires it.)
The sketch's "$150–250 before email" holds at 10k accounts. Its
"Memorystore about $70 with failover" is high: Standard M1 at 1 GiB is $47, or
$46 for a two-node Valkey nano. At 100k accounts the total is dominated by
email at three to one. **Stage 3's feed would be the largest line by far**:
about $4,500 a month for Massive's business plan plus a real-time expansion,
before exchange fees.

**Stages:**

1. **Now, on the VM (v1).** The design in sections 1 to 10, plus three seams
   in code, so that stage 2 replaces implementations rather than rewriting
   the rules (build plan, PRs 1, 3 and 4):
   - **`PriceSource`**: `sample(symbols, deadline) → PriceSample[]`, each with
     its own `at`. v1 is the batch quote through the gate. Stage 2 publishes
     the same samples to Pub/Sub. Stage 3 is a stream.
   - **`AlertIndex`**: `symbols()`, `crossed(symbol, sample)`, `upsert`,
     `remove`, `rebuild`. v1 is the in-process maps. Stage 2 is Memorystore
     sorted sets with the same answers. A test suite runs against both.
   - **`NotificationQueue`**: `enqueue(delivery)` and a drain. v1 is the
     Firestore outbox drained in-process at each channel's rate. Stage 2 is
     Cloud Tasks with the outbox kept as the record.

   Two existing pieces already have the right shape and only need an
   interface, not a rewrite: the gate, whose `Gate` class becomes a shared
   token bucket, and the single-flight rule, which becomes a lease. The rules
   in `domain/alerts.ts` are pure, and no stage touches them.
2. **At about 10k accounts, or when a second instance is needed for uptime or
   CPU, whichever comes first.** Memorystore (Standard), Cloud Run with Cloud
   NAT and Direct VPC egress, Pub/Sub, Eventarc and the indexer, and Cloud
   Tasks. This is `deploy/README.md`'s "When to go back": a shared cache is
   what makes Cloud Run worth paying for again. About $140 a month before
   email at 10k accounts.
3. **When Nasdaq is the limit.** That is rotation over two minutes on most
   days, or a cool-down the ledger ties to the evaluator. A licensed stream
   publishes the same samples, and the poller is retired. Note that this
   trigger (about 1.5k–2k accounts, modelled) can arrive *before* stage 2's.
   Stage 3 does not need stage 2 first: a stream consumer can run on the VM,
   behind the same `PriceSource`.

**What in the sketch was wrong or missing, in one list:**

1. Cloud Tasks has no dead-letter queue. A task is deleted after its last
   attempt, so the dead-letter record is the notifier's write to the outbox.
2. Eventarc delivers at least once and unordered. The indexer needs the
   `updateTime` guard, or a stale event can re-arm a fired alert in the index.
3. The Nasdaq gate's cool-down must be shared, not only its rate.
4. Session-move alerts need their own sorted sets. Earnings and Signal Read
   alerts are not price-driven at all.
5. The web tier needs CPU always allocated, which is instance-based billing.
   That was the reason the app left Cloud Run, and it still applies.
6. Memorystore Standard at 1 GiB is $47 a month, not about $70.
7. Stage 3's trigger can come before stage 2's. Paying for a feed does not
   require the Cloud Run architecture.
8. A stream consumer must conflate trades before publishing. One Pub/Sub
   message per trade across 6,000 symbols would make Pub/Sub the expensive
   line.

### What to build now, and what to defer

| Build in v1 | Why now |
| --- | --- |
| Union-of-symbols batching, the 30-batch ceiling, rotation, `checkedAt` on the wire | without it the evaluator is a Nasdaq risk at the first few hundred symbols |
| Single-flight and the 45 s time budget; scheduler with no retries | an overlapping tick would double-fire; it costs a dozen lines |
| The outbox and a paced send queue, with backoff and `failed` | email is in v1, and a mail provider's `429` must never decide whether an alert fired |
| Payload-less push | cheapest correct push; the herd is small at v1 size |
| The in-process index | the cheapest index that works on one VM |
| The three seams, `PriceSource`, `AlertIndex` and `NotificationQueue`, each with one v1 implementation | stage 2 then replaces implementations without touching the rules; an interface costs little now and a rewrite costs a lot later |

| Defer | Until |
| --- | --- |
| Encrypted push payloads | a burst of ~5,000 pushes |
| Stage 2 on Google Cloud: Memorystore, Cloud Run with NAT, Pub/Sub, Eventarc, Cloud Tasks | about 10k accounts, or a second instance for uptime |
| A licensed streaming feed | rotation over two minutes on most days, or a cool-down caused by the evaluator |
| Raising the Resend rate limit | sustained mail bursts over ~50,000; Resend raises it on request |
| Firestore write pacing beyond the queue's 400/s | a burst large enough to see it, about 25k fires |

## 12. Open decisions for the owner

**Moot: the design was declined on 31 October 2026.** The decisions are kept
as they stood, in case it is reopened.

Each with the recommendation this design is drawn to. Decided already and
not reopened: **email is in v1 alongside Web Push** (owner, 30 October 2026).

1. **v1 condition set.** Price level, session move, earnings (upcoming and
   reported), and Signal Read side on Pro. *Recommended as listed.* The cheap
   v2s are insider buys (Pro) and the FOMC decision (from the Macro view).
2. **Cadence.** Every minute in the regular session, rotating past 600
   symbols; no extended hours. *Recommended.* The alternative, every five
   minutes, would cut Nasdaq load by five and make "fired at 14:32" up to five
   minutes late, which for a level alert is the product being slow.
3. **Email on free accounts.** Email is the one cost that grows linearly with
   accounts: about **$0.02 per account per month** at Resend's overage price
   for the modelled 25 mails, and at most **$0.10** for an account that hits
   the cap every session day (105 mails). The options:
   - (a) **Free gets email, capped at five a day.** *Recommended.* The owner
     chose email because it reaches every phone, and that reason is strongest
     for exactly the free reader on an iPhone. The cap bounds the worst case
     at a dime a month. Push and the bell are uncapped.
   - (b) Free gets one daily digest after the close. This is cheaper, but a
     price alert that arrives at 16:30 is not an alert.
   - (c) Email is Pro-only. This makes the iPhone free tier bell-only, which
     defeats the owner's reason for adding email.
4. **Free and Pro limits.** *Recommended: 5 free, 100 Pro; Signal Read alerts
   Pro-only.* A lower free number (1–3, TradingView's habit) would make the
   feature a sales page. A higher one costs little but takes the lever away.
5. **Lapse.** *Recommended: pause, never delete.* The oldest five non-Signal
   alerts stay armed.
6. **Price-level expiry.** *Recommended: 90 days*, shown, renewable by
   re-arming. Alternatives: none (TradingView Premium's open-ended), or 30.
7. **Re-arming levels.** *Recommended: one-shot only in v1.* A re-arming level
   with a visible 0.5% band can come later if asked for.
8. **Phone surface.** *Recommended: the avatar carries the unread dot and
   opens an account sheet holding the inbox, the channel settings and Sign
   out.* The alternative is drawing the bell below 768. The top bar has 8px
   to spare at 360, so that would mean dropping something the owner chose to
   keep.
9. **Signed-out.** *Recommended: alerts need an account,* and the popover
   says why.
10. **The Signal Read rule.** *Recommended: fire on a change of side only*
    (the sign of the step), read once at the close, never on a read with a
    failed input. The alternative, any change of stance phrase, would fire on
    "tilt" becoming "lean", which the read itself calls the same side.
11. **Email provider.** *Recommended: Resend*, at $20 a month from the first
    busy day. Postmark is the alternative if deliverability is the first
    complaint. Both sit behind the `Mailer` port.
12. **The feed upgrade.** *Recommended: not now; decide at the trigger in
    section 11* (rotation over two minutes on most days). Massive's business
    licence plus a real-time expansion is about $4,500 a month before exchange
    fees. That is a business decision about the terminal's licensing as much
    as about alerts.
13. **When to move to Google Cloud's stage 2** (section 11, "The scaled
    architecture"). *Recommended: at about 10k accounts or when a second
    instance is needed, about $140 a month before email at 10k.* It brings
    Memorystore Standard, Cloud Run with one NAT address, Pub/Sub, Eventarc
    and Cloud Tasks. Until then, v1 ships the three seams so the move swaps
    implementations rather than rewriting the rules. Snapshot listeners are
    the stopgap if a second process comes earlier.
