# Monetization

> **Updated 29 December 2026 — superseded in part by [design/plus.md](design/plus.md) and [design/realtime-prices.md](design/realtime-prices.md).**
> - **Billing architecture:** Meridian Plus ($2/month or $20/year, gating Earnings, Ownership, Macro, Congress, Notes, and Watchlists 3–10 while keeping quotes and charts free) is now built and stays dormant until Stripe keys are set ([design/plus.md](design/plus.md), [docs/accounts-and-billing.md](docs/accounts-and-billing.md)).
> - **Real-time prices & display licensing:** The August 2026 plan below proposed dropping intraday prices for T+1 end-of-day data (`EOD PX`) because licensed real-time feeds started at $6,000–$120,000+/year. Two late-2026 shifts changed that math: (1) IEX raised TOPS external distribution from $500/mo to **$1,000/mo** on 1 October 2026 (`SR-IEX-2026-18`), and (2) Tiingo launched its venue-approved derived **`24x5 Consolidated Real-time`** WebSocket firehose under **`Base Equities Redistribution` at $250/month for startups ($3,000/year, $0 exchange fees, no per-user tracking)** — bundling licensed live ticks, EOD bars, and corporate actions.
> - **Current posture:** While Stripe is off and Meridian charges nothing, Meridian runs **Path 1** (`GET /api/stream` SSE push + bounded 4-second Nasdaq Last Sale hot lane, $0/month). Before turning on live commercial Stripe revenue, see [design/realtime-prices.md §4](design/realtime-prices.md) for the commercial risk analysis, LLC ring-fencing, and the **Path 2** ($250/mo Tiingo Startup Redistribution) cutover. The August 2026 T+1 analysis below is kept as historical context.

Research, August 2026. A side-project/experiment approach to eventually building
side income from Meridian without advertising spend.

**The strategy:** Launch completely free forever. Build the archive quietly while
users accumulate organically. After 3–6 months, when the archive is defensible,
add one simple "Support the project" tier ($5–20/year). Expect 500–2,000 free
users and 5–50 paying supporters by year two. At that scale, $50–1,000/year in
side income covers infrastructure costs and becomes real supplementary revenue.

**The business model:** End-of-day data (T+1 exempt, no licensing needed), shared
caching (marginal cost per free user is near zero), organic growth (no ad spend),
compounding archive (only asset that gets better over time).

> **Key constraint:** No advertising budget. Growth is entirely word-of-mouth,
> Twitter, Reddit, HN, and personal networks. This changes break-even math: aim
> for small loyal base (50–300 paying users) instead of thousands.

## T+1 is not cheaper data. It is unlicensed data.

"Go delayed" is not the cost-saving move. Delayed data is **not** exempt —
exchanges licence any intraday or delayed feed, and OPRA's $1,500/month
redistributor fee applies to delayed options data exactly as it does to live.
Delay saves the per-user fees and none of the fixed ones.

The cliff is one full trading day. Equity prices, trades and volume at least 24
hours old can be displayed publicly with no exchange licences and no SIP
entitlements; historical options data is likewise exempt from OPRA. Past that
line there is no redistributor agreement, no subscriber reporting, no
professional/non-professional classification and no per-seat cost.

| What you show | Exchange cost | Per year | Overhead |
| --- | --- | --- | --- |
| **T+1 equities and options** | None — exempt | **$0** | None |
| **Real-time derived multi-venue (Tiingo `24x5`, Nov 2026+)** | $0 exchange fee; $250/mo Startup Redistribution vendor license | **$3,000** | None (no user forms or reporting) |
| 15-min delayed equities | UTP display rights $250/mo + $250/yr admin, no per-user fee | ~$3,250 | Distributor agreement |
| Real-time, single venue (IEX TOPS, Oct 2026+) | $1,000/mo (raised from $500/mo Oct 2026), no subscriber classification | ~$12,000 | Exchange agreement |
| Options chain, live or delayed | OPRA redistributor base, flat regardless of user count | ~$18,000 | Monthly subscriber reporting |
| Real-time consolidated | SIP redistribution plus per-user charges | $120,000+ | Heavy |

We are currently on unlicensed public web feeds without a distributor licence.
*(Update, Nov 2026: Cboe moved behind Cloudflare on 25 November 2026 and `sources/cboe.ts` was deleted; see `design/chain-from-nasdaq.md` and `design/realtime-prices.md`.)*

