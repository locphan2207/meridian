# Meridian — design system

Chart-first market terminal. One Design Component: `Stock Dashboard.dc.html`.

Canvas sections, newest first: `5a/5b/5c` states, smaller screens, motion ·
`4a` identity (logo + account screen) ·
`3a/3b/3c` type pairings (3a chosen) · `2a` foundations board · `1a` the terminal.

## Colour

Warm near-black ground, single cyan accent, semantic green/red reserved for price
direction only. Never use the accent for up/down data.

### Surfaces
| Token | Value | Use |
| --- | --- | --- |
| Desk | `#0C0C0B` | page background behind the app frame |
| Panel | `#151513` | app frame, drawers, tab bodies |
| Raised | `#1E1E1B` | inputs, search field, stat tiles, segmented controls |
| Hairline | `#2E2E29` | 1px frame outline (`box-shadow: 0 0 0 1px`) |

### Accent & state
| Token | Value | Use |
| --- | --- | --- |
| Accent | `#4FD6E8` | active tab underline, selected row rail, MA line, icons, primary button border |
| Accent text | `#9FE9F4` | text on accent tints (`rgba(79,214,232,0.14)` chips) |
| Up | `oklch(0.76 0.15 158)` | positive change, up candles, bullish pills |
| Down | `oklch(0.65 0.20 25)` | negative change, down candles, bearish pills |

### Ink — `rgba(240,237,230, α)`
`1.0` body · `0.70` secondary · `0.55` tertiary · `0.50` labels · `0.42` captions ·
`0.24 / 0.20` borders · `0.14 / 0.12 / 0.10` rules and dividers.

Accent tints: `rgba(79,214,232, 0.09 / 0.12 / 0.14 / 0.22)` for hover, selected row,
chip fill and active segment respectively.

## Type

- **Newsreader** — display only: page titles, ticker symbol, last price,
  consensus verdict, Fear & Greed score. Weights 400/500/600.
- **Onest** — everything else. Weights 400/500/600/700. Body tracking `-0.008em`.

Scale (px): 32 price · 28 title · 23 symbol · 19–25 hero stat · 15 body ·
12.5 UI default · 11–11.5 dense rows · 10–10.5 labels · 9.5 micro caps.

Rules
- All numerals carry `font-variant-numeric: tabular-nums`.
- Section labels: 10px, `letter-spacing: 0.1em`, uppercase, ink 0.45.
- Negative numbers use `−` (U+2212), not a hyphen.

## Brand

The mark is a meridian: a circle cut by a single horizontal rule, drawn with
`box-shadow: inset 0 0 0 Npx` + an absolutely positioned bar — stroke ≈ 7.5% of
diameter, bar at exact centre. Wordmark is Newsreader, uppercase, `letter-spacing: 0.2em`.

- Accent cyan mark on dark, ink mark on light — never both colours in one lockup.
- Minimum 17px mark in UI chrome; wordmark never below 14px.
- Mark/wordmark gap ≈ half the mark's diameter.

## Layout

App frame `1660 × 1010`, radius 14, hairline outline + `0 16px 40px rgba(0,0,0,0.55)`.

Rows: 46px top bar → workspace. The 232px watchlist rail is persistent across views.

- **Terminal** — quote header → The read band → 32px toolbar → 326px chart →
  tabbed drawer (Overview · Signals · Sentiment · Option chain · News), tabs 31px.
  Right rail 300px: sentiment summary + news.
- **Market map** — read-style header with the ±3% legend → 9 sector columns → footnote.
- **Screener** — read-style header + Reset → two filter-chip rows → 28px sortable
  header → scrolling rows at 34px → footnote.

Panels are 2–3 column grids split by `rgba(240,237,230,0.12)` rules.
Account screen `1120 × 700`, 50/50 split: editorial panel | form column.

Radii: 4 chips/pills · 8 controls & tiles · 10 swatches · 14 app frame.
Density: 5–10px padding in data rows, 9–14px in panels, 26–30px in the foundations board.

## Components

- **Watchlist row** — symbol + name, last, chg%, day-range track with a dot marker;
  2px left rail in accent when selected, accent tint background.
- **Tab** — 2px bottom border; active = accent border + full-strength ink.
- **Segmented range** — raised track, active segment = accent tint + accent text.
- **Signal row** — name + verdict pill (up/down/neutral outline), detail caption, value.
- **News item** — tag, source, time, move %, headline, snippet; accent left rail when open.
- **Option chain** — mirrored grid around a 74px centre strike column, 24px rows.
  Context strip above: expiry chips + expected move (±$, ±%, implied range), IV & rank,
  put/call OI, max pain. Spot is a dashed accent rule inserted between the straddling
  strikes; the ATM row carries accent 0.06; out-of-the-money cells drop to ink 0.5.
  Open-interest cells hold a `linear-gradient` bar (ink 0.10) growing toward the strike.
  Greek columns (IV, vega, theta, gamma, delta) appear only when `showGreeks` is on.
  Bid cells are up-coloured and sell a leg on click; ask cells buy one (max 4 legs);
  chosen legs highlight accent 0.28 (buy) or down 0.22 (sell).
