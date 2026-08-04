# Handoff: Meridian — market terminal

## Overview
Meridian is a simulated equities terminal: a persistent watchlist rail plus three
workspace views (Terminal, Market map, Screener) and a signed-out account screen.
Its signature is **The read** — the product states an opinion in a full sentence,
derived from seven per-symbol checks, instead of only showing numbers.

## About the design files
The files in this bundle are **design references created in HTML** — prototypes that
show intended look and behaviour. They are **not production code to copy**. The task is
to recreate them in your codebase's existing environment (React, Vue, SwiftUI, native…)
using its established patterns, component library and data layer. If no environment
exists yet, pick the framework that fits the project and implement there.

`Stock Dashboard.dc.html` is written in a bespoke streaming-template runtime
(`support.js`). Read it for **layout, values and logic**, not for architecture:
`<sc-for>` = list render, `<sc-if>` = conditional, `{{ x }}` = value from the logic
class's `renderVals()`, `style-hover` = hover style. All styling is inline by design.

## Fidelity
**High fidelity.** Colours, type, spacing and interactions are final. Recreate
pixel-accurately, substituting your codebase's primitives where they exist.

---

## Design tokens

### Colour
| Token | Value | Use |
| --- | --- | --- |
| Desk | `#0C0C0B` | page background behind the app frame |
| Panel | `#151513` | app frame, drawers, panels |
| Raised | `#1E1E1B` | inputs, search field, stat tiles, segmented tracks |
| Hairline | `#2E2E29` | 1px frame outline (`box-shadow: 0 0 0 1px`) |
| Accent | `#4FD6E8` | active nav/tab, selected row rail, MA line, primary button, logo |
| Accent text | `#9FE9F4` | text on accent tints, hover fill of primary button |
| Up | `oklch(0.76 0.15 158)` | positive change, up candles, bullish pills |
| Down | `oklch(0.65 0.20 25)` | negative change, down candles, bearish pills |

Ink is one colour at varying alpha: `rgba(240,237,230, α)` —
`1.0` body · `0.8` table values · `0.7` secondary · `0.55` tertiary · `0.5` labels ·
`0.45/0.42` captions · `0.24/0.20/0.18/0.16` borders · `0.14/0.12/0.11/0.10/0.09` rules.

Accent tints: `rgba(79,214,232, α)` — `0.09` hover, `0.10/0.12` selected row,
`0.14` chip fill, `0.18` active filter chip, `0.22` active segment.
Header wash: `linear-gradient(90deg, rgba(79,214,232,0.09), rgba(79,214,232,0.01) 62%, rgba(79,214,232,0))`.

Heat scale (market map), by daily move `p`, `t = min(|p|/3, 1)`:
`oklch(0.235 + 0.30t, 0.02 + 0.13t, hue)` — hue `158` when `p ≥ 0`, `25` when `p < 0`.

### Type
- **Newsreader** (Google) — display only: page titles, ticker symbol, last price,
  consensus verdict, fear/greed score, The read sentence, view headlines, wordmark.
  Weights 400/500/600.
- **Onest** (Google) — all interface text. Weights 400/500/600/700, body tracking `-0.008em`.

Scale (px): 40 auth headline · 32 last price · 29 auth title · 28 page title ·
25 read sentence · 23 symbol · 19–25 hero stat · 15 body · 14 buttons/fields ·
12.5 UI default · 11–12 dense table rows · 10–10.5 labels · 9.5 micro caps.

Rules: every numeral gets `font-variant-numeric: tabular-nums`; section labels are
10px / `0.1em` / uppercase / ink 0.45; negative numbers use `−` (U+2212).

### Geometry
Radius: `4` pills & chips · `5` heat tiles · `6` filter chips · `8` controls ·
`9` fields & buttons · `10` tiles · `14` app frame · `50%` logo mark.
Shadow: frame `0 0 0 1px #2E2E29, 0 16px 40px rgba(0,0,0,0.55)`.
Spacing: 3–10px inside data rows, 9–16px in panels, 26–44px in marketing/auth panels.

---

## Brand

Mark: a circle cut by one horizontal rule ("a meridian"). Implemented as a circle with
`box-shadow: inset 0 0 0 Npx <colour>` and an absolutely positioned bar at the exact
vertical centre, inset by the stroke width. Stroke ≈ 7.5% of diameter.
Wordmark: Newsreader, uppercase, `letter-spacing: 0.2em`.

