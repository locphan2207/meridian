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
| `watchlist.svelte.ts` | Rail membership, the add-symbol row, suggestions, and the write-through that persists them. |
| `terminal.svelte.ts` | Range, active drawer tab, expiry, news index, `showGreeks`. |
| `screener.svelte.ts` | Filters and sort. Rows and the no-matches diagnosis are `$derived`. |
| `search.svelte.ts` | Overlay open/closed, the query, the keyboard cursor, and recents. |
| `lookup.svelte.ts` | Search's remote half: listing lookup and the news wire, debounced and cached. |
| `live.svelte.ts` | The price feed, the tracked symbol set, `quoteOf`, and feed status. |
| `company.svelte.ts` | The drawer's record: fundamentals, analyst coverage, earnings date, per-symbol news. |
| `auth.svelte.ts` | Account-form fields, the submit, and the failure a field renders. |
| `session.svelte.ts` | Who is signed in, and the preference write-through. |
| `viewport.svelte.ts` | The design's breakpoints as reactive booleans. |
| `feed.svelte.ts` | Feed health, driving the stale banner. |

## Why selection isn't the URL

The watchlist rail keeps showing a selection on `/map` and `/screener`, where
the route carries no symbol. So selection is state, and the terminal route syncs
the URL *into* it on load. Navigation stays in the components that trigger it,
which keeps `$app/navigation` out of the state layer entirely.

## Persistence is a write-through, not a rewrite

`watchlist.symbols` is still the render source of truth and every mutation is
still synchronous — `add()` is `push`, and the rail updates in the same frame.
What `session.svelte.ts` adds behind it is a debounced whole-list `PUT` when
signed in, and `localStorage` when not.

Two rules make that safe:

- **The write is idempotent.** A whole-array `PUT` means a retry or an
  overlapping write cannot produce an order nobody asked for.
- **A failed write rolls back** to the last state the server acknowledged —
  unless the rail has been edited since, because reverting an edit made half a
  second ago is a worse surprise than the failed write. Preferences are allowed
  to fail quietly; a watchlist is not, because a rail that silently disagrees
  with the server is one you curate twice.

`session.svelte.ts` has three states, not two. `unknown` — before `/api/me`
answers — is separate from `anonymous` for the same reason the data layer
separates "loading" from "none": drawing the signed-out avatar first would flash
the wrong identity at someone who is in fact signed in.

## `$derived`, not `$effect`

`screener.svelte.ts` is the clearest example: six `$state` fields, and rows,
count and diagnosis all `$derived` from them. There's no outside system to
synchronise and nothing to write back, so an effect would be wrong — it would
run at the wrong time and could loop.

Reach for `$effect` only when synchronising something outside Svelte. There are
five in the codebase now, and all five do that. The two added with accounts are
the shell asking who is signed in, and the `$effect.root` in
`session.svelte.ts` that writes the terminal's view choices back when they
change — an effect rather than a call inside each setter, because the toolbar
assigns `terminal.range` directly and there is no method to hook. Two are in
`src/routes/(app)/terminal/[[symbol]]/+page.svelte` — one reads the URL into
`selection`, the other fetches the company record for whatever is selected and
resets the reading position — and one is in `shell/search/SearchOverlay.svelte`,
scrolling the keyboard cursor into view. None computes a value.

## Two modules talk to the network, for opposite reasons

`lookup.svelte.ts` sits behind a text input, which needs three things nothing
else in this directory needs: a debounce, a cancellation, and a cache. Responses
don't return in the order they were asked for, so it also tracks which query the
results in hand actually answer, and publishes that as `resolved`.

`company.svelte.ts` has the opposite problem. Nothing it fetches changes while
you look at it — a P/E is the same figure a minute later — so it has no debounce
and no cancellation, and instead does the one thing lookup can't afford to:
**fetch once per symbol and keep the answer.** Five calls when a terminal opens,
then nothing, against a 30-second price poll that has to keep spending. The TTL
and an in-flight set are what let `load()` be called from an `$effect` that
reruns on every render without putting anything on the wire.

Its failures are quiet by design. A drawer that couldn't reach the fundamentals
endpoint leaves those fields absent, and the grid renders dashes rather than a
narrower fact than "the feed is down", and not worth dimming the terminal for.

What it does *not* do is make anything downstream asynchronous. It settles into
plain `$state`, `search.svelte.ts` reads that state into `searchModel`, and the
model re-derives when a better answer lands. That's why the search box shows the
local universe on the first keystroke and grows into it, rather than blocking on
a spinner — and why `domain/search.ts` never awaits anything.

`setQuery` calls `lookup.query()` outright instead of an `$effect` watching the
query: the debounce belongs to the keystroke that caused it, and an effect would
fire on any read.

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
