# `src/lib/data/`

The seam between Meridian's own API and its browser.

## Files

- **`api.ts`** — **the wire contract.** Every shape the API produces and the
  browser consumes, plus the `API` object every URL is built through. Read this
  first; it carries the reasoning behind each shape.
- **`view.ts`** — `SymbolView`: what a component reads for one symbol, assembled
  from a snapshot, a company record and an extended-hours print.
- **`provider.ts`** — the vendor-neutral `MarketDataProvider` interface. Nothing
  above this file names a source.
- **`meridian.ts`** — the implementation, one `fetch` per method against our own
  routes.
- **`transport.ts`** — what little configuration remains: the optional Finnhub
  key, for streaming only.
- **`finnhub.ts`** — retained for one method, `stream`. See below.
- **`account.ts`** — the browser's half of the account routes. One function per
  route, each a single `fetch` against this origin, and every one of them returns
  either the shape it promises or an `ApiError` rather than throwing — the
  callers are forms and background writes, and both handle a failure as a value.
  Cookies ride along because they are same-origin; there is no `credentials:
  'include'` anywhere, which is one of the quieter benefits of the accounts
  living in this app rather than in a second service on another port.

## Why the browser cannot skip the middle

Cboe, Nasdaq, CNN and Stocktwits all answer without a key. None of them sends
CORS headers, and CNN rejects any request carrying an `Origin` outright. So a
`fetch` from the page to `cdn.cboe.com` fails, and no amount of client code fixes
it. `src/routes/api/` is the only way this data is reachable — and, usefully, the
only place a cache can be shared across every open tab.

## What fills what

| Route | Fills | Source |
| --- | --- | --- |
| `/api/snapshots` | Last price, day move, session OHLC, volume, IV30 | Cboe, falling back to Nasdaq |
| `/api/extended/[sym]` | The pre/post-market print | Nasdaq |
| `/api/company/[sym]` | Market cap, P/E trailing and forward, EPS, dividend yield, beta, 52-week range, average volume, price targets, analyst split, short interest, implied vs realised vol, options positioning, trailing returns, relative strength, next earnings | Nasdaq + Cboe, composed |
| `/api/bars/[sym]` | Daily and intraday bars — the toolbar readout and the indicator checks | Nasdaq |
| `/api/chain/[sym]` | The option chain: real bid/ask, per-leg implied vol and greeks, open interest, max pain, expected move | Cboe |
| `/api/overview` | Sectors, breadth, session status, Fear & Greed | Nasdaq + CNN |
| `/api/universe` | ~5,800 listings with price, move, cap, sector | Nasdaq |
| `/api/rows` | Per-symbol screener columns: P/E, yield, beta, RSI 14, IV rank, consensus | Nasdaq + Cboe |
| `/api/search` | Listing lookup across every US ticker | Nasdaq |
| `/api/news` | The wire, and per-symbol coverage | Nasdaq |
| `/api/crowd/[sym]` | Retail bull/bear split and message volume | Stocktwits |

Nothing is simulated. The `mock/` directory this README used to describe is gone,
along with `domain/symbolHash.ts` and `domain/random.ts`.

## Two rules every shape keeps

**Numbers, not strings.** `marketCap` is `4572794419400`, not `"4.57T"`.
Formatting is the display layer's decision, and a server that pre-formatted would
be making it for every caller. Dates are the exception, and are `YYYY-MM-DD`
because that is the only unambiguous way to put one in JSON.

**Absent means absent.** Every field a source might not answer for is optional,
and a missing optional means "we asked and there is none" — never zero, never a
plausible substitute. A fund has no P/E; a name with no listed options has no
implied volatility. This is the rule the old fixture broke: it had a value for
every field, hashed from the ticker string for anything outside a thirteen-name
table, and a hashed P/E is indistinguishable on screen from a real one.

`ApiCompany.partial` exists for the third case — an upstream that *failed*, as
distinct from one that has no value. Those look identical in the data and mean
different things to a reader.

## `SymbolView` replaced a god object

The shape components read used to be `Quote`: forty required fields, satisfiable
only because the data was invented. Real upstreams disagree about what they carry,
so a type demanding all forty could only be satisfied by filling the gaps with
something.

So the required fields are gone and the sub-records are kept whole and nullable
rather than flattened. `view.company?.peTTM` is either real or absent, and there
is no third state where it is a number that came from nowhere. Components read
through the optional chain and render an em dash when the answer is nothing —
which is the honest thing to draw, and the thing the previous version could never
draw because it always had a number to show.

## Why `finnhub.ts` is still here

For `stream`, and nothing else. Our server cannot hold a websocket open — a relay
is a long-lived process, not a request handler — so live prints are the one thing
it can't serve. `meridian.ts` sets its `stream` property to Finnhub's
implementation when a key is configured and leaves it `undefined` otherwise, and
`live.svelte.ts` polls when it's absent.

That absence is the normal case and is not a degraded one. It used to mean the
entire app fell back to a fixture; it now means prices refresh every 20 seconds
instead of ticking, which the status chip reports as `DELAYED PX`.

## Errors carry a sentence

Routes answer a failure as `{ error, source, status }` with the upstream's own
words, and those are rendered — in the status chip's tooltip and search's footer.
`meridian.ts` throws a `NotOk` carrying the status so a `404` can be told from a
`502`: the first is "no such symbol" or "no listed options" and should leave the
terminal alone, the second is "the feed is down" and is what raises the stale
banner.

An aborted request is not a failure. Search supersedes its own request on every
keystroke, so aborts rethrow untouched and callers check for them rather than
reporting them.

## Checking it against the real thing

```bash
npm run check:api
```

Every route and every upstream, on the wire, asserting shapes rather than values.
This exists because a stub can't fail the way that matters: every test that
supplies its own payload agrees with itself by construction, and only a live call
notices a renamed field.