## Signal Read already runs on daily bars

`CheckInput` in `domain/checks.ts` takes `daily: ApiBar[]`, commented "Daily
bars. Never the toolbar's range." Trend, RSI and MACD read daily closes by
design. Of the rest: short interest is published fortnightly with a settlement
date, analyst targets move on coverage changes, crowd sentiment is a sample of
recent messages. None are intraday quantities.

**Only the implied-vol check needs options data** — and it is the one already
labelled as measuring something other than its usual name. Drop or defer it and
Signal Read is fully licence-free. Conviction already divides by the checks that
answered, so a six-check read is a shape the product handles natively.

The differentiated asset sits entirely in the exempt tier. What needs expensive
licensing is the commodity half: the live ticker, the intraday chart, the chain.

## The floor, and why free users are affordable

| Line | Note | Year one |
| --- | --- | --- |
| EOD + fundamentals vendor | Commercial licence with display rights. EODHD's tiers run €19.99–99.99/mo; comprehensive daily OHLC generally $10–50/mo. Exchange fees are $0 at T+1, so this is a vendor bill, not a licence. | ~$700 |
| Hosting | One always-on Compute Engine e2-small, ~$17/mo. Flat: traffic does not move it until the machine is full. The same process on Cloud Run was ~$570/yr — `deploy/README.md`, "Why Compute Engine". | ~$200 |
| Identity Platform + Firestore | Free below 50k MAU; watchlists are kilobytes. | ~$100 |
| Terms, privacy, disclaimer | One-off, cheaper without a redistribution agreement to paper. | ~$400 |
| **Floor** | Down from ~$10,600 | **~$1,400** |

`server/cache.ts` is keyed per upstream read — `company:AAPL`, `screen:row:AAPL`
— not per session. Ten thousand people watching one name is one upstream read,
which is why cadence is "a property of the server rather than of how many
browsers are open". The marginal cost of a free user is a few requests to a
machine that is running anyway.
Most products cannot afford a generous free tier; this one can.

## The real strategy: free until you hit the wall

**Launch with no paywall, no payment processing, nothing.**

Everything free forever:
- The terminal is already public (`hooks.server.ts` has no gate)
- No Stripe, no payment buttons, no account required
- Just deploy and use it yourself

**Infrastructure costs:**
- Compute Engine: one e2-small VM, ~$200/year (the floor table above). Not
  free, and not optional — see "Why not a free host" below
- Firebase: free tier (50k MAU, enough for years)
- EOD data vendor: a paid plan with display rights, ~$700/year. The free tiers
  of Tiingo and Finnhub are personal or internal use only and cannot feed a
  public site
- **Total: roughly $900/year in running costs before anyone pays**

**Add monetization only when you hit a limit and need to pay.**

Examples:
- Firebase hits 50k MAU → add Firestore plan ($1–10/mo)
- Traffic outgrows one machine → a larger machine type first, which is one
  restart. More machines only with a shared cache, because each process keeps
  its own and multiplies upstream load (see `deploy/README.md`)

### Why not a free host

This used to say "deploy to Vercel free tier". That predates the server-side
cache, and it no longer fits the app. Meridian's server has to be **one
long-lived process**:

- `server/cache.ts` holds every upstream answer in memory, coalesces identical
  requests and refreshes stale entries in the background. That is what keeps
  Nasdaq and Cboe, neither of which publishes a rate limit, from seeing one
  request per visitor.
- Serverless functions (Vercel, Netlify, AWS Lambda) start fresh and are frozen
  after each response, so that cache barely exists and the background refresh
  is cut off — the request stampede the cache was built to prevent.
- The hourly chatter collector and the market-hours warmers need a scheduler
  calling a server that is already up.

One small Compute Engine VM is that process, at about $17 a month, in the same
Google Cloud project as Firestore and Identity Platform, so nothing needs a key
file. Cloud Run can be made into it too, with
`--min-instances=1 --no-cpu-throttling` — which is how this first ran — but
that bills a full vCPU for every second of the month, about $47.
`deploy/README.md`, "Why Compute Engine", has the comparison and what the VM
gives up for it. Any host that keeps one process running would work; a
serverless host would not.

**When you hit the wall, add payment:**

