# `src/lib/shell/`

The persistent chrome — everything that stays put while the workspace changes.
Mounted once by `src/routes/(app)/+layout.svelte`.

## Components

| File | Role |
| --- | --- |
| `AppFrame.svelte` | The 1660×1010 frame: radius 14, hairline outline, drop shadow, centred on the desk background. |
| `TopBar.svelte` | 46px bar — logo, search affordance, view nav, status cluster. |
| `StatusCluster.svelte` | Session status and clock, the feed provenance chip, bell, avatar. |
| `StaleBanner.svelte` | Down-coloured banner with a pulsing dot and Retry. Renders only when the feed drops. |
| `BottomTabs.svelte` | Replaces the top nav below 768, with 44px targets. |
| `search/` | The ⌘K overlay. See below. |
| `watchlist/` | The 232px rail. See its own README. |

## The frame adapts, deliberately

`AppFrame` uses `min(var(--frame-w), 100vw)` rather than a hard 1660px. The
design specifies a fixed frame, but a fixed frame on a laptop means a horizontal
scrollbar and a cropped app. The `min()` keeps the design size as a ceiling
while staying usable below it.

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
  the search button and the bell go with it.
- **Never removed** — the provenance chip. It reports delay rather than
  isn't something to drop for space.
