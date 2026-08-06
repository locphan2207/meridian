# Meridian

A simulated equities terminal: a persistent watchlist rail plus three workspace
views (Terminal, Market map, Screener) and a signed-out account screen. Its
signature is **The read** — the product states an opinion in a full sentence,
derived from seven per-symbol checks, instead of only showing numbers.

Some figures are simulated. What isn't: the price chart (a TradingView widget),
and — once `VITE_FINNHUB_KEY` is set — last price and day move, the listings
search resolves against, the news wire, and most of the terminal's drawer:
fundamentals, analyst coverage, the next earnings date and per-symbol news.

What stays modelled is a shorter and more specific list than it was: price
targets, crowd sentiment, short interest, the option chain, the seven checks and
The read. Each of those names an endpoint this vendor charges for or doesn't
carry, rather than work left undone — [SETUP.md](SETUP.md) has the table.

Because the panels are now mixed, the disclosure is per field: simulated values
carry a dotted underline, simulated blocks a `sim` tag, and the top bar's chip
narrows to match rather than disappearing. `src/lib/data/README.md` is the full
account of what is real in which state.

## Running

```bash
npm install
npm run dev         # http://localhost:5173
npm run check       # svelte-check
npm run check:feed  # put the live endpoints on the wire (needs a key)
```

Runs fully simulated with no configuration. To turn on live prices, symbol
lookup, news and the drawer's fundamentals and analyst coverage, see
[SETUP.md](SETUP.md) — one free key, no card.

```bash
npm run build    # static SPA into build/
```

## Stack

SvelteKit (Svelte 5 runes) + TypeScript + Vite, built as a client-only SPA via
`adapter-static` — everything is post-auth with no SEO surface. State is runes
in `.svelte.ts` modules; styling is per-component `<style>` blocks over the
tokens in `src/styles/tokens.css`. The price chart is TradingView's embedded
Advanced Chart widget; every other visualisation is hand-rolled SVG.

## Layout

| Path | Holds |
| --- | --- |
| `src/styles/tokens.css` | Every colour, type step, radius and duration. Components never hard-code these. |
| `src/routes/(app)/` | Routes inside the 1660×1010 frame. The group's `+layout.svelte` owns the top bar and the persistent watchlist rail. |
| `src/routes/(auth)/` | The standalone 1120×700 account screen — different chrome, so a separate group. |
| `src/lib/shell/` | App frame, top bar, watchlist rail. |
| `src/lib/ui/` | Design-system primitives. |
| `src/lib/state/` | Shared runes state, one module per concern. |
| `src/lib/data/` | Shared types, the provider seam and its Finnhub implementation, plus the simulated `mock/` dataset. |
| `src/lib/domain/` | Pure TypeScript — the seven checks, The read, option math, search, formatting. Unit-testable on its own. |

## Design source of truth

`design_handoff_meridian_terminal/` holds the original prototype, `DESIGN.md`,
and reference screenshots. Fidelity is high — colours, type, spacing and
interactions are final. Where a screenshot and the spec disagree, the prototype
HTML wins. `support.js` is the prototype's own runtime and is not ported.

## Status

All views are built: Terminal (quote, The read, chart, five drawer tabs, right
rail), Market map, Screener and the account screen, plus the search overlay, the
watchlist's Viewing row, the responsive breakpoints and the empty / no-matches /
stale / error states.

Known gaps, all deliberate:

- **Search matches headline titles, not body text.** README §5 specifies
  "headline substring or tag prefix", so that's what `domain/search.ts` does.
  One consequence: against the *simulated* headlines the Try group's own
  `guidance` example returns nothing — the word appears in snippets and article
  bodies, never in a title. Widening the predicate to `snippet` is a one-line
  change and makes the example land. With a key set, the live wire is searched
  instead and the example lands or not depending on the day's news.
- **Search finds more than the terminal can open.** Lookup reaches every US
  listing; the terminal is built from `mock/db.ts` and opens 13 names. Search
  says so — those rows are grouped under *Listings*, priced, and not clickable,
  the same rule the map and screener apply. This gap is now smaller than it
  reads: the fundamentals, profile and ratings endpoints are per-symbol and
  free, so most of the terminal *could* be built for any listing. The option
  chain and the seven checks still couldn't, so opening it up is a routing and
  gating decision rather than a data one, and is left to be made deliberately.
- **Drawing tools are presentational.** The design specifies the row and marks
  the first icon active, but no behaviour.
- **No auth.** Submitting the account form routes to the terminal; the design
  states there is no live brokerage connection.
- **Loading skeletons are unused.** `Skeleton.svelte` and `ErrorPanel.svelte`
  exist and match the spec, but nothing blocks a render: a symbol whose live
  price hasn't arrived shows its simulated one, and search shows the local
  universe while the lookup is still out. The failure mode that does exist is a
  dropped feed, and the design already specified that one — `StaleBanner` plus
  the 45% dim.
- **The provider seam is `data/provider.ts`.** Vendor-neutral: snapshots,
  trades, listing lookup, headlines, company profile, fundamentals, ratings and
  earnings. `finnhub.ts` is the one implementation and nothing above that file
  names a vendor. It also carries the tier note — which endpoints this vendor
  won't sell on the free tier, and therefore which fields can never stop being
  simulated without changing plan or vendor.
- **The universe is 60 names, not 61.** `DESIGN.md` says 61 in prose, but `MAP`
  holds 60 and the design's own screener screenshot says "60 names". Counts are
  derived from the data rather than hard-coded.
