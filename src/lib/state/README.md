# `src/lib/state/`

Shared application state. One module per concern, each exporting a single
instance.

## The `.svelte.ts` extension

Runes only work in files the Svelte compiler processes. A plain `.ts` file can't
use `$state` or `$derived`; `.svelte.ts` can. That's the entire reason for the
extension.

## The pattern

```ts
class WatchlistState {
  symbols = $state<string[]>([...]);
  count = $derived(this.symbols.length);

  add(symbol: string) { this.symbols.push(symbol); }
}

export const watchlist = new WatchlistState();
```

A class with rune fields, exported as one instance. Import it anywhere and read
it directly — no store subscription, no `$` prefix, no provider.

**Why not `export let count = $state(0)`?** It's a compile error. Svelte can't
track reassignment of an exported binding across a module boundary. Fields on an
object go through the state proxy, so they work — which is why these are classes
rather than loose variables.

**`$state` proxies deeply.** `this.symbols.push(x)` triggers updates; there's no
need to reassign with a spread.

## Modules

| File | Holds |
| --- | --- |
| `selection.svelte.ts` | The selected symbol. Deliberately not derived from the URL — see below. |
| `watchlist.svelte.ts` | Rail membership, the add-symbol row, suggestions. |
| `terminal.svelte.ts` | Range, active drawer tab, expiry, news index, `showGreeks`. |
| `screener.svelte.ts` | Filters and sort. Rows and the no-matches diagnosis are `$derived`. |
| `search.svelte.ts` | Overlay open/closed, the query, the keyboard cursor, and recents. |
| `ticket.svelte.ts` | Option legs, max four. |
| `auth.svelte.ts` | Account-form fields. |
| `viewport.svelte.ts` | The design's breakpoints as reactive booleans. |
| `feed.svelte.ts` | Feed health, driving the stale banner. |

## Why selection isn't the URL

The watchlist rail keeps showing a selection on `/map` and `/screener`, where
the route carries no symbol. So selection is state, and the terminal route syncs
the URL *into* it on load. Navigation stays in the components that trigger it,
which keeps `$app/navigation` out of the state layer entirely.

## `$derived`, not `$effect`

`screener.svelte.ts` is the clearest example: six `$state` fields, and rows,
count and diagnosis all `$derived` from them. There's no outside system to
synchronise and nothing to write back, so an effect would be wrong — it would
run at the wrong time and could loop.

Reach for `$effect` only when synchronising something outside Svelte. There are
exactly two in the codebase, and both do that:
`src/routes/(app)/terminal/[[symbol]]/+page.svelte` reads the URL into
`selection`, and `shell/search/SearchOverlay.svelte` scrolls the keyboard cursor
into view. Neither computes a value.

## `search.svelte.ts` clamps on read

`cursor` is `$derived` from `index` rather than being the stored field, because
the result set reshapes on every keystroke: an index that addressed row 7 a
moment ago may now be past the end. Clamping on read means no writer has to
remember to re-validate, and `active` can never point at a row that isn't there.

## `viewport.svelte.ts` and CSS

Layout that CSS can express belongs in CSS. This module exists only for cases
where a component must render *different markup* — collapsing the right rail
into drawer tabs, or swapping the rail for an overlay. It wraps `MediaQuery`
from `svelte/reactivity`, so reading `.current` inside a `$derived` re-runs on
resize with no listener bookkeeping.
