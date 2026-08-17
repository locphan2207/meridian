# Monetization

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
| 15-min delayed equities | UTP display rights $250/mo + $250/yr admin, no per-user fee | ~$3,250 | Distributor agreement |
| Real-time, single venue (IEX) | $500/mo, no subscriber classification | ~$6,000 | Light |
| Options chain, live or delayed | OPRA redistributor base, flat regardless of user count | ~$18,000 | Monthly subscriber reporting |
| Real-time consolidated | SIP redistribution plus per-user charges | $120,000+ | Heavy |

We are currently at the bottom of that table without a licence for any of it.
The Cboe scrape is the sharpest exposure — the delayed-quote pages prohibit
auto-extraction outright and Cboe blocks the IPs of parties who do it.

## The read already runs on daily bars

`CheckInput` in `domain/checks.ts` takes `daily: ApiBar[]`, commented "Daily
bars. Never the toolbar's range." Trend, RSI and MACD read daily closes by
design. Of the rest: short interest is published fortnightly with a settlement
date, analyst targets move on coverage changes, crowd sentiment is a sample of
recent messages. None are intraday quantities.

**Only the implied-vol check needs options data** — and it is the one already
labelled as measuring something other than its usual name. Drop or defer it and
The read is fully licence-free. Conviction already divides by the checks that
answered, so a six-check read is a shape the product handles natively.

The differentiated asset sits entirely in the exempt tier. What needs expensive
licensing is the commodity half: the live ticker, the intraday chart, the chain.

## The floor, and why free users are affordable

| Line | Note | Year one |
| --- | --- | --- |
| EOD + fundamentals vendor | Commercial licence with display rights. EODHD's tiers run €19.99–99.99/mo; comprehensive daily OHLC generally $10–50/mo. Exchange fees are $0 at T+1, so this is a vendor bill, not a licence. | ~$700 |
| Cloud Run | Lower than before: T+1 means no 20-second poll, the largest per-user request cost. | ~$400 |
| Identity Platform + Firestore | Free below 50k MAU; watchlists are kilobytes. | ~$100 |
| Terms, privacy, disclaimer | One-off, cheaper without a redistribution agreement to paper. | ~$400 |
| **Floor** | Down from ~$10,600 | **~$1,600** |

`server/cache.ts` is keyed per upstream read — `company:AAPL`, `screen:row:AAPL`
— not per session. Ten thousand people watching one name is one upstream read,
which is why cadence is "a property of the server rather than of how many
browsers are open". The marginal cost of a free user is a few Cloud Run requests.
Most products cannot afford a generous free tier; this one can.

## The simplest path: side project → side income

**Year 1: Experiment (free)**

Launch with no paywall at all. The terminal is already public (`hooks.server.ts`
has no gate), so open it up:

| What | Details |
| --- | --- |
| **Free tier** | Everything: the read, screener, map, watchlist, daily bars, search. No account needed. |
| **Monetization** | None. Just a "support the project" link if you want donations (optional). |
| **Infrastructure** | Use free tiers: Vercel, Firebase free (50k users included), Tiingo/Finnhub freemium for EOD data. |
| **Expected cost** | $0–200/year (only if you exceed free tier limits). |
| **Expected users** | 200–500 free users organically (Twitter, Reddit, word-of-mouth). |
| **Expected revenue** | $0. Maybe $20–100 if people donate. |

**Why this works:** You're building for yourself. Others join. No pressure to
monetize because your cost is near zero and expectations are low.

**Year 2: Archive becomes valuable**

After 3–6 months of data, the read archive is a real asset. That's when you add
one optional tier:

| What | Details |
| --- | --- |
| **Free tier** | Everything, unchanged. |
| **Support tier** | $5–20/year, access to full archive + alerts. No other features locked. |
| **Expected outcome** | 5–50 paying supporters (1–10% of free base). |
| **Revenue** | $25–1,000/year. |
| **Status** | Now covers infrastructure. Becomes side income. |

**Year 3+: Passive income**

