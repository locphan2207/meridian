# `src/lib/data/mock/`

The simulated dataset. Transcribed from the design prototype so the app
reproduces the reference screenshots exactly — same prices, same movers, same
sector averages.

## Files

| File | Contents |
| --- | --- |
| `db.ts` | The 13 fully modelled symbols, plus `isCovered`, `getQuote`, `movers`. |
| `universe.ts` | The 60-name, 9-sector large-cap universe: `[symbol, cap $B, daily %]`. |
| `newsData.ts` | Hand-written articles for NVDA, AAPL and TSLA. |
| `news.ts` | Serves `newsData`, generating four plausible items for every other name. |

## Two tiers

`db.ts` is the deep tier: price, P/E, EPS, dividend, beta, 52-week range, rating
counts, put/call, IV rank — everything the terminal needs to render a full quote.

`universe.ts` is the wide tier: 60 names with only a cap and a move. It drives
the market map and the screener. Metrics those names lack are derived from
`$lib/domain/symbolHash.ts`, deterministically, so a given symbol always shows
the same numbers.

The two overlap on 12 symbols (SPY is in `db.ts` but not the universe, being an
ETF rather than a constituent). Where a name exists in both, modelled data wins.

## Generated news

Names without hand-written coverage get four items assembled from their own
fundamentals — the put/call ratio in the flow story is that symbol's real
`pcr`, the target in the analyst note is its real `ptHi`. The story always
matches the numbers on screen, which is what stops generated copy reading as
filler.

## 60, not 61

`DESIGN.md` says "61 large caps" in prose, but the data holds 60 and the
design's own screener screenshot says "60 names". Counts in the UI derive from
the data rather than being hard-coded, so they stay honest.

## Editing

`db.ts` is a faithful transcription — changing a price will desync the app from
the reference captures in `design_handoff_meridian_terminal/screenshots/`. Add
names rather than editing existing ones unless you mean to break that
correspondence.
