# `src/lib/shell/`

The persistent chrome — everything that stays put while the workspace changes.
Mounted once by `src/routes/(app)/+layout.svelte`.

## Components

| File | Role |
| --- | --- |
| `AppFrame.svelte` | The 1660×1010 frame: radius 14, hairline outline, drop shadow, centred on the desk background. |
| `TopBar.svelte` | 46px bar — logo, search affordance, view nav, status cluster. |
| `StatusCluster.svelte` | Session clock, `SIMULATED DATA` chip, bell, avatar. |
| `StaleBanner.svelte` | Down-coloured banner with a pulsing dot and Retry. Renders only when the feed drops. |
| `BottomTabs.svelte` | Replaces the top nav below 768, with 44px targets. |
| `watchlist/` | The 232px rail. See its own README. |

## The frame adapts, deliberately

`AppFrame` uses `min(var(--frame-w), 100vw)` rather than a hard 1660px. The
design specifies a fixed frame, but a fixed frame on a laptop means a horizontal
scrollbar and a cropped app. The `min()` keeps the design size as a ceiling
while staying usable below it.

## What's an affordance, not a feature

The search field in `TopBar` is styled and does nothing — the design specifies
the control but no search behaviour. It's a `<button>` rather than an `<input>`
so it doesn't accept focus and text it will never handle.

`StatusCluster`'s clock is a constant. The whole feed is simulated, so there is
no live time to read; it will become real when the data does.

## Responsive chrome

Three things move as width drops, all handled here:

- **Below 1280** — the search narrows, the session clock goes, and a hamburger
  appears in `TopBar` that opens the watchlist as an overlay.
- **Below 768** — the top nav disappears entirely and `BottomTabs` takes over;
  search and the bell go with it.
- **Never removed** — the `SIMULATED DATA` chip. It shrinks, but disclosure
  isn't something to drop for space.