At that point (6+ months in, probably), you'll have:
- Real user base (probably 500–2,000 free users)
- Archive that's defensible (6+ months of data)
- Proof that people use it

*Then* add a simple "Support the project" tier at whatever price covers your new costs. If Firestore is $10/mo, charge $15/year and you're covered by ~2 supporters.

**Why this works:**
- Zero pressure to monetize
- No payment processing overhead
- You're not asking strangers for money for a project you just launched
- Revenue only exists once you're paying for real infrastructure
- Users will pay once they see you're paying to keep it running

## What "end-of-day" means

The price on screen is yesterday's close, not live. The status chip gains one
state: `EOD PX` (in addition to `DELAYED PX`, `LIVE PX`, `FEED ERROR`).

Consequence: the map shows prior session's moves, the screener sorts on
yesterday's figures. Everything else unchanged: Signal Read, the checks, the
watchlist, the logic, the conviction count.

**Don't hide this.** Label the cadence everywhere it appears. Users should know
they have end-of-day data. That's the honest pitch, and it's the reason the
paid tier exists (for live data later, if it ever does).

## Legal notes (before you launch)

Signal Read is investment advice in substance; the shelter is the publisher's
exclusion under *Lowe v. SEC* 472 U.S. 181 (1985) — the advice must be **general
and impersonal** and published regularly. Seeking Alpha's 2024 outcome confirms
this can work.

**One trap:** Personalization risks the exclusion. Sell access to the signal
(more symbols, history, alerts, exports), not adaptation of it. An alert on a
symbol *you* chose is fine; a recommendation weighted by *your* portfolio is not.

Before launch, have a lawyer read your terms, disclaimer, and the "what is The
read?" text on the marketing page. Not required day 1, but do it before taking
money.

## What to build first

**Step 1: Swap to T+1 data (Phase 1 in CLAUDE.md)**

Replace Cboe, Nasdaq, CNN with one cheap EOD vendor:
- Tiingo (free tier: up to 20k API calls/day)
- Finnhub (free tier: 60 calls/minute)
- EODHD (limited free tier)

The free tiers are for building and testing only. Tiingo's says you "may not
display or share the data with another person", and Finnhub's plans are
"strictly for personal use", so the public site needs the vendor's paid plan
with display rights — the ~$700/year line in the floor table.

Changes:
- Add `EOD PX` status to the chip
- Defer/drop the IV check (needs options data)
- Retire the 20-second poll
- This is a `lib/server/sources/` change; nothing above it moves

**Step 2: Launch**

Deploy to one Compute Engine VM with `deploy/bootstrap.sh`, `deploy/provision.sh`
and `deploy/release.sh` (see `deploy/README.md`). Then open it up.

**Step 3: Build the archive**

Store the daily read per symbol immediately. A row a day, the only asset that
gets better over time and cannot be backfilled.

**Step 4: When you hit a limit, add payment**

If traffic outgrows one machine, Firebase MAU exceeds 50k, or your
data vendor's plan runs out, upgrade that service and add a simple payment
option (Buy Me A Coffee, Stripe Checkout) to cover the cost.

Until then: nothing.

## Why T+1 data is your moat

Most stock terminals need live data licensing (~$120k/year). Meridian doesn't.
Data 24+ hours old is exempt from exchange licensing and OPRA fees entirely.

This means:
- Your floor is ~$1,400/year (vendor + cloud + database), not $10,600+
- Free users scale with zero marginal cost (per-symbol caching)
- You can stay free forever and survive on a small number of supporters
- The archive compounds: day 2 you have 1 day of reads, day 365 you have 365

That exemption is not a loophole. It's in OPRA's own fee schedule.

## References

- T+1 exemption details: [OPRA fees, marketdata.app](https://www.marketdata.app/education/options/opra-fees/)
- Exchange fees and licensing: [Databento](https://databento.com/blog/understanding-exchange-fees)
- Data vendors (freemium tiers): [Tiingo](https://www.tiingo.com/about/pricing), [Finnhub](https://finnhub.io/pricing-startups-and-enterprise)
- Publisher's exclusion (*Lowe v. SEC*): [Seeking Alpha 2024 outcome](https://www.gtlaw.com/en/insights/2024/8/no-need-for-seeking-alpha-to-seek-registration)