- 1,000–2,000 free users
- 50–300 paying supporters
- Revenue: $250–3,000/year
- Real supplementary income with zero ad spend
- Archive compounds; new users want to subscribe to get 12+ months of data

## What you don't need yet

- Complex tiering
- Payment processing infrastructure (use Stripe Checkout or Buy Me A Coffee)
- Advertising
- Venture funding
- Break-even math
- Multiple pricing strategies

Just build something good, let it grow slowly, and if people want to support it,
give them a way to.

## What "end-of-day" means

The price on screen is yesterday's close, not live. The status chip gains one
state: `EOD PX` (in addition to `DELAYED PX`, `LIVE PX`, `FEED ERROR`).

Consequence: the map shows prior session's moves, the screener sorts on
yesterday's figures. Everything else unchanged: The read, the checks, the
watchlist, the logic, the conviction count.

**Don't hide this.** Label the cadence everywhere it appears. Users should know
they have end-of-day data. That's the honest pitch, and it's the reason the
paid tier exists (for live data later, if it ever does).

## Legal notes (before you launch)

The read is investment advice in substance; the shelter is the publisher's
exclusion under *Lowe v. SEC* 472 U.S. 181 (1985) — the advice must be **general
and impersonal** and published regularly. Seeking Alpha's 2024 outcome confirms
this can work.

**One trap:** Personalization risks the exclusion. Sell access to the signal
(more symbols, history, alerts, exports), not adaptation of it. An alert on a
symbol *you* chose is fine; a recommendation weighted by *your* portfolio is not.

Before launch, have a lawyer read your terms, disclaimer, and the "what is The
read?" text on the marketing page. Not required day 1, but do it before taking
money.

## What to do first

**Step 1: Swap to T+1 data (Phase 1 in CLAUDE.md)**

Replace Cboe, Nasdaq, CNN with one EOD vendor (Tiingo $10–20/mo, EODHD, Finnhub).
- Add `EOD PX` status to the chip
- Defer/drop the IV check (implied vol needs options data)
- Retire the 20-second poll
- This is a `lib/server/sources/` change; nothing above it moves

**Step 2: Launch free**

Deploy with Vercel free tier. No paywall, no Stripe yet. Just the terminal, open
to everyone.

**Step 3: Build the archive**

Store the daily read per symbol immediately. This is what makes the paid tier
valuable in year 2. A row a day, the one asset that cannot be backfilled.

**Step 4: After 3–6 months, add one payment option**

Once you have 3–6 months of reads stored, add a "Support the project" button
(Stripe Checkout or Buy Me A Coffee). Price at $5–20/year. This unlocks:
- Full archive access
- Stance-flip alerts
- CSV export

Don't gate anything else. The value is the history and the signal.

**Future tiers** (only if organic traction proves it's worth the work):
- $15–20/yr Premium: Full screener hydration, unlimited alerts, watchlist sharing
- $1/mo Live: 15-min delayed intraday chart (only if revenue justifies $3,250/yr
  licensing cost)

## Why T+1 data is your moat

Most stock terminals need live data licensing (~$120k/year). Meridian doesn't.
Data 24+ hours old is exempt from exchange licensing and OPRA fees entirely.

This means:
- Your floor is ~$1,600/year (vendor + cloud + database), not $10,600+
- Free users scale with zero marginal cost (per-symbol caching)
- You can stay free forever and survive on a small number of supporters
- The archive compounds: day 2 you have 1 day of reads, day 365 you have 365

That exemption is not a loophole. It's in OPRA's own fee schedule.

## References

- T+1 exemption details: [OPRA fees, marketdata.app](https://www.marketdata.app/education/options/opra-fees/)
- Exchange fees and licensing: [Databento](https://databento.com/blog/understanding-exchange-fees)
- Data vendors (freemium tiers): [Tiingo](https://www.tiingo.com/about/pricing), [Finnhub](https://finnhub.io/pricing-startups-and-enterprise)
- Publisher's exclusion (*Lowe v. SEC*): [Seeking Alpha 2024 outcome](https://www.gtlaw.com/en/insights/2024/8/no-need-for-seeking-alpha-to-seek-registration)
