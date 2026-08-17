# Monetization

Research, August 2026. What Meridian could charge for, what that costs, and what
has to change first. Estimates from published list prices — not quotes, and not
legal advice.

**The read:** go end-of-day, keep it free and public with no signup, and charge
$36/year for the archive and alerts. At T+1 the exchange licensing disappears
entirely, the cost floor drops to about $1,600/year, and free users cost
essentially nothing. Six of seven checks already run licence-free; only the
implied-vol check blocks.

> **Revised.** The first pass priced a near-real-time terminal and arrived at
> $19–29/month against a ~$10,600 floor. That price was too high, and the fix is
> not a smaller number — it is a smaller *floor*. Charging less against a fixed
> cost only pushes break-even further out.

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

## Packaging: cheap bootstrapping strategy

The terminal is already public with no account required, and `hooks.server.ts`
has no gate. That is the lowest-friction funnel there is, and it is shipped.

**Strategy: Start cheap to acquire users fast, graduate tiers as product matures.**

| Tier | Price | Holds |
| --- | --- | --- |
| **Free** | $0, no account to look | The read (six checks), screener, map, watchlist, prior-session close and daily bars. Account only to sync or export. |
| **Early Supporter** | **$1–2/yr** | Archive of past reads (your signals in one place), stance-flip alerts, CSV export. No paywalls, just a tip jar entrance. |
| **Premium** *(later)* | $5–10/yr | Full screener column hydration, unlimited alerts, advanced filters, watchlist sharing. |
| **Live** *(much later)* | ~$1/mo | 15-minute delayed intraday, the live feed and intraday chart. |

**Bill annually by default.** Card fees are ~2.9% + $0.30, brutal at low prices:
- $1/year: keep ~$0.97 (97% net)
- $2/year: keep ~$1.94 (97% net)
- $1/month: keep ~$0.87/month (87% net), so $10.44/year

The $1–2/year tier is deliberately cheap: it's not a revenue target, it's a foot
in the door. Purpose is to build paying-user momentum and get users invested
before raising.

## Break-even at cheap prices

Still ~$1,600/year fixed costs. Here's what that means:

| Price | Net/yr | Subs to break even | Free users at 2% conversion |
| --- | --- | --- | --- |
| $1/yr | $0.97 | 1,649 | ~82,500 free users |
| $2/yr | $1.94 | 825 | ~41,250 free users |
| **$3/yr** | **$2.91** | **550** | **~27,500 free users** |
| $5/yr | $4.84 | 330 | ~16,500 free users |
| $10/yr | $9.70 | 165 | ~8,250 free users |

These look large until you realize:
- Each number is achievable with one viral signal or newsletter mention
- The marginal cost of each free user is ~pennies (per-symbol caching)
- You only need one order of magnitude: 27k free users is realistic for a
  bootstrapped product with good UX and word-of-mouth
- Launch free, add $1 tier once you have ~5k users, then $3–5 tiers. Growth
  drives itself.

**The constraint is distribution, not price.**

## Why cheap works for bootstrapping

The old pricing ($36/yr) asked: "How many paying users will keep this alive?"
The new pricing ($0–2/yr) asks: "How many people can I get to try this?"

Three things flip:

1. **Conversion rates rise dramatically.** Moving from $36 to $1 can move
   conversion from 2% to 5–10% because the barrier drops from "is this worth
   paying for" to "do I like this enough to buy the creator a coffee." A 5k
   free-user base converts to 250–500 paying subscribers at $1 instead of
   100–150 at $36.

2. **Freemium cohort grows faster.** No-signup landing page + free tier +
   word-of-mouth + newsletter effect + Reddit/HN go farther when the pitch is
   "try this free stock terminal" than when it's "try this $3/month stock
   terminal." Viral coefficient gets better.

3. **You're building while surviving.** Revenue at $1–2/yr from 5k users is
   enough to cover ~10% of the floor. That's not nothing: it's seed funding
   without a seed round. Use those 10–20k users to drive product, build the
   archive (defensible), get to 50k free users organically, then raise tiers.

The trap: **Do not stay at $1 forever.** It's a landing price, not a business
model. Once you have users, tiers, and features, raise to $5–10 for new users
and grandfather the $1 crowd. Annual cohort is another lever: "2026 users pay
$1, 2027 users pay $3, 2028 users pay $5" lets you graduate without one price
war.

## What we give up, stated plainly

The price on screen is yesterday's close. The status chip already reports
provenance (`DELAYED PX`, `LIVE PX`, `FEED ERROR`), so it gains one more state —
`EOD PX` or `PREV CLOSE` — and the dotted underline meaning "real but not
current" now covers most of the surface.

Degrades: the map shows the prior session's moves, the screener sorts on
yesterday's figures, the live feed and intraday chart go behind the paid tier.
Does not degrade: The read, the conviction count, the checks, the screener logic,
the watchlist, search.

