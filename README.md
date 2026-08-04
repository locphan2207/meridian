# Meridian

A simulated equities terminal: a persistent watchlist rail plus three workspace
views (Terminal, Market map, Screener) and a signed-out account screen. Its
signature is **The read** — the product states an opinion in a full sentence,
derived from seven per-symbol checks, instead of only showing numbers.

All figures are simulated **except the price chart**, which is a TradingView
widget rendering live market data. The top bar's `SIMULATED DATA` chip is
therefore no longer accurate on the Terminal view: the chart is real, the
sentence above it is not, and they can visibly disagree. Fixing that means
either wording the disclosure to scope itself to everything-but-the-chart, or
replacing `src/lib/data/mock/` with a real feed so the two agree.

## Running

```bash
npm install
npm run dev      # http://localhost:5173
npm run check    # svelte-check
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
| `src/lib/data/` | Shared types + the simulated `mock/` dataset. |
| `src/lib/domain/` | Pure TypeScript — the seven checks, The read, option math, formatting. No Svelte, unit-testable on its own. |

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
  One consequence: the Try group's own `guidance` example returns nothing —
  the word appears in snippets and article bodies, never in a title. Widening
  the predicate to `snippet` is a one-line change and makes the example land.
- **Drawing tools are presentational.** The design specifies the row and marks
  the first icon active, but no behaviour.
- **No auth.** Submitting the account form routes to the terminal; the design
  states there is no live brokerage connection.
- **Loading skeletons are unused.** `Skeleton.svelte` and `ErrorPanel.svelte`
  exist and match the spec, but nothing can fail yet — the mock data is
  synchronous. They wire up when the data layer becomes async.
- **There is no provider abstraction yet.** Consumers import from
  `data/mock/` directly. Introducing a `provider.ts` interface is the natural
  first step when wiring a real feed, not something already in place.
- **The universe is 60 names, not 61.** `DESIGN.md` says 61 in prose, but `MAP`
  holds 60 and the design's own screener screenshot says "60 names". Counts are
  derived from the data rather than hard-coded.
