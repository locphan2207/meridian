# Meridian

A market terminal: quotes, an option chain, a market map and a screener, over
real upstreams. The signature feature is **The read** — seven independent checks
on a name reduced to one English sentence with a stance and a conviction count.

SvelteKit 5 (runes), TypeScript, `adapter-node`. Client-rendered SPA plus a thin
API. No test harness for components; pure logic is unit-tested with Vitest.

```bash
npm run dev
npm run check          # svelte-check
npm run test           # vitest, $lib/domain only
npm run check:api      # live upstreams — ~110 real requests, never in CI
npm run check:ui       # renders the app in a real engine
npm run design:snapshot
```

## Why there is a server at all

Cboe, Nasdaq, CNN and Stocktwits all answer without a key. None sends CORS
headers, and CNN refuses any request carrying an `Origin` outright. The browser
therefore cannot read a single upstream, and `src/routes/api/` exists solely to
read them on its behalf — fetch, normalise, cache, compose. It is also the only
place a cache can be shared across every open tab.

This is why `ssr = false` yet the project is not static: the pages are a
client-side SPA, but the endpoints are live request handlers. `prerender = false`
holds everywhere — a prerendered quote is a quote frozen at build time.

## Layering

Imports flow one way. Nothing imports from a row above it.

```
routes/                pages and layouts — thin, they compose and derive
  lib/{terminal,map,screener,shell,auth}/   feature components
    lib/ui/            design-system primitives, no product knowledge
      lib/state/       shared runes state, one module per concern
        lib/data/      wire contract, view shape, provider seam
          lib/domain/  pure TypeScript, no Svelte import
```

`lib/server/` sits outside this ordering — nothing above imports it. Traffic goes
the other way: it reads `lib/domain/` for the same statistics the client uses, so
the screener's RSI column and the drawer's RSI check cannot disagree.

```
routes/api/              the eleven endpoints — validate, call one function, respond
  lib/server/{market,chain,screen,tape}.ts     composition
    lib/server/sources/{cboe,nasdaq,cnn,stocktwits}.ts
      lib/server/{http,cache,respond}.ts
        lib/domain/      the same pure logic, shared
```

`$lib/server/` is server-only and SvelteKit enforces it — importing it into
client-reachable code is a build error, not a review comment. The two halves meet
at the wire contract in `lib/data/api.ts`, and only there.

**`lib/domain/` has no Svelte import.** That rule shapes everything: the
interesting logic — what makes a check bullish, how a chain is reshaped, which
filter is blocking a query — is callable from a test or a REPL. Components stay
thin as a consequence. (Two files, `quote.ts` and `search.ts`, *read*
`state/live.svelte.ts` for live prices; nothing here writes state and nothing
awaits.)

## Rules that hold everywhere

**Absent means absent.** Every field an upstream might not answer for is
optional, and a missing optional means "we asked and there is none" — never zero,
never a plausible substitute. A fund has no P/E. The coercions in `http.ts`
return `undefined` rather than `0` so a real zero stays distinguishable.
`ApiCompany.partial` marks the third case: an upstream that *failed*, as distinct
from one with no value. On screen absence is an em dash; "still loading" is a
skeleton and is a different state.

**Numbers, not strings.** `marketCap` is `4572794419400`, never `"4.57T"`.
Formatting is the display layer's decision. Dates are `YYYY-MM-DD`, the only
unambiguous way to put one in JSON.

**Reject, don't default.** A malformed symbol, an unknown `range`, a non-ISO
`expiry` are 404s, not quietly-substituted defaults. Answering `3M` for a
mistyped range puts a number under a label that disagrees with it, and the caller
cannot tell.

**A failure keeps its status.** `404` is "no such thing" and is usually normal —
an unknown ticker, a name with no listed options — and must leave the terminal
alone. `502` is "the feed is down" and is what raises the stale banner. Failures
answer `{ error, source, status }` in the upstream's own words, and those words
get rendered.

**Degrade honestly.** Upstreams are settled, not chained. No analyst coverage, no
listed options, no short-interest report are all normal states that must not take
the rest of the record with them.

**Tokens, not literals.** No component hard-codes a colour, type size, radius or
duration; all come from `src/styles/tokens.css` via `var(--…)`. Never use the
accent for price direction — `--up` and `--down` are semantic and reserved, cyan
is chrome. `tabular-nums` is set globally on `body` so prices can't jitter.

**Provenance is disclosed, never simulated.** The status chip reports how current
the data is (`DELAYED PX`, `LIVE PX`, `FEED ERROR`), not whether it is real.
Nothing on screen is generated — the old fixture, `symbolHash.ts` and `random.ts`
are gone, and their absence is the point.

## State: `$derived` by default, `$effect` for two jobs only

State lives in `$lib/state/*.svelte.ts` — the extension is what lets the Svelte
compiler process runes in a non-component file. The pattern is a class with rune
fields exported as a single instance:

