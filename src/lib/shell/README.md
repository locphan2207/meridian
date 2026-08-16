# `src/lib/shell/`

The persistent chrome — everything that stays put while the workspace changes.
Mounted once by `src/routes/(app)/+layout.svelte`.

## Components

| File | Role |
| --- | --- |
| `AppFrame.svelte` | The frame: the app, filling the window, edge to edge. |
| `TopBar.svelte` | 46px bar — logo, search affordance, view nav, status cluster. |
| `StatusCluster.svelte` | Session status and clock, the feed provenance chip, bell, avatar. |
| `StaleBanner.svelte` | Down-coloured banner with a pulsing dot and Retry. Renders only when the feed drops. |
| `BottomTabs.svelte` | Replaces the top nav below 768, with 44px targets. |
| `search/` | The ⌘K overlay. See below. |
| `watchlist/` | The 232px rail. See its own README. |

## The frame is the window

`AppFrame` is `100%` × `100dvh` with no radius, ring or shadow. It used to be
`min(1660px, 100vw)` × `min(1010px, 100dvh)` — the design size, centred on the
desk background — which drew a visible border around the whole product on any
display wider or taller than the mock and left that space doing nothing. The
design size survives as the width the views were drawn at, not as a ceiling.

Nothing inside assumed the old size: every pane already sized itself from the
frame, so widening it widens the chart, the map and the screener rather than
leaving a gap. `--desk` is now only the (auth) card's backdrop.

## Search

`search/SearchOverlay.svelte` is mounted unconditionally by the `(app)` layout,
not behind an `{#if}`: it owns the document-level ⌘K listener, so it has to be
alive while it's closed. Its markup is what's conditional.

The field in `TopBar` stays a `<button>`. It never accepted text and still
doesn't — the overlay owns the real input, and the button only opens it.

Running a result sets the symbol, view, tab or filters and closes. It never
writes to the watchlist; an off-list name shows up as the rail's Viewing row
instead. That rule is the whole reason the row exists.

Two kinds of row don't run at all. A *Listing* — a name the lookup found but the
terminal has no modelled data for — shows a real price and stops there, the same
way an uncovered tile in the market map is drawn but not clickable. A *News* row
off the live wire opens the publisher's page in a new tab, because the article
body belongs to them, and a summary is all the wire carries
instead. See `data/README.md` for which is showing when.

## What's an affordance, not a feature

`StatusCluster`'s clock reads the real Eastern time and its session word comes
from the tape. It used to be the constant `'Open · 15:41 ET'`, because there was
no live time to read; it will become real when the data does.

## Responsive chrome

Three things move as width drops, all handled here:

- **Below 1280** — the search narrows and drops its `⌘K` chip (the hotkey still
  works), the session clock goes, and a hamburger appears in `TopBar` that opens
  the watchlist as an overlay.
- **Below 768** — the top nav disappears entirely and `BottomTabs` takes over;
  the bell goes with it. The search field collapses to its magnifier rather than
  disappearing: it used to be hidden outright, which took search off the product
  on a phone, since the ⌘K it advertises needs a keyboard. The watchlist overlay
  widens to 88% here — at the rail's 232px it left a sliver of terminal behind
  the scrim and truncated the company names it exists to show.
- **Safe areas** — `viewport-fit=cover` plus `env(safe-area-inset-bottom)` on
  `BottomTabs`, which is the last thing in the frame and so the thing that lands
  under a phone's home indicator.
- **Never removed** — the provenance chip. It reports how current the data is
  rather than whether it is real, which is a thing the reader needs at every
  width, so it isn't something to drop for space.
