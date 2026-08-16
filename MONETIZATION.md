# Monetization

Research, August 2026. What Meridian could charge for, what that costs, and what
has to change first. Estimates from published list prices — not quotes, and not
legal advice.

**The read:** sell a $19–29/month subscription to an honest, explainable signal
with an archive behind it — after replacing the data underneath, and without the
live option chain until roughly fifty subscribers have paid for it. Five of seven
checks clear; the two that block are both data licensing.

## The data is the constraint, and it is not uniform

"No API key to get" is the property that breaks the day money changes hands.
Free-to-read and free-to-resell are different permissions, and charging makes us
a **redistributor** to every exchange behind these feeds. The four upstreams are
not equally exposed, which is what makes the fix surgical rather than total.

| Source | Verdict | Why |
| --- | --- | --- |
| **Cboe** delayed quotes | Prohibited | The delayed-quote pages prohibit downloading the tables "by using auto-extraction programs/queries and/or software", and state that Cboe blocks the IPs of parties who do. Already true of the free version; the enforcement mechanism is an IP ban. |
| **Nasdaq** | Unlicensed | Undocumented internal endpoints, not a published API. Delayed data may carry no usage charge under Nasdaq's policy, but redistribution requires a license regardless. Ten features depend on this one source. |
| **CNN** Fear & Greed | Replaceable | Scraped, no commercial terms on offer. Its inputs are public — rebuild it in `lib/domain/` from licensed inputs and it stops being someone else's asset. |
| **Stocktwits** | Negotiable | Unofficial API, but a commercial one exists and social sentiment is cheap next to exchange data. |
| **TradingView** | Already out | The embed terms want a `tradingview-widget-copyright` block and we drop it — `README.md` already flags this. Harmless in a side project, material in a commercial one, and the cheapest item here to fix. |

## OPRA decides the shape of the product

Displaying OPRA data externally makes you a redistributor, and the base fee is
**$1,500/month flat — one user or one million.** Delayed options data exempts you
from per-user display fees but *not* from that base. Data at least one full
trading day old is exempt from OPRA licensing entirely.

So the chain is an $18k/year toll landing at subscriber zero, on a feature that
by our own description "reads, it doesn't trade" — no ticket, no leg selection,
no order path. A viewing surface, and viewing surfaces convert poorly.

**Do not launch with a live chain.** Offer it as a T+1 historical view, which is
OPRA-exempt and still genuinely useful for skew and open-interest build, or as a
top tier that opens once subscribers fund the toll.

## Cost floor

| Line | Buys | Year one |
| --- | --- | --- |
| Intrinio Startup | Commercial use and display rights, business-wide license, no per-seat fee. Ramps $333 → $666 → $999/mo. | ~$8,000 |
| Cloud Run | One warm instance. `--min-instances=1` and `--no-cpu-throttling` are load-bearing for the cache, so idle-to-zero is not available to us. | ~$500 |
| Identity Platform | Free below 50k MAU. | $0 |
| Firestore | Kilobytes per account. | ~$100 |
| Terms, privacy, disclaimer | One-off, non-optional. | ~$2,000 |
| **Floor, equities only** | | **~$10,600** |
| OPRA, if the live chain ships | Base fee alone, independent of user count | +$18,000 |

Break-even:

| Scenario | At $19/mo | At $29/mo |
| --- | --- | --- |
| Equities only | 47 subscribers | 31 subscribers |
| With live option chain | 126 subscribers | 83 subscribers |

Forty-seven is a reachable cold start. A hundred and twenty-six usually needs
funding rather than patience. The chain is what moves us between those worlds.

## What is not a commodity

Quotes, a screener, a heat map and a chart are table stakes — Finviz Elite sells
them at $39.50/mo, Koyfin at $39 and $79, both with distribution we don't have.
Two things here aren't commodities:

**The read is explainable.** Seven independent checks, a stance, a conviction
count that divides by the checks that answered, and an `ABSENT` verdict that
excludes a check rather than scoring it neutral. The competitive set is black-box
scores. Ours can name the seven reasons and admit when three had no data.

**The epistemic discipline is a brand.** Absent means absent; reject, don't
default; provenance disclosed, never simulated — plus a public migration note
saying the previous version derived its checks from a seeded random walk. In a
category full of fabricated backtests, that is a marketing position we already
built the product to earn. Price against it, not against a feature grid.

## The models

1. **Prosumer subscription, $19–29/mo** — *start here.* Free keeps the terminal,
   map, screener and The read. Paid unlocks what actually costs more to serve:
   `MAX_WATCHLIST = 50`, per-page screener column hydration at five upstream
   reads per row, and multiple lists (the store already holds `ApiList[]`; the UI
   uses one). A paywall drawn on true marginal cost is one we can defend aloud,
   which suits this product better than an arbitrary fence.
2. **The read, archived** — *the moat.* Store the daily read per symbol and sell
   the history: what the checks said about a name every day for a year, when the
   stance flipped, which check moved first. Nobody sells this. A row a day, it
   compounds, and cancelling forfeits it. Alerts fall out of the same table.