- Accent cyan mark on dark, ink (`#0C0C0B`) mark on light — never both in one lockup.
- Minimum 17px mark in UI chrome; wordmark never below 14px.
- Mark-to-wordmark gap ≈ half the mark diameter.

---

## Screens / views

App frame `1660 × 1010`, radius 14, panel fill, frame shadow, `overflow: hidden`,
column flex. Row 1 is a 46px top bar; row 2 is the workspace.

### Top bar (46px, all views)
Left→right, `gap: 16px`, `padding: 0 14px`, bottom border ink 0.14:
logo lockup (17px mark, 14px wordmark) · search affordance (28px tall, 220px wide,
raised fill, ink 0.16 border, radius 8, magnifier icon + "Symbol, option, or news…") ·
nav (`Terminal`, `Market map`, `Screener`; 12.5px, `padding: 5px 10px`, radius 8;
active = accent tint `0.14` + accent text; idle = ink 0.55, hover ink 0.10 wash) ·
spacer · status cluster (green dot + "Open · 15:41 ET", `SIMULATED DATA` outline chip,
bell icon, 22px avatar circle `#2E2E29`).

### Watchlist rail (232px, persistent)
Header 30px: "Watchlist · N" + accent `+` that opens an add-symbol row (text field,
suggestion chips). Column header 9.5px caps: Symbol / Last / Chg% / (remove).
Rows: `padding: 6px 10px`, bottom rule ink 0.09, 2px left border (accent when selected,
transparent otherwise), selected background accent 0.12, hover accent 0.09.
Each row: symbol 12.5px/600 over 9.5px company name (ink 0.42); last price and
change% right-aligned tabular; `×` at 0.3 opacity → 1 on hover; below, a 3px
day-range track (ink 0.09) with a 5px dot at the day's position.
Footer block: "Market movers" with two 5-item columns (gainers green / losers red).

### 1. Terminal
Centre column, then a 300px right rail.

**Quote header** — `padding: 10px 14px 9px`, bottom rule ink 0.14.
Symbol 23px Newsreader + company name 12.5px + sector outline chip; below, last price
32px Newsreader tabular, change 14px in up/down colour, "After hours …" 11px ink 0.4.
Right of it a 4-column stat strip (label 9.5px caps ink 0.4 + value 11.5px tabular),
then `Trade` (accent outline) and `Alert` (ink outline) buttons, 5px × 12px, radius 8.

**The read** (signature) — `padding: 13px 14px 14px`, header wash background,
bottom rule ink 0.12, flex row `gap: 28px`.
Left: eyebrow "THE READ" 9.5px `0.18em` accent; sentence 25px Newsreader,
`line-height: 1.16`, `letter-spacing: -0.012em`, `text-wrap: pretty`.
Right (250px): "Conviction" label + percentage 14px/600 tabular; a 7-cell meter
(one 5px-tall, radius 2, flex-1 cell per check, coloured up/down or ink 0.18);
counts row "N for / N against / N flat" at 10px.

**Toolbar** (32px) — segmented range control (raised track, radius 8, 2px padding;
active segment accent 0.22 + accent text) · divider · 9 drawing-tool icons (first is
accent) · divider · indicator chips (`MA 20`, `VOL`, `RSI 14`, `MACD`, dashed
`+ Indicator`) · spacer · OHLC readout 10.5px tabular ink 0.45 + change% in state colour.

**Chart** (326px) — candles (up/down fills), MA polyline in accent 2.4px, dashed
last-price line, grid at ink 0.07, axis labels absolutely positioned; volume and
MACD sub-bands below at 0.5 fill opacity.

**Drawer** — 31px tab bar (tabs 12px, `padding: 0 13px`, 2px bottom border: accent +
full ink when active, transparent + ink 0.5 idle), right-aligned contextual hint
10.5px ink 0.4. Tabs:
- *Overview* — 3 columns: key statistics (2-col label/value grid), analyst ratings
  (24px verdict + distribution bars), performance/valuation.
- *Signals* — 3 columns: signal board (7 rows: name 12px + verdict pill, detail 10px
  ink 0.42, value 10.5px tabular right), social buzz (14 bars, 64px tall) + 12-month
  target scale, key statistics.
- *Sentiment* — coverage, crowd, positioning: consensus, fear/greed dial, put/call and
  short-interest tiles (raised fill, radius 8).