**Do not paper over this.** A terminal showing stale prices without saying so is
exactly the failure the data migration existed to fix. Label the cadence
everywhere it appears, and say on the marketing page that the free tier is
end-of-day.

## Regulatory posture

Unchanged from the first pass. The read states an opinion, which is investment
advice in substance; the shelter is the publisher's exclusion under *Lowe v.
SEC*, 472 U.S. 181 (1985) — the advice must be **general and impersonal** and of
regular circulation. Seeking Alpha's 2024 outcome confirms a modern quantitative
platform can hold it.

**The trap:** personalization is the natural premium feature and is exactly what
risks the exclusion. Sell *access* to the signal — more symbols, history, alerts,
exports — not *adaptation* of it. An alert on a symbol the user chose to watch
stays impersonal; a recommendation weighted by their portfolio does not.

Keep a disclaimer wherever a stance renders, make no performance or backtest
claims for the checks unless substantiable, and avoid "buy"/"sell" language — the
existing stance vocabulary is the right register. A securities lawyer should read
the terms before launch.

## Sequence: from launch to sustainable

**Phase 0, a weekend.** Add a `LICENSE` — there is none, so every other option is
undecided. Restore the TradingView attribution, or drop the widget; on a T+1
product an embedded live chart is the odd one out anyway. Terms, privacy,
disclaimer.

**Phase 1, the swap.** One EOD-and-fundamentals vendor with a commercial licence
replaces Cboe, Nasdaq and CNN. Retire the 20-second poll. Add the `EOD PX`
provenance state. Defer or drop the IV check. The client should not notice:
`lib/data/` is a wire contract and `lib/domain/` has no I/O, so this is a
`lib/server/sources/` change and nothing above it moves. **Launch as free and stay free.**

**Phase 2, from day one, for free.** Store the daily read per symbol
immediately. A row a day, the one asset that cannot be backfilled, and what makes
an archive worth something. Build it while everything is free and you're ramping
users; this is your defensible asset.

**Phase 3, launch $1–2 tier when you hit ~5k users.** `plan` on `StoredAccount`,
enforced in the API routes. Offer archive access + alerts. Stripe's webhook
writes through the same `AccountStore` port, testable against in-memory driver.
At $1–2, conversion may be 5–10% (much higher than $36 because the barrier is
nil). Expect 250–500 paying users from a 5k free base. **That's $2,500–10k/year
in revenue, which funds more of the floor.**

**Phase 3b, optional: donations.** Stripe Checkout or Buy Me A Coffee for
"tip the builder" at any amount (suggested $3). Do not frame this as payment
for access. Some users tip out of goodwill; many don't. Either way, it signals
you're not venture-backed and you're listening to users.

**Phase 4, $5–10 tier as you add premium features.** Full screener hydration,
unlimited alerts, watchlist sharing, better export. This is for users who've
tried the free tier and are now paying for convenience or features.

**Phase 5, live data tiers only if marginal revenue justifies it.** Delayed
intraday at ~$3,250/yr needs ~550 customers at $5/yr, or 165 at $10/yr. That's
real but not automatic. Option chain is ~$18,000, needs ~1,850 customers at $10/yr
— only attempt this if you've proven the product sticks and you have momentum.
Use it to grow rather than survive.

## Sources

- Stock market data licensing — what is exempt, delayed UTP and IEX display costs — [marketdata.app](https://www.marketdata.app/education/stocks/stock-market-data-licensing/)
- OPRA fees and licensing, including the historical exemption — [marketdata.app](https://www.marketdata.app/education/options/opra-fees/)
- Exchange licence fees and how distribution is assessed — [Databento](https://databento.com/blog/understanding-exchange-fees), [Databento](https://databento.com/blog/introduction-market-data-licensing)
- Commercial vs personal licence, redistribution rights — [EODHD](https://eodhd.com/financial-apis/commercial-vs-personal-license-use), [EODHD terms](https://eodhd.com/financial-apis/terms-conditions)
- Vendor pricing — [Tiingo](https://www.tiingo.com/about/pricing), [Intrinio](https://intrinio.com/pricing), [Finnhub](https://finnhub.io/pricing-startups-and-enterprise)
- Cboe delayed quote access restrictions — [cboe.com](https://www.cboe.com/delayed_quotes/cboe)
- *Lowe v. SEC*, 472 U.S. 181 (1985) — [Justia](https://supreme.justia.com/cases/federal/us/472/181/); applied — [Greenberg Traurig](https://www.gtlaw.com/en/insights/2024/8/no-need-for-seeking-alpha-to-seek-registration)
- Competitor pricing — [Finviz Elite](https://www.stockbrokers.com/review/tools/finviz), [Koyfin](https://www.koyfin.com/blog/best-stock-charting-software/)
