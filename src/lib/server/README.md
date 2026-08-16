# `src/lib/server/`

The half of Meridian that runs on a server, and the two reasons there is one.

Cboe, Nasdaq, CNN and Stocktwits all answer without a key. None of them sends
CORS headers, and CNN refuses any request carrying an `Origin` outright. So the
browser cannot read a single one of them, and most of what is under this folder
exists to read them on its behalf — fetch, normalise, cache, compose.

`accounts/` is the exception, and it is here for the opposite reason. It fronts
Identity Platform and Firestore, which the browser *could* call directly — the
Firebase SDK is built to. It goes through the server anyway so that a session is
an `httpOnly` cookie no script can read, and so that `/api/*` stays the only
thing the page talks to. It is also the only code in the repository that can
read a credential or one person's private data, which is a good reason for it to
live behind the same wall. See
[`accounts/README.md`](accounts/README.md).

## Server-only, and enforced

`$lib/server/` is a SvelteKit convention with teeth: importing anything from
here into client-reachable code is a **build error**, not a review comment. That
guarantee is what lets these modules hold a shared cache, send browser-shaped
headers, and pull a 1.6 MB option chain without any of it reaching a page.

## The three tiers

Imports flow one way, the same as everywhere else in the codebase.

```
src/routes/api/          the endpoints
  └── composition        market · chain · screen · tape
        └── sources/     cboe · nasdaq · cnn · stocktwits
              └── http · cache

src/routes/api/auth      accounts/index.ts — the operations
src/routes/api/me          └── ports        identity · store, with two drivers each
                                 └── $lib/domain/account.ts   the rules, pure
```

The account stack is a separate column on purpose: it shares the `$lib/server/`
wall and nothing else. It has no cache, touches no upstream the market tier
reads, and its failures are a different shape — a refused password is not a
gateway error.

### Infrastructure

| File | What it is |
| --- | --- |
| `http.ts` | **The one place an upstream request is made.** Browser-shaped headers, a 12s timeout, one retry on transient statuses, and `UpstreamError` carrying a status worth reading. Also the coercions — `money`, `positive`, `isoDate` — because Nasdaq returns display strings, not numbers. |
| `cache.ts` | A TTL cache **and** single-flight, in one object because either alone is broken. TTL sets the cadence upstream; single-flight stops ten tiles mounting at once from becoming ten identical requests. Serves stale on `staleWhileRevalidate`, and on a failed refresh. |
| `respond.ts` | How every route answers: `ok` with a cache header matching the real TTL, `failed` translating an upstream status, `notFound`, and `symbolList` for the batched routes. |

### Sources

One module per vendor, each speaking only that vendor's dialect. Nothing above
this tier knows a URL.

| File | Answers for | Notes |
| --- | --- | --- |
| `sources/nasdaq.ts` | Quotes, fundamentals, valuation, price targets, short interest, bars, intraday, extended hours, search, the universe, news, earnings | The big one — 1,044 lines. Every value is a display string; every path is asset-class scoped, so the class is probed once and cached. |
| `sources/cboe.ts` | The option chain with real greeks and open interest, plus a quote carrying IV30 | The chain payload is ~1.6 MB and 3,600 contracts for a liquid name. Contract symbols are OCC, parsed by offset from the right. |
| `sources/cnn.ts` | Fear & Greed | Market-wide by construction, never per symbol. Refuses a request with an `Origin` header — server-only in a stricter sense than CORS alone. |
| `sources/stocktwits.ts` | Retail bull/bear split and message volume | Returns `tagged` alongside `messages`, because 90% bullish over nine messages and over nine hundred are different claims. |

### Composition

Where several sources become one record. This tier is where preference,
derivation and honest degradation happen.

| File | Scope | Does |
| --- | --- | --- |
| `market.ts` | One symbol | Prefers Cboe's quote, falls back to Nasdaq, and names which answered. Derives beta, relative strength, realised vol and IV percentile from real closes against `SPY`. Every upstream is settled, not awaited in series. |
| `chain.ts` | One symbol's options | Reduces, rather than solves — Cboe publishes the greeks. Picks an expiry, windows it around the money, derives expected move, max pain, put/call and ATM IV. |
| `screen.ts` | A batch of symbols | The screener's per-symbol columns, reading the *cheap* half deliberately: Cboe's 520-byte quote instead of its chain. See its docblock for why calling `market.company()` here would pull thirty megabytes for one column. |
| `tape.ts` | The market | Sectors, breadth, session status, the universe, search and the wire. Map and screener are both reductions of one universe snapshot, so their numbers cannot disagree. |

## Caching happens twice, deliberately

**Here**, keyed per upstream read, so the cadence is a property of the server
rather than of however many browsers are open. **At the edge**, via the
`Cache-Control` header `respond.ts` writes, so a CDN can absorb repeats.

The header is always the shorter of the two. A CDN holding a quote longer than
the process that fetched it would serve a price the server itself considers
expired.

| Read | Fresh | Stale-while-revalidate |
| --- | --- | --- |
| Cboe quote | 20s | 60s |
| Cboe chain | 5m | 10m |
| Nasdaq quote | 30s | 90s |
| Nasdaq intraday / extended | 60s | — |
| Nasdaq bars | 30m | — |
| Nasdaq news | 10m | — |
| Nasdaq universe | 10m | 1h |
| Nasdaq search | 1h | — |
| Nasdaq fundamentals, targets, short interest | 6h | — |
| CNN fear & greed | 30m | 4h |
| Stocktwits crowd | 5m | 15m |
| Composed company record | 1h | 1h |
| Composed screener row | 1h | 1h |

Fundamentals sit at six hours because a P/E, a short-interest report and a price
target are the same figures a minute later. That is what leaves the request
budget to the snapshot, which actually moves.

## Rules this tier keeps

**Absent means absent.** Every field a source might not answer for is optional,
and the coercions in `http.ts` return `undefined` rather than `0` so a real zero
stays distinguishable. Nothing is filled in with a plausible substitute.

**Degrade honestly.** Upstreams are settled, not chained. A name with no analyst
coverage, no listed options or no short-interest report is a normal state and
must not take the rest of the record with it.

**A failure keeps its status.** `failed()` carries the upstream's status through
rather than flattening to 500, because a 404 ("no such symbol") should leave the
terminal alone while a 502 ("the feed is down") is what raises the stale banner.

**No formatting.** `marketCap` is `4572794419400`, never `"4.57T"`. Dates are
`YYYY-MM-DD` because that is the only unambiguous way to put one in JSON.

## Adding a source

1. A new module under `sources/`, fetching only through `upstream()` from
   `http.ts` and wrapping every read in `cached()`. Pick a TTL from how fast the
   figure actually moves, not from how fast you want it.
2. Compose it in `market.ts`, `tape.ts`, `screen.ts` or `chain.ts` — never
   straight into a route. Settle it against the others so its absence is
   survivable.
3. Add the shape to `$lib/data/api.ts`, which is the wire contract both sides
   read.
4. Extend `scripts/api-check.mjs`. A stub cannot fail the way that matters: a
   test supplying its own payload agrees with itself by construction, and only a
   live call notices a renamed field.

## Checking it

```bash
npm run check:api
```

Every route and every upstream, on the wire, asserting shapes rather than
values — every value here is a real market figure and will differ tomorrow. It
spends ~110 real requests, which is why it runs nightly rather than per build
(see the note in `cloudbuild.yaml`).

## See also

- `$lib/data/README.md` — the wire contract, and which route fills what.
- `src/routes/api/README.md` — how the endpoints on top of this are shaped.