- *Option chain* — mirrored grid around a 74px centre strike column, 24px rows.
  Context strip: expiry chips (label + DTE) and four stats — expected move
  (`S × IV × √T`, shown as ±$, ±% and the implied low–high range), IV with rank,
  put/call open interest, max pain. Spot is a dashed accent rule inserted between the
  two straddling strikes; the ATM row is accent 0.06; out-of-the-money cells drop to
  ink 0.5. Open-interest cells carry a `linear-gradient` bar (ink 0.10) sized by
  OI ÷ max OI, growing toward the strike. Greek columns (IV, vega, theta, gamma, delta)
  render only when `showGreeks` is on — the tab itself always renders.
  **Ticket** (52px, raised fill, under the table): clicking an ask buys a leg, a bid
  sells one, max four; legs highlight accent 0.28 (buy) / down 0.22 (sell) and appear as
  removable chips. The bar prices the position live — net debit/credit, max gain,
  max loss, breakeven (single leg and verticals computed exactly, other combinations
  show "—"), plus Clear and Review order.
- *News* — list of headlines (tag chip, source · time, move%, title, snippet);
  selected item gets a 2px accent left rail and accent 0.09 background.

**Right rail (300px)** — sentiment summary list with "Open tab ↗", then the news list.

### 2. Market map
Header (same wash + eyebrow pattern): "MARKET MAP" eyebrow + a generated sentence
("The tape is broadly higher — 41 of 61 names green, semiconductors leads and
consumer lags."), right side the ±3% gradient legend (190×6px, radius 3).
Body: 9 sector columns, `gap: 5px`, `padding: 14px 16px 16px`; each column
`flex-grow` = sector market cap, `min-width: 96px`, header row (sector 10px caps ink
0.55 + weighted average % in state colour), then tiles stacked with `gap: 3px`.
Tile: `flex-grow` = market cap (floored at 5% of the sector), `min-height: 20px`,
radius 5, `padding: 4px 7px`, heat fill; symbol 12.5px/600, percentage 11px tabular
ink 0.82 shown only when the tile holds >11% of its sector. Covered names (those with
full data) get `inset 0 0 0 1px rgba(240,237,230,0.10)` and a pointer cursor.
Footnote 10.5px ink 0.42.

### 3. Screener
Header: "SCREENER" eyebrow + live sentence "N names match your filters." + a
`Reset filters` ghost button (ink 0.20 border, radius 8).
Filter block (bottom rule ink 0.12): row 1 = "Sector" label (56px) + chips
(All + 9 sectors); row 2 = "Today" label + move chips (Any move / Green / Red /
Movers ≥1.5%) | divider | size chips (Any / Mega ≥500B / Large 120–500B / Mid <120B) |
divider | signal chips (Any / Bullish / Bearish / Neutral).
Chip: 11px, `padding: 3px 9px`, radius 6; active = accent 0.18 + accent text;
idle = ink 0.55 with ink 0.14 border.
Table grid (header 28px and rows 34px share it):
`150px 118px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px`, `gap: 0 10px`,
`padding: 0 16px`. Header cells are 9.5px caps, clickable to sort, accent text when
active. Row: symbol/name stack, sector, last, chg% (state colour), market cap, P/E,
yield, RSI, IV rank, consensus (accent text for buy ratings, down colour for reduce),
signal pill, and a `+`/`✓` watchlist toggle. Hover ink 0.05; selected symbol gets the
2px accent left rail + accent 0.10 background. Footnote strip at the bottom.

### 4. Account screen (`1120 × 700`, 50/50 grid)
**Left panel** — radial-ish accent wash `linear-gradient(160deg, rgba(79,214,232,0.10),
rgba(79,214,232,0.01) 48%, rgba(79,214,232,0))`, `padding: 38px 40px`, space-between:
logo lockup (22px mark / 17px wordmark) · headline 40px Newsreader "A terminal that
tells you what it thinks." + 15px ink 0.6 support paragraph (max 400px) · three proof
stats (22px/600 tabular over 10px caps): 61 large caps, 9 sectors, 7 checks per name.
**Right panel** — `padding: 38px 44px`, centred column, `gap: 20px`:
title 29px Newsreader ("Sign in to Meridian" / "Create your account") + 13px ink 0.5
disclaimer · full-name field (signup only) · email · password with a "Show/Hide" accent
link and, on signup, an 11px rule hint · "Keep me signed in" checkbox (15px, radius 4,
accent fill + ink-black tick when on) and "Forgot password?" (sign-in only) ·
primary button 44px, accent fill, `#0C0C0B` label, hover `#9FE9F4` · "or" divider ·
two ghost buttons (Continue with Google / Single sign-on) · footer switch line.
Fields: 42px, raised fill, ink 0.16 border, radius 9, 14px text.

---

### 5. Search (overlay, all views)
Opened by ⌘K / ctrl-K or clicking the top-bar field (which shows a `⌘K` hint chip).
680px panel, max 704px tall, centred 88px from the frame top over a `rgba(6,6,5,0.62)`
scrim; panel fill `#1A1A17`, radius 14, `0 0 0 1px #2E2E29, 0 24px 60px rgba(0,0,0,0.6)`.

- **Input row** (52px) — accent magnifier, 16px borderless input, Clear chip when the
  query is non-empty, ESC chip. Autofocused on open.
- **Results** — scrolling, 8px padding. Each group: 9.5px `0.14em` uppercase label +
  10.5px hint, then rows on a `1fr auto` grid (7px 12px padding, radius 8):
  lead 13.5px/600 (13px/400 for headlines, truncated at 440px), 11px sub beneath, and on
  the right either value + change% or a 9px uppercase meta chip. The selected row gets
  accent 0.12 + `inset 0 0 0 1px rgba(79,214,232,0.35)`; hover is ink 0.06.
- **Footer** — ↑↓ move / ↵ open / esc dismiss key chips, right-aligned live result count.
- **Empty query** — *Recent* (last three symbols opened, most recent first), *Jump to*
  (Market map · Screener · Today's movers — the last also sets `scMove: 'Big'` and sorts
  by change), *Try* (three syntax examples, accent-coloured, non-clickable).
- **Query parsing**, in order: option shorthand `/^([a-z.]{1,6})\s*\$?(\d+(\.\d+)?)\s*(c|p|call|put)?$/`
  → three nearest expiries, each opening the chain at that expiry · symbol ticker-or-name
  prefix, cap-ranked with exact ticker first, max 6 · sector name prefix → screener filtered
  · headline substring or tag prefix, max 4.
- **No results** — 19px Newsreader "Nothing matches "q".", a coverage note, and Start over.
- **Keyboard** — ↑↓ wraps through all groups as one flat list, ↵ runs the selected row,
  esc closes and clears. Only symbol results are written to Recent.

### 6. Viewing row (watchlist rail)
When the open symbol is **not** on the watchlist, a provisional row pins to the top of the
rail: 2px **dashed** accent left border, accent 0.05 background, a "VIEWING" eyebrow
(8.5px, `0.12em`) with a hairline rule and a dismiss ×, the usual symbol/name/last/change
layout at 78% opacity, the day-range track, and a full-width 24px "Keep on watchlist"
accent-outline button. Adding moves it into the list proper; dismissing falls back to the
first watchlist symbol. Search, map tiles and screener rows never write to the watchlist
directly — this row is the only path in from browsing.

## States
- **Loading** — skeleton blocks, 1.4s shimmer; bar placeholders pulse at 1.6s. No spinners.
- **Empty** — offer the first action ("Add the top eight"), not an apology.
- **No matches** — name the filter causing it and offer to drop that single filter.
- **Stale feed** — down-coloured banner, pulsing dot, Retry; values remain visible at 45%
  opacity and stop updating; The read keeps its last sentence with an "as of HH:MM" stamp.
- **Error** — scope to the failed panel (down-colour hairline box + Try again); the rest
  of the terminal keeps working.

## Responsive
- **≥1600** — three-column terminal as designed.
- **1280–1599** — right rail collapses (sentiment + news become drawer tabs); watchlist
  184px without the company-name line; read sentence 20px; conviction meter 170px.
- **1024–1279** — watchlist becomes an overlay from the top bar; chart keeps ≥300px.
- **<768** — single column, bottom tab bar, 44px minimum targets. Order: quote → read →
  range chips → chart → signal board → news. Option chain becomes a full-screen sheet;
  the market map scrolls sectors vertically instead of packing columns.

## Motion
Durations: 120ms hover · 220ms view change (fade + 6px rise) · 380ms price-tick flash ·
420ms conviction meter (scaleX from the left, 50ms stagger between cells) ·
loops at 1.4–1.6s. Easing `cubic-bezier(0.2, 0, 0, 1)` for entrances, linear for loops;
nothing bounces. The tick flash animates background only — digits never move or resize.

Never animate: price digits, table rows on sort, watchlist reordering, the chart on range
change. Under `prefers-reduced-motion` keep the tick flash; drop shimmer, pulse and rise.

## Interactions & behaviour
- **View switch** — top-nav items swap the workspace; the watchlist rail persists.
- **Cross-view selection** — clicking a heat tile or a screener row sets the symbol
  **and** switches to Terminal. Only names with full data are clickable.
- **Symbol / range / tab / expiry / news selection** — all re-render The read,
  the chart, the drawer and the rails.
- **Search** — ⌘K / ctrl-K toggles the overlay; a document-level keydown listener owns the
  hotkey (add on mount, remove on unmount). Running a result sets the symbol/view/tab and
  closes + clears the query. Selection never mutates the watchlist.
- **Screener** — filters are single-select per group and combine with AND; column
  headers toggle sort (first click: descending for numbers, ascending for strings;
  repeat click flips direction). `+`/`✓` toggles watchlist membership.
- **Auth** — mode toggle re-labels the title, CTA and footer and shows/hides the name
  field and password hint; password show/hide swaps the input type; the checkbox toggles.
- **Hover** — ink 0.05–0.11 wash on rows and ghost buttons, accent 0.09 on list rows,
  accent tint on chips; focus ring is 2px accent at 2px offset.
- No animation beyond instant state swaps; keep it that way unless asked.

## State
`view` ('terminal' | 'map' | 'screener') · `selA` (symbol) · `rangeA` · `tabA` ·
`expA` (expiry) · `newsA` (index) · `list` (watchlist) · `addOpen`, `draft` ·
screener: `scSector`, `scMove`, `scSize`, `scSignal`, `scSort`, `scDir` ·
search: `qOpen`, `q`, `qIdx` (flat index across groups), `recents` (3 symbols) ·
option chain: `expA`, `chainLegs` (max 4 × `{t: 'C'|'P', side: 'B'|'S', K, price}`) ·
auth: `authMode`, `fName`, `fEmail`, `fPw`, `pwShown`, `remember` ·
flag: `showGreeks`.

Derived per render: quote, chart series, signal rows, The read, heat groups,
screener rows, news. Series/chart results are memoised by `(symbol, range)`; in a real
app replace them with query results keyed the same way.

## Data
Two sources in the prototype:
- `DB` — 12 fully modelled symbols (price, %, market cap, P/E, EPS, dividend, beta,
  52-week range, average volume, earnings date, rating counts, put/call, IV rank).
- `MAP` — 61 large caps across 9 sectors (`[symbol, market cap $B, daily %]`) driving
  the market map and screener. Metrics missing for those names are derived from a
  deterministic symbol hash so they never shuffle between renders — in production these
  come from your market-data provider.

All figures are simulated; the UI says so in the top bar. Keep an equivalent
disclosure until real data is wired.

## Assets
No image assets. Icons are Phosphor Icons (regular) via CDN — substitute your icon set.
Fonts are Google Fonts: Newsreader and Onest.

## Screenshots
`screenshots/` (1× captures of the live prototype):
1. `01-terminal-overview.png` — Terminal, Overview tab (1660×1010)
2. `02-terminal-signals.png` — Terminal, Signals tab
3. `03-terminal-option-chain.png` — Terminal, Option chain tab
4. `04-market-map.png` — Market map view
5. `05-screener.png` — Screener view
6. `06-account-signin.png` — Account screen, sign in (1120×700)
7. `07-account-signup.png` — Account screen, create account
8. `08-foundations.png` — Palette and typeface board

## Files
- `screenshots/` — reference captures of every screen, 1× at design size:
  `01-terminal-overview` · `02-terminal-signals` · `03-option-chain-ticket` (shows a
  172.5/185 call vertical priced in the ticket) · `04-market-map` · `05-screener` ·
  `06-account` · `07-states` · `08-smaller-screens` · `09-motion` · `10-foundations` ·
  `11-search-empty` · `12-search-query` · `13-viewing-row`.
  The HTML is the source of truth where a screenshot and the spec disagree.
- `Stock Dashboard.dc.html` — the full design, in canvas sections: `5a` states,
  `5b` smaller screens (1280 laptop + 390 phone), `5c` motion, `4a` identity,
  `3a/3b/3c` type pairings, `2a` foundations board, `1a` the terminal.
- `DESIGN.md` — condensed design-system reference.
- `support.js` — runtime for the prototype only; do not port it.
