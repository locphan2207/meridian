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

## Packaging

The terminal is already public with no account required, and `hooks.server.ts`
has no gate. That is the lowest-friction funnel there is, and it is shipped.

| Tier | Price | Holds |
| --- | --- | --- |
| **Free** | $0, no account to look | The read (six checks), screener, map, watchlist, prior-session close and daily bars. Account only to sync a list. |
| **Supporter** | $4/mo or **$36/yr** | The read archive, stance-flip alerts, full screener column hydration, unlimited lists, CSV export. |
| **Live** *(later, funded)* | ~$12/mo | 15-minute delayed intraday, the live feed and intraday chart. Option chain last of all. |

**Bill annually by default.** Card fees are ~2.9% + $0.30 and nearly flat in
absolute terms, so they scale brutally as price drops: a $4 monthly charge loses
**10.4%**, the same $36 billed once a year loses **3.7%**. Don't go below about
$3 on a monthly charge at all.

## The number that matters now

Against a ~$1,600 floor at $36/year net of fees, break-even is ~**47
subscribers**. Freemium conversion for prosumer tools runs 1–3%, so plan on
1,500–4,500 free users and treat 2% as the working assumption.

| Price | Net/yr | Subs to break even | Free users at 2% |
| --- | --- | --- | --- |
| $29/yr | $27.86 | 58 | ~2,900 |
| **$36/yr** | **$34.66** | **47** | **~2,350** |
| $4/mo | $43.01 | 38 | ~1,900 |
| $60/yr | $57.96 | 28 | ~1,400 |

Across a 2× price range the subscriber count barely moves and every row needs an
audience in the low thousands. **The constraint is distribution, not price.**
Cutting $36 to $29 buys a marginally easier yes and costs eleven subscribers'
worth of margin. Spend the effort on the no-signup free tier, the newsletter that
writes itself from stance changes, and the archive that compounds.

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

## Sequence

**Phase 0, a weekend.** Add a `LICENSE` — there is none, so every other option is
undecided. Restore the TradingView attribution, or drop the widget; on a T+1
product an embedded live chart is the odd one out anyway. Terms, privacy,
disclaimer.

**Phase 1, the swap.** One EOD-and-fundamentals vendor with a commercial licence
replaces Cboe, Nasdaq and CNN. Retire the 20-second poll. Add the `EOD PX`
provenance state. Defer or drop the IV check. The client should not notice:
`lib/data/` is a wire contract and `lib/domain/` has no I/O, so this is a
`lib/server/sources/` change and nothing above it moves.

**Phase 2, from day one of building.** Store the daily read per symbol
immediately, while everything is still free. A row a day, the one asset that
cannot be backfilled, and what makes the paid tier worth more in month twelve
than in month one.

**Phase 3, charge.** `plan` on `StoredAccount`, enforced in the API routes rather
than in components — with `ssr = false` a client-side gate is cosmetic. Stripe's
webhook writes through the same `AccountStore` port, so it stays testable against
the in-memory driver with no credentials.

**Phase 4, only if the numbers say so.** Delayed intraday at ~$3,250/yr needs
about 95 more subscribers to pay for itself; the option chain at $18,000 needs
roughly 520. Neither is a launch decision.

## Sources

- Stock market data licensing — what is exempt, delayed UTP and IEX display costs — [marketdata.app](https://www.marketdata.app/education/stocks/stock-market-data-licensing/)
- OPRA fees and licensing, including the historical exemption — [marketdata.app](https://www.marketdata.app/education/options/opra-fees/)
- Exchange licence fees and how distribution is assessed — [Databento](https://databento.com/blog/understanding-exchange-fees), [Databento](https://databento.com/blog/introduction-market-data-licensing)
- Commercial vs personal licence, redistribution rights — [EODHD](https://eodhd.com/financial-apis/commercial-vs-personal-license-use), [EODHD terms](https://eodhd.com/financial-apis/terms-conditions)
- Vendor pricing — [Tiingo](https://www.tiingo.com/about/pricing), [Intrinio](https://intrinio.com/pricing), [Finnhub](https://finnhub.io/pricing-startups-and-enterprise)
- Cboe delayed quote access restrictions — [cboe.com](https://www.cboe.com/delayed_quotes/cboe)
- *Lowe v. SEC*, 472 U.S. 181 (1985) — [Justia](https://supreme.justia.com/cases/federal/us/472/181/); applied — [Greenberg Traurig](https://www.gtlaw.com/en/insights/2024/8/no-need-for-seeking-alpha-to-seek-registration)
- Competitor pricing — [Finviz Elite](https://www.stockbrokers.com/review/tools/finviz), [Koyfin](https://www.koyfin.com/blog/best-stock-charting-software/)