- **Ticket** — 52px bar under the chain, raised fill: leg chips (click to remove) plus
  net debit/credit, max gain, max loss, breakeven, Clear and Review order.
- **The read** — signature band: 9.5px accent eyebrow over a 25px Newsreader sentence
  generated from the seven checks, with a 7-cell conviction meter (one cell per check,
  coloured by verdict) and for/against/flat counts. Same header pattern is reused as the
  headline of Market map and Screener.
- **Heat tile** — cap-weighted flex box, fill `oklch(0.235→0.535 L, 0.02→0.15 C, hue 158/25)`
  by move; covered names get an inset ink hairline and a pointer.
- **Filter chip** — 11px, radius 6; active = accent tint + accent text, idle = ink hairline.
- **Search overlay** — 680px panel, max 704px tall, on `rgba(6,6,5,0.62)` scrim, 88px from
  the frame top. 52px input row (16px text, accent magnifier, Clear + ESC chips), scrolling
  grouped results, 8px-padded footer with ↑↓ / ↵ / esc legend and a live result count.
  Groups carry a 9.5px uppercase label plus a 10.5px hint. Rows are a
  `1fr auto` grid — lead over sub, value + change or a meta chip on the right; the
  keyboard-selected row gets accent 0.12 with an accent 0.35 inset hairline.
- **Viewing row** — pinned at the top of the watchlist rail when the open symbol is not on
  the list: 2px **dashed** accent left border, accent 0.05 wash, "VIEWING" eyebrow with a
  rule and a dismiss ×, values at 78% opacity, and a full-width "Keep on watchlist"
  accent-outline button. Provisional by construction — nothing is added until asked.
- **Field** — 42px, raised fill, ink 0.16 border, radius 9; label 10.5px uppercase above.
- **Primary button** — 44px, solid accent, ink-black label, hover to accent text tint.

## States

- **Loading** — skeleton blocks with a 1.4s shimmer; bar charts pulse at 1.6s. Never a spinner.
- **Empty** — offer the first action ("Add the top eight"), not an apology.
- **No matches** — name the filter doing the damage and offer to drop that one filter.
- **Stale** — down-coloured banner with a pulsing dot and Retry; values stay visible at
  45% opacity and stop updating; The read keeps its last sentence with an "as of" stamp.
- **Error** — scope it to the panel that failed (down-colour hairline box + Try again);
  the rest of the terminal keeps working.

## Responsive

- **≥1600** — full three-column terminal as designed.
- **1280–1599** — right rail collapses; sentiment and news become drawer tabs. Watchlist
  narrows to 184px and drops the company-name line. Read sentence 20px, meter 170px.
- **1024–1279** — watchlist becomes an overlay from the top bar; chart keeps ≥300px.
- **<768** — single column, bottom tab bar, 44px minimum targets. Order: quote → read →
  range chips → chart → signal board → news. Option chain becomes a full-screen sheet;
  the market map scrolls sectors vertically instead of packing columns.

## Motion

Durations: 120ms hover · 220ms view change (fade + 6px rise) · 380ms price-tick flash ·
420ms conviction meter (scaleX from left, 50ms stagger) · loops at 1.4–1.6s.
Easing `cubic-bezier(0.2, 0, 0, 1)` for entrances, linear for loops. Nothing bounces.

Never animate: price digits, table rows on sort, watchlist reordering, the chart on
range change. Under `prefers-reduced-motion`, keep the tick flash and drop shimmer,
pulse and rise.

## Interaction

View switch (Terminal / Market map / Screener), symbol selection, range switch,
tab switch, expiry pick, news open, watchlist add/remove, screener filters and
column sorting, option-chain expiry and leg building, and the sign-in / create-account
toggle are all live and driven from component state.

Cross-view rule: selecting a name anywhere (search, map tile, screener row) sets the symbol
**and** returns to the terminal. Selection never mutates the watchlist — an off-list symbol
surfaces as the Viewing row instead, and only "Keep on watchlist" commits it.

Search: ⌘K / ctrl-K toggles the overlay (also click the top-bar field). Empty state shows
Recent (last three symbols opened, most recent first), Jump to (Market map, Screener,
Today's movers) and a Try group teaching the syntax. Query parsing, in order: option
shorthand (`nvda 185c`, `tsla 340 p` → three nearest expiries, opens the chain at that
expiry), symbol/name prefix (cap-ranked, exact ticker first, max 6), sector prefix (loads
the screener filtered), headline text (max 4). ↑↓ walks every group as one list, ↵ opens,
esc dismisses and clears.
Hover states use `style-hover` (ink 0.10 wash or accent tint); focus rings are
2px accent at 2px offset.

## Data

12 fully modelled symbols in `DB` (price, fundamentals, ratings, chain inputs) plus a
61-name, 9-sector universe in `MAP` (cap + daily move) used by the map and screener.
Screener metrics for non-`DB` names are derived deterministically from a symbol hash, so
they never shuffle between renders. Series and charts are memoised by (symbol, range).
All data is simulated and labelled as such in the UI.

## Tweaks

`showGreeks` — toggles the option-chain greek columns (the tab itself always renders).
