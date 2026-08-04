# `src/lib/shell/watchlist/`

The 232px rail down the left of every view. Persistent by construction: it's
mounted in the `(app)` layout, so switching views never remounts it.

## Components

| File | Role |
| --- | --- |
| `WatchlistRail.svelte` | Header, column labels, the scrolling row list, the empty state, and the movers footer. |
| `WatchlistRow.svelte` | One symbol: name, last, change %, remove control, and a 52-week range track. |
| `ViewingRow.svelte` | The provisional row pinned above the list when the open symbol isn't on it. |
| `AddSymbolRow.svelte` | The field and suggestion chips revealed by the `+` button. |
| `MarketMovers.svelte` | Two five-item columns, gainers and losers, pinned to the bottom. |

## Rows are buttons, and the `×` is a sibling

A row is one `<button>` so it's keyboard-reachable, but a nested button inside a
button is invalid HTML. The remove control is therefore a *sibling*, absolutely
positioned over the 14px column the grid reserves for it.

That column is empty in the row's own grid — its only job is to keep the layout
honest so the absolute control lands in the right place.

## The `×` alignment is not arbitrary

The row grid uses `align-items: center`, which centres every column against the
tallest cell — the two-line symbol-plus-name block, ~28px. The remove button has
to match *that* centre, not the top of the row. Getting this wrong puts it
visibly high; it was a real bug caught against the reference screenshot.

When the company-name line is dropped at 1280–1599, the row becomes single-line
and the control's height drops with it.

## The empty state offers an action

The design is explicit: offer the first action, don't apologise. So the empty
rail shows the mark, one line, and an **Add the top eight** button that fills
it — not a "no symbols" message.

## Browsing never adds to the list

Search, map tiles and screener rows all set the selected symbol without touching
the watchlist. When that symbol isn't on the list, `ViewingRow` pins it to the
top — dashed left border rather than solid, values at 78% — and a **Keep on
watchlist** button is the only thing that commits it. The screener's `+`/`✓`
column is the other way in, and it's an explicit act too.

Dismissing falls back to the first name on the list. With an empty watchlist
there's nothing to fall back to, so the row stays and the empty state below it
makes the offer instead.

## Only covered names render

`WatchlistRail` filters to symbols present in `db.ts`, because a row needs a
price and a 52-week range to draw. `watchlist.add()` enforces the same rule, so
the two can't disagree.