```ts
class WatchlistState {
  symbols = $state<string[]>([]);
  count = $derived(this.symbols.length);
  add(s: string) { this.symbols.push(s); }
}
export const watchlist = new WatchlistState();
```

A class rather than loose variables because `export let count = $state(0)` is a
compile error — Svelte can't track reassignment of an exported binding across a
module boundary, but fields on an object go through the state proxy. `$state`
proxies deeply, so `push` is enough; no reassigning with a spread.

**If a value can be computed from other state, it is `$derived`.** There is
nothing to write back and an effect would run at the wrong time and could loop.

`$effect` is legitimate for exactly two things, and the ~9 in the codebase are
all one or the other:

1. **Synchronising an outside system** — the URL into `selection`, re-injecting
   the TradingView `<script>`, scrolling the search cursor into view.
2. **Kicking off fetches.** Pages start loads; `$derived` never does. Every
   loader is idempotent and TTL-gated (see `state/resource.svelte.ts`), so an
   effect can rerun freely without putting anything on the wire. This is why no
   `$derived` can trigger a request while Svelte is computing it.

Effects must not depend on state they don't mean to track — an earlier version
passed `watchlist.symbols` into the feed-start effect, so adding one symbol tore
the feed down and rebuilt it.

**Selection is not derived from the URL.** The watchlist rail keeps showing a
selection on `/map` and `/screener`, where the route carries no symbol. The
terminal route syncs the URL *into* state on load, which also keeps
`$app/navigation` out of the state layer.

**Async settles into plain `$state`.** `domain/search.ts` never awaits — it takes
whatever the provider has answered so far as an argument and re-derives when more
lands. That is why the search box shows results on the first keystroke instead of
blocking on a spinner.

## Caching happens twice, deliberately

In `lib/server/cache.ts`, keyed per upstream read, so cadence is a property of
the server rather than of how many browsers are open — it is a TTL cache **and**
single-flight in one object, because either alone is broken. Then at the edge via
the `Cache-Control` header `respond.ts` writes.

The header is always the **shorter** of the two: a CDN holding a quote longer
than the process that fetched it would serve a price the server considers
expired. Pick a TTL from how fast the figure actually moves — fundamentals sit at
six hours because a P/E is the same figure a minute later, which leaves the
request budget to the snapshot, which actually moves.

## Recurring UI patterns

**CSS owns responsive sizing.** Components don't take size props that media
queries then fight with `!important`. When a prop-driven style must also change
at breakpoints, pass it as a `data-` attribute and match its specificity —
`StatGrid` does this with `data-columns`. Same specificity, declared later, wins
cleanly.

**Conditional interactivity is two branches, not a ternary.**
`role={covered ? 'button' : undefined}` with a matching `tabindex` ternary is a
real accessibility bug — a focusable element with no interactive role is a
keyboard trap. Write both branches sharing a `{#snippet}` for the contents. The
screener rows and map tiles both do this.

**One computation, two consumers.** `SignalsTab` renders the `Read` the page
already built; it never calls `checks()` itself, so the sentence and the board
cannot disagree. Same principle behind map and screener being reductions of one
universe snapshot.

**Errors are panel-scoped.** `ErrorPanel` is a component, not a route-level
`+error.svelte`, because a route boundary takes down the whole view when one
panel's upstream failed.

**Animation is rare and specified.** The conviction meter animates; view changes
fade and rise 220ms. The design forbids animating price digits, rows on sort, the
watchlist on reorder, or the chart on range change. Reduced motion is read in JS
(`prefersReducedMotion`) where a Svelte transition is involved, and via
`@media` for CSS animations.

## Things that are deliberate, not oversights

- **The chart is a TradingView iframe**, so nothing inside is readable from the
  page. `domain/chart.ts` survives because the toolbar's OHLC readout and three
  of the seven checks need indicator *values* the widget cannot hand back. Keep
  them consistent — the sentence must not contradict the picture above it.
- **The chain reads, it doesn't trade.** No ticket, no leg selection, no order
  path, and nothing in `domain/options.ts` prices a position.
- **There is no authentication.** Submitting the account form routes to
  `/terminal`. Nothing in the app assumes a signed-in user.
- **"IV rank" is ranked against realised vol**, because no free source carries an
  implied-vol time series. Labelled as what it is rather than borrowing the name.
- The root `README.md` has the full list under "Known gaps, all deliberate".

## Where the detail lives

Per-module rationale is in **docblocks next to the code**, and they are current —
prefer them to any prose here. Start with `domain/theRead.ts` → `domain/checks.ts`
(under 200 lines between them; they explain what the product is for), then
`data/api.ts` for the wire contract, then `state/resource.svelte.ts` for the
fetch/cache pattern the stores share.

| Topic | File |
| --- | --- |
| Wire contract, every shape and why | `src/lib/data/api.ts` |
| Design intent, brand, motion, state stances | `design/README.md` |
| Cloud Run deploy, and why each flag | `deploy/README.md` |
| The four live drivers and what each catches | `scripts/README.md` |
| Running it, and what it costs | `SETUP.md` |