3. **Open-core, bring-your-own-key** — the only model that fits today's data: if
   each user runs their own instance against their own credentials, nothing is
   redistributed by us. Note there is **no `LICENSE` file**, so this path is
   currently undecided by default.
4. **The read as an API** — highest ACV, wrong year. `lib/domain/` has no Svelte
   import and no I/O, so the checks could ship as a package with little work. But
   we'd inherit customers' compliance questions, and sublicensing costs more than
   display rights.
5. **Publish the read** — a newsletter that writes itself, near-zero marginal
   cost, squarely inside the publisher's exclusion, and the natural top of funnel.
   The mailing list is the asset; sponsorship is a bonus.
6. **Brokerage affiliate revenue** — *avoid.* Referrals pay well, but the value of
   this product is that its opinion is not for sale. The day The read points
   somewhere we're paid for, we cannot prove it didn't. If ever taken, disclose it
   on the same screen as the stance.

## Regulatory posture

The read states an opinion, which is investment advice in substance. The shelter
is the publisher's exclusion from the Investment Advisers Act, settled in *Lowe
v. SEC*, 472 U.S. 181 (1985): the advice must be **general and impersonal** — not
adapted to any specific portfolio or client need — and of regular circulation.
Seeking Alpha's 2024 outcome confirms a modern quantitative platform can hold it.
We sit inside it today: every viewer of a symbol gets the same sentence.

**The trap is that personalization is the natural premium feature and is exactly
what puts the exclusion at risk.** "The read, given your holdings" is tailored
advice. Sell *access* to the signal — more symbols, more history, alerts, exports
— not *adaptation* of it. An alert on a symbol the user chose to watch stays
impersonal; a recommendation weighted by their portfolio does not.

Three cheap habits: a persistent disclaimer wherever a stance renders; no
performance or backtest claims for the checks unless substantiable; no "buy" or
"sell" language, since the existing stance vocabulary is already the right
register. A securities lawyer should read the terms before launch.

## What the architecture already paid for

The provider seam in `lib/data/` means the client talks to one wire contract and
doesn't know which upstream fills it — a licensed vendor slots in behind
`lib/server/sources/` without touching a component. `lib/domain/` being pure and
Svelte-free means the seven checks survive a total data-source replacement
unchanged. That is the asset; the rest is plumbing.

The account layer is ahead of the business. What's missing is narrow:
`StoredAccount` gains a `plan`, `hooks.server.ts` already resolves
`locals.session` on every request, and Stripe's webhook writes the plan through
the same `AccountStore` port — same two drivers, still testable without
credentials.

One caution consistent with the rules already held here: the terminal is public
and `ssr = false`, so a client-side gate is cosmetic. **Entitlement is enforced in
the API routes, not in components** — a hidden button is not a paywall.

## Sequence

**Phase 0, before any money.** Add a `LICENSE` — there is none, so every other
option is undecided. Restore the TradingView attribution. Terms, privacy,
disclaimer. Decide the chain question; everything downstream depends on it.

**Phase 1, the swap.** Move quotes, fundamentals and bars behind a licensed
vendor with display and redistribution rights. Drop the live chain to T+1 or
remove it. Rebuild Fear & Greed from licensed inputs. Ship free-tier only, and
confirm the swap is invisible to users — which the provider seam should make true
by construction.

**Phase 2, charge.** `plan` on `StoredAccount`, gating in the API routes, Stripe
through the store port. Start writing the daily read to storage from day one of
this phase, before selling it — the archive's value is a function of how early it
started, and it cannot be backfilled.

**Phase 3, expand, funded.** With break-even cleared, the OPRA toll is an
investment decision rather than a gamble. Same for the B2B API.

## Sources

- OPRA fees and licensing, and stock market data licensing — [marketdata.app](https://www.marketdata.app/education/options/opra-fees/), [marketdata.app](https://www.marketdata.app/education/stocks/stock-market-data-licensing/)
- Cboe delayed quote access restrictions — [cboe.com](https://www.cboe.com/delayed_quotes/cboe)
- US equities and options data policies — [Nasdaq Trader](https://www.nasdaqtrader.com/content/AdministrationSupport/Policy/USEquitiesandOptionsDataPolicies.pdf)
- Introduction to market data licensing — [Databento](https://databento.com/blog/introduction-market-data-licensing)
- Vendor pricing — [Intrinio](https://intrinio.com/pricing), [marketdata.app](https://www.marketdata.app/pricing/), [Finnhub](https://finnhub.io/pricing-startups-and-enterprise)
- *Lowe v. SEC*, 472 U.S. 181 (1985) — [Justia](https://supreme.justia.com/cases/federal/us/472/181/); applied — [Greenberg Traurig](https://www.gtlaw.com/en/insights/2024/8/no-need-for-seeking-alpha-to-seek-registration)
- Competitor pricing — [Finviz Elite](https://www.stockbrokers.com/review/tools/finviz), [Koyfin](https://www.koyfin.com/blog/best-stock-charting-software/)
