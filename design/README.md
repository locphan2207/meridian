# Meridian — design intent

The reasoning behind the product's design. Not a description of what it looks
like — that is generated on demand and lives in `current/`.

```bash
npm run design:snapshot     # captures the running app → design/current/
```

---

## Catching a design session up

The whole procedure. It takes about two minutes, and step 2 is the only one you
have to think about.

### One-time setup

The capture script drives a real browser, which is deliberately not a project
dependency — see `scripts/README.md`. Install it once, anywhere Node can find it:

```powershell
cd $env:USERPROFILE ; npm init -y ; npm install playwright-core
setx CHROME_PATH "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
```

macOS or Linux equivalent:

```bash
cd ~ && npm init -y && npm install playwright-core
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```

Open a new terminal afterwards so the variable is picked up. You never do this
again.

### 1. Capture the current state

```bash
npm run design:snapshot -- --bundle
```

Roughly 90 seconds. Writes `design/current/`:

| File | What it is |
| --- | --- |
| `BUNDLE.md` | The brief, the tokens and this intent doc, in one file |
| `*.png` | 13 captures — every view, both account screens, laptop and phone |
| `tokens.md` | Every token, resolved from the running app |
| `README.md` | Manifest naming each capture |

Add `--port=5173` to capture a dev server you already have open instead of
letting it start its own. It only ever stops a server it started.

### 2. Hand it over

Attach **`BUNDLE.md`** plus the two to four captures nearest what you're
changing. `BUNDLE.md` already opens with the framing — that this is a shipped
product, that the tokens are fixed, that every figure needs three states, and
what the constraints are — so there is nothing you need to write from scratch.

Then say what you want: *"I want to add \<feature\>. Design it to fit."*

Attaching all 13 captures is rarely useful. Pick the screens the feature
touches.

> **A local URL will not work.** A design session runs in the cloud and cannot
> reach `localhost`. If you want it looking at a live app rather than captures,
> forward the port publicly first — in VS Code: **Ports → Forward a Port →
> 5173**, then set visibility to **Public**. Close the tunnel afterwards.

### 3. When the design comes back

1. Implement it.
2. Add only the **intent** to this file — the rules the feature introduces or
   bends. Not its pixel dimensions; those live in the component's CSS.
3. If it supersedes something here, edit that in place. Two versions of a rule
   in one file is how the previous bundle went stale.

### What you never do

**You never update this folder to match the code.** That is the loop that broke
last time and produced screenshots of a product that no longer existed. Step 1
regenerates the look; you only ever hand-write the reasoning.

If you find yourself typing a hex value or a pixel dimension into this file, it
belongs in `src/styles/tokens.css` or a component instead.

---

## Why this file is short, and generated captures are not committed

This folder used to be a full design handoff: an HTML prototype, a runtime to
drive it, fifteen screenshots and a pixel-level spec of every panel. All of it
was accurate the day it was written, and all of it started drifting the moment
the product shipped. By the time anyone looked again, four of the screenshots
showed a chart, an app frame and a status chip that no longer existed, and the
spec described a simulated data layer that had been replaced with live feeds.

That drift was structural, not careless. A hand-maintained picture of a running
product competes with the product, and the product always wins — so every build
decision quietly turned into a documentation debt someone had to reconcile.

So the split is now by **what can be regenerated**:

| | Source of truth | Kept where |
| --- | --- | --- |
| The current look | The running app | `design/current/`, generated, gitignored |
| Tokens | `src/styles/tokens.css` | Code. `current/tokens.md` reports what resolved |
| Component anatomy | Each component's scoped CSS | Code, with rationale in docblocks |
| **Design intent** | **Nothing else** | **This file** |
| Unbuilt specs | Nothing else | `option-chain-ticket.md` |

Only the bottom two rows are written by hand, because only they cannot be
derived from something that already exists.

---

## What the product is

An equities terminal: a persistent watchlist rail plus three workspace views
(Terminal, Market map, Screener) and a signed-out account screen.

Its signature is **Signal Read** — the product states an opinion in a full sentence,
derived from eleven per-symbol checks, instead of only showing numbers. That is
the whole thesis. A view that shows figures without saying what they mean is a
dashboard, and there are enough of those; if a new surface can't say something,
question whether it belongs here.

The opinion is about the **signals, not the price**. "AAPL is slipping" on a day
AAPL was up read as a claim about the tape, and the stance is nothing of the
kind — it is the net of the checks. So the sentence speaks the meter's
vocabulary ("AAPL's signals tilt bearish — MACD and retail sentiment are
bearish, trend is bullish"), and the meter beside it is drawn to be read against
it: every bar is named (on hover — there is no row of the eleven names under
the bars, the owner's choice of October 2026), every check the sentence names
is a bar a reader can find, and the tally counts what the bars show. The meter is a
meridian, the brand mark's line (#196): a bullish check is a bar above a line
through its middle, a bearish one a bar below it, a neutral one a grey pill on
it and one with no data the same pill hollow, so which way a check leans is
where it sits, and colour only repeats it. The bars are spaced into the four
groups their order always had (#199) — Price (five), Street (two),
Positioning (three), Crowd (one) — 8px apart where the bars are 4 (7 and 3
below 768), and the four group words sit under them in the small label
where all four fit, a container query on the meter: from 1280, where it is
384px. One table, `CHECK_GROUPS` in `domain/checkNames.ts`, groups the meter
and the Signal Board alike. The sentence is drawn in its parts (#200): the stance italic in
its side's text tone ("are evenly split", "are neutral" and "not yet readable"
stay ink), each named check a dotted-underlined button that raises its bar and
shows its finding under the pointer or focus and opens the Signal Board at its
row, and the basis in the label ink. From 768 a seven-step scale under the
sentence places the stance between strongly bearish and strongly bullish. The meter is also the way in — it opens the
Signals tab, where each check says what it found — because a verdict a newcomer
cannot trace back to its evidence is an assertion, not a read. It carries no
percentage: a conviction score that could not say which way, over a basis the
reader could not see, was the one figure on the band that explained nothing.

---

## The rules a new screen inherits

These are the constraints that shaped everything already built. Design against
them, or expect the build to push back.

### 1. Absent means absent

Every figure has **three** states, and they are three different answers:

| State | Renders as |
| --- | --- |
| Pending — we asked, nothing back yet | A skeleton, shimmering |
| Absent — we asked, there is none | An em dash `—` |
| Failed — we asked, the source refused | A scoped `ErrorPanel` on that panel only |

Never a zero, never a plausible substitute, never a spinner. A fund has no P/E; a
name with no listed options has no put/call ratio; a listing younger than a
year has no 52-week low. Those are facts, and drawing them as `0.00` is a lie the
reader cannot detect.

**Design all three or the panel cannot be built.** This is the rule the original
prototype could not express — it always had a number to show, because it invented
them — and it is the one the implementation cares about most.

### 2. Provenance is disclosed, never faked

Nothing on screen is simulated. Every figure comes from a real upstream, and
*how current* a price is, is disclosed per name beside the price: the terminal
header's line under the headline — when it was read, on the reader's clock,
and how often its tier is repriced, or which session's close it is — and the
watchlist rail's slow-row time. The top bar's chip (`LIVE PX`, `DELAYED PX`,
`FEED ERROR`) did this job once for the whole screen and was removed in
November 2026 (see the log): a feed that fails is the stale banner's to say.

Every time of day on screen is on the reader's clock, in the browser's time
zone (owner, 6 November 2026, superseding "schedule times stay ET"): the
stamps, the `1D` chart's axis and its hover readout, the macro calendar's
release times. Where a time once carried "ET" it now carries the reader's
zone name (`PST`, `GMT+9`); where it carried none it still carries none. The
market is still computed on New York's clock — which session a bar belongs
to, where the session opens and closes, the session's date — so a reader in
Tokyo sees the same bars in the same places with different labels. A
session's date is the exchange's and is never shifted; a time of day shown
with a date takes the reader's date when its instant is another day where
they are.

A feature that would need invented data needs a real source first. This is not
negotiable: the product's entire credibility is that it does not make things up.

The same honesty applies to counts. The market map is the S&P 500 as State
Street holds it that day, under the eleven GICS sectors its sector funds
publish, with whatever industries Nasdaq files those names under — so the shape
of the map is a fact about the index that day and not a constant anyone chose.
A name whose move could not be established is drawn on the panel colour with an
em dash, not on the scale's flat colour, which would say it traded flat.

The map's colour is a scale built for its labels, not a transcription (#194,
the owner's decision of 14 November 2026, replacing finviz's ramp): OKLCH,
lightness `0.30 + 0.18t` and chroma `0.03 + 0.12t` for `t = min(|move|, 3%) / 3%`,
hue 158 for a gain and 25 for a loss, and exactly flat its own
`oklch(0.27 0.005 100)` — distinct from the gap between tiles and from the
panel. Lightness stops at 0.48 so the full ink clears 4.5:1 on every step
(4.98:1 at +3%, the brightest), and the tile's ticker and move are both full
`--ink`. The two arms brighten at the same perceptual rate, so the sign is
carried by hue from the first basis point rather than by a slate both sides of
zero share. Live and replay colour through the one function, `heatColor` in
`domain/heat.ts`; `--up` and `--down` are not used for it.

Each sector is an island (#206, the owner's decision of 14 November 2026): a
`--raised` card at `--r-control`, 6px of the map's panel between one and the
next, its name across the top in sentence case at 12px semibold and, where the
island is 150px wide or more and the whole name fits beside it, its move beside the name in the figure face and
the gain or loss text tone (`sectorHeader` in `domain/heat.ts`). Tiles are
rounded at `--r-tile-heat` and the island's surface is the seam between them.
The industries still cluster — sector, industry, tile, three nested treemaps,
so the semis sit together and the banks sit together — but an industry draws
no strip of its own: the strips were 8px type and most were cut short, and
their height went back to the tiles. Industries are Nasdaq's labels, a
different scheme from State Street's sectors, and the hover card names them
as Nasdaq's, with the name's index weight and market cap. No tile label is
under 11px: a tile that cannot hold an 11px ticker draws none, and stays a
button whose accessible name carries its ticker and move.

### 3. Tokens are fixed

Every colour, type step, radius and duration comes from `src/styles/tokens.css`.
No component hard-codes a hex value, a duration or a font size — a one-off
display size is written `calc(Npx * var(--type-scale))`, so it still moves with
the ladder (see Type).

A new screen that needs a new colour is usually a signal that something is wrong
with the idea, not a reason to add a token. The palette is deliberately narrow:
one warm near-black ground, one cyan accent, semantic green/red for **gain and
loss** (a price up or down, a profit or a loss), and verdict tokens of their own.
**The accent marks what can be pressed and a series that has no direction. It
never states a verdict or a figure** (refined from #188 by #241, 16 November
2026): a control, the selected row and the chrome on a control (the Plus chip
on the tab it locks) take it, and so does a line such as the Committee's median
path or today's Treasury curve, whose rise is not a gain; a number, a word that
judges, up/down data and a label that cannot be pressed — an eyebrow, a view's
label — never do (#426, which `check:ui` enforces); those are ink. A verdict is
cobalt or terracotta, its own tokens, never `--up`/`--down` (21 December 2026;
violet and amber from 19 December 2026).
Of the things that can be pressed, only two a screen are drawn in it at
rest (#446 A2, 23 December 2026): **the selection** — the open watchlist row,
by its tint alone — and **the primary action**. A chosen nav item or range chip
is `--surface-active` with body ink, an active tab an underline in body ink; links, icon buttons and outlined buttons
are ink, brightening to body ink on hover; a hovered row is `--surface-hover`.
Focus rings keep the accent.

**Text clears WCAG AA, and `check:ui` measures it** (#187, November 2026). No
label or caption is fainter than 60% ink: `--ink-tertiary` is 65% and
`--ink-label`, the one label and caption step, is 60% (6.2:1 on `--panel`), so
two labels that once differed by a few points of grey now differ by size and
weight instead, and a faint step written as a literal `rgb(var(--ink) / 0.4)`
is not available. What is drawn rather than read takes `--ink-mark` (55%) or
`--ink-mark-faint` (45%); a border, rule or track takes one of three steps,
`--ink-line-strong` (24%), `--ink-line` (14%) or `--ink-line-faint` (9%). A
small tag or badge is rounded `--r-tag` (4px); only `--r-round` is a pill.
Paddings, margins and gaps sit on a 4px scale — 4, 8, 12, 16 — with 1–2px
nudges inside small controls and pills (#446). Gain and loss have a **text tone**
each: `--up-text` and `--down-text` are what a figure, a word or a pill's
label is set in, and `--up`/`--down` stay for what is drawn — lines, bars,
fills, borders and the tick flash's wash — so a bar and the figure beside it
are one hue at two lightnesses. The strong verdicts follow: their text is
`--verdict-bull-text` / `--verdict-bear-text`. (`--down` was raised to
`oklch(0.66 0.2 25)` on 2026-10-22 so red text cleared 4.5:1 on an open-market
row's wash; text no longer uses it, and it measured 4.30:1 on the selected
row's.) The check composites each text node's colour over its ancestors'
backgrounds and fails under 4.5:1, or 3:1 at 24px and up (18.66px bold);
`data-contrast-exempt` with the reason beside it is the only way out. The
market map joined the check at 1440, 820 and 390 when its heat scale was
redrawn (#194).

**Verdicts have their own tokens** (`--verdict-bull`, `--verdict-bear`,
`--verdict-bull-strong`, `--verdict-bear-strong`, `--verdict-neutral`,
`--verdict-absent`, and the meter's `--meter-line`), since October 2026, in two
volumes by the owner's call. The
**strong** pair is a cobalt for bullish and a terracotta for bearish, and draws the
read band's main meter and tally, the bullish / bearish verdicts on the signal
board, the Signals tab's evidence — the Stocktwits bull/bear split and the
analysts' buy/hold/sell bar and counts — the sign-in page's meter and the share
cards. (The
screener's last column shared them until #417; it is now Today, an arrow in
`--up` / `--down` ink and the words Up, Down or Mixed, because it was never
Signal Read.) Since #201 a verdict is a mark
and a word, not a boxed pill: the check's meter cell in miniature, then
"Bullish" or "Bearish" semibold in `--verdict-bull-text` / `--verdict-bear-text`,
"Neutral" in `--ink-secondary` at regular weight, "No data" in `--ink-label`,
in sentence case — and a check whose read failed says "Unavailable", never
"No data". The **soft** pair, the same cobalt and terracotta muted, draws the rail's
mini-meter alone. Neutral and
absent have one form: neutral an opaque grey (41% ink mixed into the panel,
`#6F6E6A`) so the meter's line stops at it rather than showing through, and
absent the surface it sits on with a 1px outline at 55% ink. The line is 26%
ink. Where each sits — above, below, on the line or hollow — is one table,
`domain/meterCell.ts`, which every meter draws from (#196). Verdicts used to borrow `--up`/`--down` outright; the soft
pair came in because, with the rail's % column and the quote header beside
them, the screen was a wall of red and green, and the stance is about the
**signals, not the price**. From 2026-10-23 to 2026-12-19 the strong pair held
the price colours' values; it now has hues of its own, so a verdict can never be
read as a move. Cobalt and terracotta sit at equal perceptual lightness
(`L=0.72`), stay `54°` clear of the cyan accent, stay apart under red-green
colour blindness (blue vs warm orange-brown), and stop reading as SaaS purple
plus warning amber. Fear & greed took the verdict pair on 2026-12-19, the
owner agreeing: greed reads like bullish and fear like bearish. 70 and up is
`--verdict-bull-strong` (score `--verdict-bull-text`), 55–69 the soft
`--verdict-bull`, below 40 `--verdict-bear-strong` (score `--verdict-bear-text`);
40–54 is the body ink and there is no soft fear.
A falling yield and a louder mention count stay
untoned (rule 5). A figure the board already gives a verdict on is not toned a
second time by a threshold of the panel's own. That is why the put/call figure
is plain: a second colour on the same number could disagree with its verdict.

An earnings beat or miss keeps `--up`/`--down`: it sits on the Earnings tab
beside the reaction bars, which are price moves, and is not one of the board's
checks. Fear & greed is not a check on the name but a market-wide index, and
draws the verdict pair, not `--up`/`--down` (2026-12-19; see History).

Buy and sell indicators — the Ownership tab's insider and institutional share
changes and marks, and the Politicians view's purchase/sale marks, amount bars
and timeline bars — take the strong verdict pair rather than price
`--up`/`--down` (owner, 2026-12-21): buying and selling are sentiment-related
positioning, not price moves. An insider's purchase, an institution's addition
and a member's purchase take `--verdict-bull-strong` on marks and bars
(`--verdict-bull-text` on figures); a sale (open-market or scheduled), a trim
and a member's sale take `--verdict-bear-strong` (`--verdict-bear-text` on
figures). Grants, non-market transfers and exchanges are not buys or sells and
stay untoned (`--verdict-neutral` / ink); `tradeDirection` in
`domain/ownership.ts` and `tradeTone` in `domain/congressFeed.ts` are the lists.
On Ownership, colour goes on the figures and mark only — never a label, never a
row's background — and on one figure per row: a holder's Change is toned and the
% beside it is not, because the change bar already draws that percentage in
colour. Since #243 (16 November 2026) cyan is not used on the tab at all: what
told a decision from a timetable — cyan's dot, label and wash on an open-market
row — is now each row's mark, `tradeMark` in `domain/ownership.ts`: a
scheduled-plan sale a hollow ring and any other sale a filled dot in
`--verdict-bear-strong`, a buy a filled dot in `--verdict-bull-strong`, a grant,
transfer or other a short neutral dash (`--verdict-neutral`). The words stay
beside it.

### 4. The interesting logic is pure

Anything worth calling a score, a ranking or a verdict should be expressible as a
plain function over inputs, with no framework in it — that is what makes it
testable and readable by someone who doesn't know the UI framework. If a new
feature's logic can only be described in terms of components, it probably isn't
designed yet.

### 5. Green is gain, red is loss

Green and red mean gain and loss: a price up or down, a profit or a loss. They
are not reserved for price. They are still reserved for *that*, though, so
nothing is green or red because it is "good" or "bad" in a way no figure on the
screen states, and the accent never stands in for either.

Macro is the one place that does not use them. Its figures have a direction and
are not obviously a gain: a CPI print against its survey, a yield rising, which
is a bond price falling. A release is tiered with a filled dot against a ring
instead, and Macro's UI is unchanged. Buy and sell activity on Ownership and
Politicians moved off `--up`/`--down` onto the verdict pair on 2026-12-21
(buys and sells are sentiment-related positioning, not price moves; Rule 3),
keeping the bar's position, the mark's shape and the "Buy"/"Sell" word so
colour is never the only cue.

The Earnings tab's Flow view is where profit and loss are drawn. Gross,
operating, pre-tax and net profit are green when positive; a gross, operating,
pre-tax or net loss is a solid red node that carries on to the bottom line at
the right edge. Costs are a muted red — money leaving, quieter than a loss —
and the part of a cost nothing covered is outlined in the loss's red, because
that part *is* the loss beside it. Revenue and its segments keep the accent.

The option chain uses neither, anywhere in the tab (owner, 16 November 2026):
**colour says how much and where the stock is, never which way.** A call can be
sold to be bearish and a put sold to be bullish, and every contract counted in
volume or open interest has a buyer and a seller, so no side of a chain has a
direction. Bid and ask are ink; in the money is a neutral ink shading, the
same on both sides; volume and open interest are bars of the accent at two
strengths, open interest the stronger; the expected move is an accent bracket
on the strike column, and the spot its dashed rule.

### 6. State the gap rather than filling it

Rule 2 says a feature that would need invented data needs a real source first.
Its corollary showed up when the Macro view was built: the number a reader
arrives for — the market-implied odds of a cut — has no free source, and the
plausible substitutes all *look* exactly like the real thing.

So the panel says what it does not have, in the same voice it says everything
else, and draws the real things it does have beside the space where the missing
one would be. That is a design decision with a shape: the disclosure is body
copy under the panel it belongs to, not a tooltip and not a footnote nobody
reads.

Two more of these ship with the same view — the projections are medians and not
the dot plot, and the release calendar reaches six weeks where the meeting
schedule reaches two years. Each is stated where a reader would otherwise assume
otherwise.

---

## Brand

The mark is a **meridian**: a circle cut by a single horizontal rule. Drawn as a
circle with an inset ring and an absolutely positioned bar at exact centre —
stroke ≈ 7.5% of diameter. The wordmark is Newsreader, uppercase, tracked at
`0.2em`.

- Accent cyan mark on dark, ink mark on light — **never both colours in one
  lockup**.
- Minimum 17px mark in UI chrome; wordmark never below 14px.
- Mark-to-wordmark gap ≈ half the mark's diameter.

## Type

Three faces, one role each, and the division between them is the point
(#198, 14 November 2026):

| Role | Face | Token | Used for |
| --- | --- | --- | --- |
| Voice | Newsreader | `--font-display` | Sentences — Signal Read's, a view's, the rail's — page titles, a company's name, the ticker symbol and the last price in the quote header, and a page's one headline figure (Macro's target range) |
| Chrome | Onest | `--font-ui` | Words you read or press: names, sentence-case labels, buttons, tabs, the ticker symbol in a row |
| Measure | Geist Mono | `--font-num` | Every other figure — prices, changes and percentages in rows and tiles, counts, volumes, caps, dates and times, axis labels, keyboard hints — and the small labels: eyebrows, column heads, tags, at 11px in sentence case, untracked (#446) |

The pairing became a trio and the thesis extends: a serif for the opinion, a
mono for the measurement, a grotesque for everything in between. Meridian
calls itself a terminal, and while its figures were set in the face of the
words around them a column of prices read as more text; tabular numerals kept
the digits aligned without making them look like measurements. When a new
element is display type, ask whether it is genuinely the product speaking —
if it is just a big number, it is the measure (the Fear & Greed score and a
mention count moved there in #198).

The rule is by role, not by character: a figure inside a sentence stays in
the sentence's face, and a line that is mostly words keeps the UI face with
only its figure in the measure — the as-of line under the headline sets its
time in Geist Mono and "As of" and "refreshes every 20s" in Onest
(`stampParts` in `domain/priceStamp.ts` cuts it). The face is set beside each
figure's own rule (`font-family: var(--font-num)`), where its size, colour and
alignment already are, rather than through a utility class that would have to
be added to the markup of forty components and win against their scoped
rules; `.section-label` in `global.css` carries it for the labels that share
that class. Not yet in the measure, because the figure sits inside words that
would need cutting first: the meter's tally ("7 bullish"), a headline's age
beside its outlet, the screener's pager, a profile's headcount. The map's
sector names stay in Onest; the sector's move beside one is a figure and is in
the measure (#206).

Geist Mono is self-hosted as the other two are — `@fontsource-variable/geist-mono`
(OFL-1.1), imported in the root layout beside Newsreader and Onest, served
from the app's own origin, one variable file across weights 100–900 of which
400–600 are used. Nothing fetches a font from a third party at runtime.

Two rules that hold everywhere: all numerals carry `tabular-nums`, so columns of
figures don't shift as they tick — Geist Mono's digits are tabular already, and
the setting stays on `body` for the two faces behind it; and negative numbers
use a true minus `−` (U+2212), not a hyphen, which Geist Mono's Latin file
carries at a digit's width.

**The sizes are one ladder, one factor and one lift, on an 11px floor at
every width.** Every `--text-*` step is its pixel size multiplied by
`--type-scale`, plus `--type-lift`. The scale is `1` up to 1599 and `1.1` from
1600; the lift is `0px` from 1024 up and `1px` below it — a phone, a tablet,
and a phone held sideways. At the desk (#195, 14 November 2026):

| Steps | Size | For |
| --- | --- | --- |
| `--text-tag`, `--text-micro`, `--text-label` | 11 | labels, column heads, pills — the floor |
| `--text-caption`, `--text-small` | 12 | captions, chips, readouts |
| `--text-row`, `--text-figure`, `--text-ui` | 13 | table rows, figures, the interface |
| `--text-lead`, `--text-control` | 14 | form copy, controls |
| `--text-input` | 16 | text typed into a field — never under 16, at any width (#207) |
| `--text-body` | 15 | prose |
| `--text-hero-stat` | 18 | a stat that heads a card |
| `--text-symbol`, `--text-read`, `--text-page-title` | 28 | the symbol, the sentence, a page's title |
| `--text-price` | 46 | the last price |
| `--text-auth-headline` | 54 | the sign-in page's line |

The mock's ladder ran from 9px, and at 1440 the terminal's median was 11.5px,
27% of its characters under 11px and 65% under 12 across twelve sizes; the
screener's 76% were under 12; and the symbol (23), the price (32) and the
sentence (25) sat within a few pixels of each other, so nothing led. Now the
small text is three steps a pixel apart and the display type is three steps
far above it: the price is the largest thing on the terminal and the symbol and
the sentence lead everything below it. Signal Read's sentence steps down where
its column narrows, to 24px from 1024 to 1599 (two lines at 1440 for every
name measured) and to 22 on a tablet; its box holds two lines, or three where
the column is narrower than 29em of its own size, so the band does not grow
when the read lands.

On a big screen the rails and the dense grids are fixed widths, so the extra
room went to the chart and to empty space beside the screener; from 1600 the
words take a tenth of it. The step is the layout breakpoint, where the terminal
becomes three columns, and it puts 15- and 16-inch laptops on the larger type
(a 16-inch MacBook opens at 1728). 1660, the width `check:ui` and the design
captures run at, renders at `1.1`. The widths are measured with the ladder, not
promised unchanged: at 1280, 1440, 1600, 1728 and 1920 no cell clips and no row
scrolls sideways that did not ask to, and the widths that would have were
widened with the ladder — below.

**On a phone and a tablet the ladder is lifted, not scaled.** A factor was the
wrong tool: at ×1.2 the display type grew with everything else and the
screener's headline and the terminal's company name took second lines while the
micro caps were still under 12. A fixed number of pixels keeps the gap between
neighbouring steps exactly as drawn. In October the lift was 2px over a ladder
that started at 9, which is what cleared 11pt (Apple's smallest style), 11sp
(Material's) and 17pt (iOS body) on a phone; measured then at 390×844, 57% of
the characters had been under 11px. Apple sets the same point sizes on iPad as
on iPhone, so 768–1023 — an iPad in portrait, a phone on its side — takes the
same lift.

Those sizes were right, and #195 kept them: the desk's steps rose to meet them,
so the lift is now 1px. Over the new ladder +1 leaves no step on a phone or a
tablet smaller than it was and none more than a pixel larger, the smallest at
12; +0 shrank the micro caps and the figures, +2 grew half the ladder by two
pixels. Nine steps are declared again below 1024 at the sizes they rendered at
under the old ladder, because +1 would have moved them: body (17), the control
(16 — under 16 iOS Safari zooms the page into a focused input, and no input
below 1024 is under it), the UI default, the page title, and the five display
sizes, which #195 changed for the desk alone. The price is 46 at the desk and 34
on a phone, as it was. One-off sizes off the ladder add the lift at their call
site, as they multiply by the scale.

**Inside the drawer, the reading lift: two more pixels.** Below 1024 the
drawer's panels — Overview's figures, the headlines, the signal rows, the
earnings, the registers, the chain — render 2px over the chrome around them,
3px over the desk. On a small screen the drawer is the thing the screen is for:
the owner's call in October 2026 was that what a reader does on a phone is read
the tab's content, so that is where the size goes, and the tab bar, the quote
header, Signal Read and the chart keep the base lift. It is `[data-reading]`,
on the drawer's tabpanel only, and `tokens.css` declares the ladder on that
attribute as well as on `:root` — a custom property resolves where it is
declared, so a lift set on a descendant would otherwise change nothing below it.
It was 4px over the old ladder and is 3 over the new one, re-derived as the base
lift was: no panel step smaller than it was, none more than a pixel larger.
+2 over the base is the most 390 held clean; +3 cut the Ownership registers. At
360 it needed three things to give way, each by the answers under Responsive:
the registers' figures size to their text rather than the desk's tracks and an
owner's name wraps rather than losing its last letters; the Earnings controls'
label breaks between "Reaction history" and "· last four quarters" instead of
pushing the tab sideways; the bar cards are a 2×2 grid whose figures are 11px
at every width, unlifted (#242). From 768 to 1023 the drawer is a pane of fixed height and pays for
the lift in rows per pane rather than page length.

That floor is checked: `check:ui`'s phone, tablet and desk suites fail on any
visible HTML text under 11px, at 390, at 820, and at 1440 and 1660. SVG is
drawn to its own geometry and is not counted, and nothing else is exempt. The
map's tiles and block headers carried a `data-small-type` exemption until
#206 (14 November 2026): the tiles now draw no label under 11px, the sector
header is 12px, and the industry strips are gone, so the exemption was
removed from the markup and from the check.

**A width that holds words grows with the words.** Where a fixed width holds
text that must stay whole, it is written in terms of the step that sets the
text, so it follows the ladder, the scale and the lift without a second copy of
any of them: the Ownership tab's two date columns are 6.8 and 8.4 of
`--text-row`, and the
option grid's floor the strike's 74px plus every column at its widest head
("OPEN INT", 6 of `--text-tag` in Geist Mono since #198) and 8px of air. That last floor holds at
every width since #195: below 1280 the twelve heads no longer fit the drawer
at 11px, so the grid scrolls sideways as it does on a tablet, its head moving
with its rows (with the eighteen heads of the greeks, until they went on 26
November 2026, it did so at the desk too). Fixed widths that are not text keep
their pixels; the screener's figure columns are those, and since #208 the
name (from 140, 180 from 1600) and the sector (from 100, 124 from 1600) take
the width beside the grid as fractions. The top bar's search field grew 220 → 242 there until #203 made it 190
at every desk width, its placeholder the one word "Search". The map's tile
labels are not on the ladder: they are sized from each tile's area, which is
geometry rather than reading type — but never under the 11px floor (#206); a
tile too small for that draws no label.

## Motion

Durations and easing live in tokens. What does not, and cannot, is the list of
things that must **never** animate:

- Row and table price digits (watchlist rows, screener rows, overview cells,
  extended prints) — the tick flash animates background only; digits never move
  or resize. The terminal quote header's headline price is the single
  intentional exception (#500): its tabular odometer digit reels roll vertically
  in place on live ticks, symbol switches, and chart crosshair scrub without
  moving or resizing surrounding layout, and snap instantaneously under
  `prefers-reduced-motion` while keeping the directional tick flash.
- Table rows on sort.
- Watchlist reordering.

The principle underneath: motion is for changes the reader chose. Data moving on
its own must not also move the layout, or reading a number becomes a chase.
Nothing bounces. Under `prefers-reduced-motion`, keep the tick flash and drop
shimmer, pulse, the headline price reels' roll (digits swap instantaneously),
the meters' blink and chop, and the rise.

### The two things that may move

Everything that animates has to be one of these. If a proposal is neither, the
answer is no, and "it feels flat otherwise" is not an argument — a terminal is
read, not watched.

**1. A change the reader chose.** The route change, and only the route change:
fade and rise 220ms as the workspace is replaced. On desktop, the same chosen
route change glides the left navigation dock's active glass lens along its
vertical capsule to the incoming destination on a restrained spring ease,
hiding cleanly on non-destination pages and snapping instantaneously under
reduced motion (#515). It is deliberately the smaller
of the two categories. A terminal is not a site you are being walked through, and
a product that acknowledged every click would spend its motion budget on things
the reader already knows they did.

The one other thing in this class is a pointer's own position, which is not a
click and is not acknowledged as one: **the conviction meter under a mouse**
rises as a wave that follows the pointer. Anywhere in the zone — 12px above the
meter down to the foot of the button — the cell in the pointer's column is the
crest — the nearest bar centre, so a group's wider gap splits at its middle
like any other — with its neighbours at half the crest's extra height and the
next pair out at a quarter, the arrival's three-cell crest with a shoulder each
side.
Each cell rises in its own direction: a bullish bar further up from the line,
a bearish one further down, a pill swelling about it — a bar to 1.4× its
height, under the arrival's 1.5× peak, and a pill to 2× (`WAVE_RAISE`).
How high the wave stands follows how near the pointer is: all of it from 6px
above the meter and anywhere over the button (meter, tally and link), fading to
none at the zone's edge. Every cell eases on `--dur-hover`, so the crest is
pulled along behind a pointer drawn across the meter. The crest carries its
short name (the label `checkNames.ts` gives the meter) once the wave is at half
height, in the half of its slot its check leaves empty — under the line for a
bullish bar, over it for a bearish bar or a pill — so it stays inside the
meter's box. It answers a question the reader is visibly asking — which bar is
this? — now the only place a bar's short name is drawn, without the wait of a
native title. It moves nothing: `scale` from each cell's end on the line (a
pill's centre), painted over the band's own padding, the label out of flow,
and the zone it listens in is band padding beside the sentence, never the text
or the chart. Only on `(hover: hover) and (pointer: fine)`; never while the
read is loading; and a cell rises only once its own arrival has ended, so the
arrival is never interrupted, multiplied or replayed. Below 768 it rises
without a label, and its zone stops at the 7px gap under the sentence. Under
reduced motion it still rises and names itself, unanimated.

**2. A measurement drawn once, on arrival.** The conviction meter's cells, the
fear & greed arc and needle, the map's sector
blocks, the earnings reaction bars. These are the product doing the one thing it
exists to do — answering — and the animation is the answer arriving. This is
where the motion goes, because this is the only moment the product knows
something the reader does not.

The earnings bars scale out of the axis rather than fading, and that is the
distinction rule 2 turns on: the *length* of a bar is the reading, so growing it
draws the measurement, where fading a full-height bar in only announces that
something appeared. The map's sector blocks fade for the mirror-image reason —
a treemap cell is already at the rectangle its area means, and scaling it would
misreport that area on the way. Scale what a length says; fade what a position
says.

Overview's performance bars (#197) are lengths too, and are deliberately not on
this list: they are drawn at rest. Seven bars that grew on every opening of the
tab would be the tab acknowledging a click, not a measurement arriving — the
figures beside them are the reading, and the bars only let them be compared.

The second one carries a condition that is easy to lose and expensive to lose:
**it fires on arrival, never on a refresh.** Every one of these surfaces sits
over a polled upstream, and a gauge that re-swept itself each time the tape
answered would be data moving on its own, which is exactly what the rule above
forbids. In practice the keys do it: a block keyed by sector name and a tile
keyed by symbol are updated rather than replaced when prices move, so there is
nothing for a mount animation to replay on. A new surface that wants to be drawn
has to say what stops it being drawn again.

The conviction meter's cells do both at once, and that is its wave: each cell
grows out of the line in its own direction, past its height, and settles back
— a bullish bar up from the line and a bearish one down from it, to 1.5× its
height at the peak (`--wave-peak-bar`), a neutral or hollow pill about the
line, to 2× (`--wave-peak-pill`). The cells start a beat apart on their own
`--stagger-wave` (90ms), and each arrival lasts four beats (`--dur-wave`,
360ms), peaking at its middle on a symmetric sine (`--ease-wave`) each half,
so at every crest three cells are in motion: the middle at its peak, the one
behind half-way down from its own, the one ahead half-way up to its own. The
crest travels left to right across the eleven cells as they land, so the
answer arriving is visibly one gesture — 1.26s end to end. It is drawn with
`scale` alone, from each cell's end on the line, so the overshoot is painted
over the band's padding — 7px past the meter's 56px box at most, inside the
13px the band has — and the band never changes height and nothing below it
moves (measured pending, mid-arrival and settled at 1440 and 390, #196). What
stops it replaying: the cells exist only once the read has settled, so a new
symbol (pending, then settled) plays it and a quote poll does not; a check
that flips on a poll takes its new place at once and crosses colour, and the
animation's name does not change with the place, so nothing restarts it.
The signal board in the drawer does not animate at all: its verdicts appear at
once when the read settles (the owner's call, October 2026 — the row-by-row
arrival replayed on every opening of the tab and read as a delay; kept by
#201). It lists the checks under the meter's four groups (Price, Street,
Positioning, Crowd — `CHECK_GROUPS`), each header naming what its group reads
and tallying its rows ("3 bullish · 2 neutral", `domain/signalBoard.ts`), and
each row starts with its own meter cell (`GLYPH` in `domain/meterCell.ts`), so
a row is matched to its bar by shape. The evidence — Coverage, Positioning,
Crowd, and Fear & greed, which says it is market-wide — is four `--raised`
cards beside the board from 1024 and under it below.

One loop is allowed, and only one: **the meters' loading blink.** While a read
is out, each of the eleven bars blinks between two greys on its own period and
from its own offset (`--dur-blink-*`, `--delay-blink-*`, a fixed table indexed
by position), so the meter flickers like a machine's indicator lights — never a
wave, never in step. On the band's meter the blink also **chops**: each bar is
a grey pill on the line that grows and shrinks about it on two swells of its
own, one on its blink period and one on a second, non-harmonic table
(`--dur-chop-*`, `--amp-chop-*`), so the row moves like choppy water with every
bar out of step with the next. The chop is `scale` and `transform` about the
pill's centre, so it is symmetric about the line and no frame of it is above or
below — none implies a direction — and never past 4× (a 24px pill, short of a
bar). The rail's mini-meters blink only, each a 6×3 bar on the middle. It is neither class above, and it is allowed because it is
a loading state, which the States table already permits — "here is the shape of
what's coming", and the shape here is eleven checks read independently, each
settling when it does. What bounds it: greys only and always below the neutral
fill, so no frame of it can be read as a verdict; on the neutral cell's box,
with the chop painted about it, so nothing moves when the read lands; a fixed table, so nothing
about it is generated; it ends the moment the read does; on the rail only the
one row on the wire blinks, the queued rows holding still; and under reduced
motion it is a still, flat grey bar.

A value that changes *after* it has been drawn eases to the new one rather than
snapping — the dial's needle, a conviction cell whose check flipped. That is not
a third category; it is the same measurement, and only its colour or angle moves,
never its position — with one exception since the meter became a meridian: a
cell whose check flipped side takes its new place at once, because its place
is the reading, and an eased slide from below the line to above it would draw
every reading in between.

### Sets land on one beat

Anything that arrives as several related results — eleven checks, twelve sectors,
four reported quarters — staggers on a shared beat, in the order the data is
already in: `--stagger` for the map, the median path and the earnings strip,
`--stagger-wave` for the meter's checks. (The signal board used to share that
beat with the meter; it now appears at once — see History, 2026-10-28.) Where a set is too
large for a per-item delay to fit in one gesture, stagger the *grouping* instead —
the map does this by sector, which is also the thing the map is organised around,
and the earnings strip does it by print rather than by each of its twenty bars.
The five windows of one quarter are a single story and land together; the
quarters land one after another, left to right, ending on the most recent.

### The condensed bar slides — an exception, dated

**2026-10-28.** The terminal's condensed bar (Responsive, and issue #96) slides
in and out over 220ms of height and opacity on `--ease` / `--dur-view`, rather
than snapping as rule 1 is written. The owner chose it over Snap with both
recorded side by side. It clears the bar the route change set, for the route
change's reason: the bar answers a scroll the reader chose, it replaces the
whole header above the drawer rather than acknowledging a click, and it never
moves on a data refresh — prices and verdicts change inside it in place. Under
`prefers-reduced-motion` it snaps. This is not a precedent for tabs, panels or
controls; they stay under rule 1 as written.

### The price chart morphs on range or symbol change, and marks a live session — dated

**2026-12-28.** Switching timeframe or symbol on the terminal price chart (#501)
morphs the regular-session price line and its area wash smoothly from the
outgoing curve to the incoming one on a cubic ease-out without bounce, while
stroke and wash tokens crossfade between `--up` and `--down`. It qualifies under
rule 1 because the reader explicitly chose the timeframe or name, and keeping
the curve continuous preserves spatial orientation across horizons without
shifting layout. Rapid switches cancel any in-flight frame immediately and
retarget from the curve's current position; overlay toggles, viewport resizes,
and steady-state live ticks still update in place so reference lines, earnings
markers, and note pins never drift from the series.

During an open regular New York market session only — gated strictly on the
authoritative session state (`isRegularSession`) and never simulated during
pre-market, after-hours, overnight, weekends, closed sessions, or historical
scrubbing — the rightmost regular-session point carries a soft radar-pulse ring
and halo in the line's directional token (`--up` or `--down`). Outside the
regular session it rests as a calm static dot. Under `prefers-reduced-motion`,
the curve snaps immediately with no animation loop and the live endpoint stays a
calm static dot with no pulse.

### Turned down, and worth staying turned down

Four gestures were built against rule 1, reviewed, and removed. None of them was
wrong on its own terms — the ⌘K panel rising, the drawer's tabs sharing the view
change, the mark drawing its own rule on the account screen. They were removed
because together they made the product answer back, and a terminal that
acknowledges every keystroke is a terminal competing with the figures on it.

That is the standing bar for rule 1, and it is high: the route change clears it
because a whole workspace being replaced with no motion reads as a broken frame.
A panel, a tab and a logo do not. **A gesture has to earn rule 1 against the
route change, not against nothing** — and a new one that cannot say why it is
more like a view change than like a tab is a no.

Two more were rejected before being built, for the second rule's reasons rather
than the first's. A count-up on the fear & greed score: the arc is a shape and
can be drawn, but the score is a figure, and a figure that rolls to its value is
one you cannot read until it stops. Watchlist rows on add: an add is chosen and
would have qualified, but sign-in puts a whole stored list on the rail at once, so every
row would animate on restore — rule 2's condition failing in the open.

### Reduced motion

CSS animations opt out with `@media (prefers-reduced-motion: reduce)`, and that
covers everything drawn on arrival. A compiler-driven Svelte transition cannot —
no media query reaches a `fly` — so the route change reads the preference as a
value in `(app)/+layout.svelte`. Under it the rise and the fade go entirely
rather than shortening; a 60ms version of a movement someone asked not to see is
still the movement.

Two things are kept: the price tick flash, which moves nothing and is the only
signal a number changed, and the map tile's hover hairline, which is a pointer
position rather than an animation. The map's replay snaps its tile colours
under it but still steps frames when played: the frames are the content the
reader asked for, not decoration (History, 2026-11-06). The price chart's curve
morph snaps without running an animation loop, and its live-session endpoint
drops its radar pulse to stay a calm static dot.

## States

Five, and each has a stance rather than just an appearance:

| State | Stance |
| --- | --- |
| **Loading** | Skeletons, never spinners. A spinner says "wait"; a skeleton says "here is the shape of what's coming" |
| **Empty** | Offer the first action ("Add the top eight"), not an apology |
| **No matches** | Name the filter causing it and offer to drop *that one filter* |
| **Stale feed** | Notice-yellow banner (`--notice`; red is a price loss, terracotta a bearish verdict), pulsing dot, Retry. Values stay visible at reduced opacity and stop updating; Signal Read keeps its last sentence with an "as of" stamp |
| **Error** | Scope it to the panel that failed. The rest of the terminal keeps working. Never red; under the stale banner a muted line, alone a neutral box (History, 2026-12-23) |

The last one matters most: a single dead upstream must never take the screen with
it. Every panel degrades on its own.

**Inside a panel, a failed read is a third state of the figure, not a dash.**
Overview (#197) draws it per tile and per bar: a skeleton while the company
record is out, an em dash when it answered with nothing (a fund's P/E), and
"Unavailable" when the read behind that figure failed — named once under the
tiles ("Nasdaq's summary did not answer"), the way the profile's Sources line
names a source that did not answer. A bar with no value draws nothing, never a
zero-length bar. When the whole record failed, each card holds a scoped error
panel with a retry, and the profile beside it stands.

**Overview is three cards.** The profile, wider, with performance beside it
from 1024 at 3 : 2 and under it below; then Key statistics as tiles — label
above, value under it at `--text-hero-stat`, `repeat(auto-fit, minmax(min(200px,
100%), 1fr))`, five across at 1440 and one column on a phone. Performance is one
row a horizon, each a bar against a zero line on one scale set by the largest
move (`domain/overview.ts`), a fall extending left of zero; "vs S&P, 5d" sits
under a rule because it is a relative figure. The 52-week tiles carry the
price's distance from each bound in the gain and loss text tones; that replaced
a Range block of its own.

**On the sign-in screens a feed is never a state at all** (#207). The brand
panel on `/signin`, `/signup` and `/reset` draws two live cards — the market
map's own sentence (`mapSentence`) with its breadth, and the Signal Read of the
tape's heaviest name, its sentence `readFor`'s own off `/api/read` — each with
the time it was read on the reader's clock, over three counts (the listings
the screener searches, `CHECK_COUNT`, the names on the map). Pending is a
skeleton; a read that fails is not drawn, with no error, retry or stand-in,
and the panel closes up — at worst the headline and the checks' count. The
page makes those three cached reads once and never polls. The form comes first
in the document, and below 1024 first on screen, the cards following it; at
390 they hold cleanly, so they are kept rather than dropped. Fields are 48px
with 16px type.

## Responsive

**Targets.** Every button, tab, field and standalone link takes a press of at
least 24×24 from 1024 up, WCAG 2.2's minimum for a mouse, and 44×44 below
1024, where every screen is touch-sized — the floor this file asked of the
phone alone until November 2026 (#189). `--target` in `tokens.css` is the
number. The press may be larger than what is drawn: the `.target` utility
(`global.css`) hangs an empty area of that size round the control, so a 22px
avatar or an 11px remove glyph keeps its look and a row keeps its height. Where
neighbours are too close for that — the movers' lines, the range chips on
touch, the screener's presets and token remove buttons — the control itself grows, and only there. A link
inside a sentence is exempt, as WCAG exempts it. With a mouse the watchlist's
remove control is drawn only while its row is pointed at or holds focus; on
touch it stays drawn, as a 44px box at the row's right edge. Signed out, the
account control says "Sign in". `check:ui` measures the press itself, not the
box (`underTarget()`), at 1440, 820 and 390, and anything deliberately smaller
carries `data-target-exempt` with its reason beside it.

**The top bar** is one row at every width, left to right: the watchlist toggle,
the lockup, then from 768 the index-fund strip, the inspector toggle on the
terminal from 1024, the session word and its dot, the theme toggle, the search
field and the account control (#203, #484, #523). Primary view navigation never
sits in the top bar: below 768 it lives in `BottomTabs` and from 768 up in the
left `NavRail`, keeping the bar dedicated to branding, live market tape,
search, and account controls. The strip is SPY, QQQ, DIA and IWM, each its
symbol and its day move — outside the session the last close's, with no date —
linking to its terminal, and it takes the bar's remaining width, right-aligned.
Its figures are the shared `state/indexFunds.svelte.ts` snapshot. A fund that
does not fit is dropped whole from the end, never clipped or ellipsised; pending
is a skeleton per fund and a fund with no move draws a dash beside its symbol.
Search is 190px with its ⌘K hint from 1280 up, 164px from 1024 to 1279, and the
magnifier from 768 to 1023, sitting between the session and the account from 768
up; the phone keeps it beside the lockup. `topBarFits` in `check:ui` holds the
row at 768, 820, 1024, 1280, 1440, 1660 and 1920, signed out and in.

**The Liquid Glass navigation docks** use only two consistent capsule layouts
across the entire breakpoint ladder (`src/lib/shell/destinations.ts`): a
vertical left rail from 768 up (`NavRail.svelte`, #484, #515, #523) paired with
its horizontal floating twin at the foot of phone screens below 768
(`BottomTabs.svelte`, #521). From 768 up, a recessed `--canvas` gutter holds the
vertical smoked-glass capsule and a circular theme utility anchor at its foot so
the active destination never collides with the watchlist's selected row across
the seam. On phones, the matching centered horizontal pill capsule floats above
a `pointer-events: none` bottom fade skirt that dissolves scrolled rows smoothly
into `--panel` so card text never peeks beneath the rounded corners. Both docks
house the five circular icon targets over a single spring-sliding active glass
lens in body ink — never the accent (#446 A2) — hiding on non-destination pages
such as Plans or Account and snapping instantaneously under reduced motion, with
accent shoulder dots and ", Plus" accessible labels on locked Plus destinations.
Hover and keyboard focus on `NavRail` reveal floating pill tooltips unclipped
over the adjacent watchlist or drawer; where `backdrop-filter` is unavailable or
reduced transparency is active, capsules, active lenses, utility anchors, and
tooltips fall back to opaque raised surfaces.

The layout changes across four tiers, not just the spacing:

- **The quote header** (#202, #491, #524) — an anchor, then the compact
  single-row telemetry strip from 1024. The symbol in Newsreader with its
  exchange in the small label style, the name and the industry tag under it; the
  price at `--text-price` (46px) with its move as a pill, the percentage in
  `--up-pill` / `--down-pill` and the points after it; the extended print and the
  as-of line under the price; and stock-level `Notes` + `Share` actions
  permanently anchored in the header at every viewport size (right-aligned from
  768 up, and beside the ticker in a two-column header grid on phones). Below
  1024 the telemetry strip folds to a 4×2 grid; below 768 it is omitted because
  Overview owns those cells. No logo: it is Overview's profile block's alone
  (History, 2026-11-18).
- **≥1280 (Desktop)** — full four-column workstation: left `NavRail`, docked
  collapsible `WatchlistRail`, centre workspace, and docked collapsible
  `SignalInspector` (`320px`). From 1600 the type steps up a tenth (see Type)
  while rails keep their widths. `SignalInspector` is a pure, tabless Signal
  Read pane (top bar carrying only the `Signal Read` title and collapse toggle);
  the watchlist rail holds the list and the movers.
- **1024–1279 (Medium / Laptop)** — three-column workstation (#523, #524): left
  `NavRail`, centre workspace, and docked collapsible pure `SignalInspector` at
  a trimmer width (`296px`) so the centre chart keeps ample room, while the
  watchlist becomes a slide-over overlay drawer opened from the top bar
  (starting beside `NavRail` so navigation stays clickable while the drawer is
  open) holding strictly the list and movers.
- **768–1023 (Tablet / Narrow)** — left `NavRail`, no horizontal nav links in
  the top bar, slide-over watchlist overlay starting beside `NavRail` (holding
  strictly the list and movers), and stacked `TheRead` in the centre column
  (#523, #524). The ladder carries the phone's touch lift and 44px touch targets
  (see Type and Targets). The top bar keeps the full lockup, `IndexStrip`,
  search as its magnifier before the account, and the status cluster on one row.
  The quote header is two rows — identity beside price with `Notes` + `Share`
  right-aligned, then the 4×2 telemetry grid. The screener drops columns via
  container queries as width narrows, the option chain's expiries stay one row
  behind an "N later" menu, and the drawer's hint truncates when the tabs need
  the room.
- **<768 (Mobile)** — single column, bottom bar (`BottomTabs`), watchlist
  overlay drawer, stacked `TheRead`, 44px targets as from 1023 down (see Targets),
  and the type ladder lifted as it is up to 1023 (see Type), so nothing reads
  under 11px, with the drawer's panels 2px over that. Order: quote → read →
  range → chart → signals → news. Search becomes a full-screen sheet on
  `--desk` rather than a centred palette (#248): Clear and a Cancel button in
  the input row, 56px rows, no key hints, and the result count under the list.
  The top bar keeps the full lockup, because the site has to be named somewhere
  on a phone: the room for the wordmark's 95px at its 14px floor comes from the
  8px gap, and since November 2026 from the status chip and countdown being
  gone from the bar altogether. The quote header is the phone board's (#202):
  the symbol and its exchange, one line of name and industry ending in an
  ellipsis, the price and its pill, then the extended print and the freshness
  line under the price, each on a line of its own. The grid is not drawn; its
  cells are Overview's Session block, Key statistics and the Earnings tab. Its
  spacing is tighter than the board's so the drawer's tabs still start above
  y=645 with the extended print showing (634 against 627 before). The price stays
  at the touch size of `--text-price` (34px), where the board drew 46, for the
  same reason. 320 is not supported.

  **Signal Read is a compact card.** At 206px it was a quarter of an iPhone 14
  and left three rows of the drawer above the bottom bar; it was 109 with a
  two-line sentence and an 18px meter, and is 125 with the 40px meridian
  (#196). It keeps the eyebrow, the
  sentence — in Newsreader, because it is the product speaking, at 19px on a
  25px line since #209 (it was body size, 17px) — and the eleven bars. Their names go under them only where eleven
  fit at the 11px floor, which no phone is wide enough for, so on a phone the
  bars are unnamed; each bar
  keeps its full name as its title, and the button's label reads every count
  (see "The meter's labels" below). It drops the
  tally, whose job of keeping "no data" apart from neutral the bars already
  do — an absent check is an outline, a neutral one filled — and which the
  button's label still reads out, and the "on 9 of 11" basis with it, which the
  sentence states. (The meter's "Seven checks" eyebrow is gone at every width:
  the owner did not want the count said, and the bars are their own heading.
  From 768 up the basis ends the tally line instead.) The link stays as the
  sign that the block opens the Signal Board, moved onto the eyebrow's empty right-hand
  side rather than a line of its own. The sentence holds two lines' height (at every width, not
  only here) and its placeholder is two lines, so nothing below moves when the read lands; a
  longer sentence grows the card by one line. With eleven checks most do: of
  twenty names read on 22 October 2026, one sentence was two lines at 390 and
  nineteen were three (nine and eleven with seven checks), because a side
  names more and counts more, and "the 200-day trend" is a long name.

  **The meter's labels go where eleven do not fit.** Every slot is the same
  width, because every check counts the same, so the names fit only where a
  slot is wider than the widest of them — 4.3em of label type, the meter 47em
  and its gaps. That is decided by a container query on the meter, not by the
  device, and the row goes whole or not at all. The meter widens to give them
  room only where the band can also keep 38em of sentence beside it, the width
  at which the longest sentence the read can produce stays on two lines: in
  practice from about 1513 to 1599, and from about 2195 up. Everywhere else —
  1440, 1024, 820, 390 — the bars are unnamed. The link is "Signal Board →"
  at every width, because it names where it goes rather than what the reader
  will find there, and so it does not depend on whether the names are drawn.

  **The bottom bar is the app's top-level navigation and has to look like it.**
  It was five 12.5px labels on a transparent surface under a hairline — the same
  ink and the same size as the footnote every view ends with, one rule apart, so
  it read as a second footnote. It floats now (#209, superseding "58px on
  `--raised`"): 10px off the left, right and bottom edges (`--dock-inset`, plus
  the safe-area inset), 64px tall, radius 22 (`--r-dock`), on glass — the raised
  surface at 72% (`--dock-fill`) under `blur(22px) saturate(1.5)`
  (`--dock-blur`), with an inner hairline and a soft shadow (`--dock-shadow`).
  It is one of two places the app puts glass over content (the search panel
  at desk width is the other, #248), and nothing has to be read through it: what passes under is a view's rows on their way off the
  screen. Where `backdrop-filter` is not supported, or the reader asks for
  reduced transparency, it is the opaque raised surface. Each view's scroller
  ends `--dock-clear` lower, so its last row scrolls clear of the bar — the
  watchlist's overlay too — and the map's Replay strip sits above it. A Phosphor icon over an 11px label
  (`--text-dock`), and the active item is an `--accent-chip` fill behind its
  icon and label — the same fill the top bar gives its active nav item at desk
  width, rather than a second invention. The mark used to be `inset 0 2px 0`,
  an accent rule on the bar's top edge, which underlined the content above it
  instead of marking the tab below.

  **Every control on the phone's terminal is drawn at 44px** (#209), not only
  pressed there: the top bar's watchlist toggle and magnifier are 44px boxes,
  the lockup and the session word hold a 44px row, and "Sign in" is a 44px
  button; the range is seven buttons across the full width, each 44px tall;
  the drawer's tabs are 46px and scroll sideways, the side with more tabs
  past it fading out (History, 2026-11-20). Signal Read's sentence is
  19px on a 25px line (`--text-read-card`). That is 34px more above the drawer,
  and the chart gives 31 of it back (199 → 168), so the tabs start at y=640
  with the extended print showing — under the phone suite's 645, not the
  issue's 580, which would need the mean toggles' line and the readout's two
  lines to go. Overview opens, when a report is scheduled, with one line above
  the session stats: "Reports earnings · Nov 17 after the close · est. 2.49"
  (`domain/nextReport.ts`); none is scheduled, no line.

  **The watchlist is not one of the bar's tabs.** It is the toggle before the
  logo, as it is from 1024 up, because it is on the left at every other width.
  It was briefly the bar's first tab, but a tab replaces the view and the list
  opens over it, so the tabs are the five views alone.

  **The top bar draws the same icons** beside its labels from 1024 up, at 1.2em
  so they move with the type, including its step up at 1600. Both bars read one
  list, `src/lib/shell/destinations.ts`, so a view's name, icon and active rule
  cannot differ between them; the watchlist's toggle draws `ListBullets`, where
  it used to draw a hamburger.

  **The market map scrolls.** A treemap wants to be one glance at the whole
  tape, and a phone cannot have that and a readable tail at the same time: five
  hundred tiles in a phone's width is nine pixels a side, and even the largest
  120 in a 578px box leaves the bottom of the register unlabelled. So the narrow
  layout draws the same 120 names onto a canvas taller than the viewport
  (`PHONE_MAP_H`, 980px) and lets the view scroll — roughly double the area
  under every tile. The glance is what that gives up, and the sentence above the
  map is why it is payable: it states the breadth in words before a tile is
  drawn. The caption rides inside the scroller, after the map, because there it
  is a note about something you have finished reading rather than a label pinned
  over it.

  The option chain was drawn here as a full-screen sheet and is not one: it is a
  drawer tab like the other six, with its expiries on a scrolling track and its
  grid scrolling sideways inside its own pane where it is wider than the drawer. The sheet is still the better answer — a
  chain wants the whole screen — and it is unbuilt, not rejected.

**The terminal is one scroller, and the header condenses.** The drawer's tabs
hold most of what a reader came for, and from 768 up they used to get whatever
the quote, the read, the chips and the 220px chart left over: 291px of panel at
1440×780, about 37% of the screen, with every tab scrolling inside it. On a
phone held sideways it was one pixel. So the terminal's column scrolls at every
width, as the phone's always has, and the drawer takes the height its content
needs at every width too, its tabs giving up their own vertical scrolling to the
column (option D on the design canvas, issue #96).

Scroll down and, once the drawer's tab bar is `--condensed-h` (44px) from the
top of the column, the quote, Signal Read and the chart fold into one 44px bar
and the tab bar sticks under it with a shadow (`terminal/CondensedBar.svelte`,
`.sticky` in `Drawer.svelte`). The bar carries the symbol, the price and move,
the chart's own line at that size (`trendLine`: the same window, positions,
baseline and colour rule), the eleven-cell meter, the stance with its tally,
and "Back to chart", which returns the column to the top. Everything on it is
the page's `QuoteView`, `Read` and bars, handed down, so it cannot disagree
with the header it stands in for. At 1440×780 the panel has 659px; at 390×844,
650.

Four details carry it:

- **The drawer's floor is the column less the bar.** Without it a short tab
  (Overview, or any tab still loading) ends the column before the tab bar gets
  to the top, and the header behaves differently per tab. At
  `100% − --condensed-h` the column's furthest scroll is exactly the condensed
  position whatever the tab is. This replaces the 200px floor from 768 up and
  the whole-column floor below 500px of height: one rule now covers a desk
  window, a short window and a phone held sideways.
- **The bar is drawn over the chart, not in the flow.** It hangs off the top
  edge of the sticky block, over the chart's last 44px, so showing it moves
  nothing on the page. A bar that grew in the flow would push the panel 44px
  down at the moment it appeared.
- **Two thresholds.** It shows at 44px and goes only once the tab bar is 40px
  further down, so a scroll that settles on the boundary cannot flip it.
- **A tab chosen while condensed opens at its own top**, under the tab bar,
  rather than returning the reader to the chart or landing them partway down
  the new tab at the old one's offset.

While collapsed the bar is `aria-hidden`, hidden and its button disabled, so
tabbing never lands on a control nobody can see. It is a convenience: every
figure on it is on the page above, and its button does what scrolling up does.

It slides: 220ms of height and opacity on `--ease` / `--dur-view`, the one
exception to rule 1 besides the route change (see Motion), and it snaps under
reduced motion.

The chart keeps its 220px. Shrinking it would cost the price line its four axis
labels, and the drawer gets the screen by scrolling past it, not by squeezing
it.

Mobile is real, not an afterthought — new views need that layout drawn, not
inferred from the desktop one.

**On a phone the header is content, not chrome.** Below 768 a view's header
and its filters scroll away with what they describe: the view is one scroller
(`ViewScroll`), and anything pinned inside it is one slim strip that earns it
— a table's column heads — never the sentence or the filter block. The top bar
and the bottom tabs are the only chrome that stays (History, 2026-11-06).

### What a dense row does when it runs out of width

Three answers, and the choice between them is about what the panel is *for*, not
about which is easiest:

1. **Drop the columns that are not the question.** The screener keeps four of
   twelve; the release calendar drops Previous, because the row asks what
   printed against what was expected and last month's figure is not what is
   being compared. Whatever is dropped is dropped from the header in the same
   breath — a column of figures under no label is worse than no column.
2. **Give the row a second line.** Both ownership registers do: who and how much
   on the first line, the qualifying detail on the second. This is the answer
   when every column is load-bearing and the row is a record rather than a
   ranking.
3. **Scroll sideways, deliberately and locally.** Only where the table genuinely
   cannot shrink — the option grid — or where the control is a pick-one list
   that already reads as a row, like the chain's expiries, the drawer's tabs and
   the screener's preset row on a phone. Each one is marked `data-sideways` in
   the markup.

That marker is what makes the rule checkable. `npm run check:ui` fails on any
element that scrolls sideways without it, at 390px and at every panel of the
drawer — because the app's views scroll inside themselves, so a too-wide table
never moves `document.scrollWidth` and the old assertion could not see it.
Macro and the Ownership tab both shipped desk-only underneath a green check.

---

## Designing something new

### Constraints worth knowing before you draw

- **The chart draws the evidence, and nothing a library would.** Meridian
  draws closing prices in plain SVG, in the same tokens and construction as the
  yield curve, with a crosshair and a tooltip — and, on the daily ranges, what
  three checks read (#205, owner, 14 November 2026): the 20-day and 200-day
  means as dashed ink lines (never the accent, never green or red), each
  toggled in the toolbar by a chip that shows the board row's figure; each
  reported print in the window as a dashed rule and an "E" badge whose tip is
  the Earnings check's own finding; and the last price as a tag on the axis in
  the line's colour, the tick labels it would touch left out. Every figure is
  the checks' own code over the checks' own bars (`domain/chartOverlays.ts`),
  so a chart that showed a different mean from the board would be a bug, not a
  style. `1D` and `5D` draw none of it. Still no candles, no volume, no zoom,
  no drawing tools: each was available from a charting library and each came
  with a licence or a credit on the page, and a design that wants one back is
  asking for that trade again. An overlay that is not a check's evidence is a
  new argument, not a variation on these. The TradingView iframe is still
  available behind a flag, and in that mode nothing on the chart is ours to
  restyle at all — the mean toggles are not offered there.
- **Per-symbol data costs requests.** The screener hydrates only the rows on
  screen because each one costs several upstream reads. A design showing a rich
  per-symbol figure across hundreds of rows at once isn't ambitious, it's a rate
  limit.
- **There is no order path.** Anything ending in placing a trade is a new product
  surface, not a new panel.
- **One watchlist** is currently a hard assumption throughout.

### Open candidates

Gaps that already exist — starting points, not a roadmap:

- **The option-chain ticket** — fully designed, deliberately unbuilt. The most
  finished idea available. See `option-chain-ticket.md`.
- **Alerts** — designed and declined by the owner (31 October 2026), because
  the cost of scaling it grows with users: email, a licensed feed past ~2k
  accounts, and the Google Cloud architecture. See `alerts.md`, which records
  the reasoning and what would reopen it. The `Alert` button was removed from
  the quote header with it.
- **The bell** — top-bar chrome with no notification surface behind it. It was
  Alerts' inbox in `alerts.md`; declined with them, and removed from the top
  bar.
- **Watchlists, plural.**

### Handing a new round back

The mechanics are in [Catching a design session up](#catching-a-design-session-up)
at the top of this file. The one thing worth repeating here, because it is what
comes back wrong most often: **specify all three states from §1 for every new
figure.** A design that names only the happy path will come back as a question
before it can be built.

---

## History

Design rounds that produced the product, newest first. Kept because *when* a
decision was made is not recoverable from the code.

- **2026-12-29 — Extended-hours (`pre`, `post`, `night`) 4-second SSE streaming on the header's second line**
  (`priceStream.ts`, `meridian.ts`, `company.svelte.ts`, `live.svelte.ts`,
  `terminal/[[symbol]]/+page.svelte`). The SSE stream (`GET /api/stream`) now
  delivers batched `event: extended` (`ApiExtended[]`) frames alongside
  regular-session `event: tick` frames so the open terminal symbol updates
  every 4 seconds across pre-market, after-hours, and overnight sessions while
  the headline price and day move remain strictly locked to the official
  regular close. `CompanyState.applyExtended` merges incoming prints
  monotonically through `mergeExtendedPrint` so slower 60-second REST
  `/api/extended` answers never regress a fresher 4-second streamed print,
  drives the second line's `.tick-flash` via `extendedTick`, feeds the `1D`
  chart's grey extended line automatically via `withExtendedPrint`, and
  suppresses redundant 20-second `/api/extended` polling while SSE ticks stay
  fresh (resuming 20-second fallback automatically if SSE goes quiet or
  disconnects). `QuoteHeader` discloses `"refreshes every 4s"` on the
  second-line stamp while streaming and falls back to the REST/poll cadence
  when polling.
- **2026-12-29 — Real-time SSE price stream with bounded 4-second hot lane and hidden-tab disconnect**
  (#549, #550; `design/realtime-prices.md`, `meridian.ts`, `live.svelte.ts`,
  `indexFunds.svelte.ts`, `IndexStrip.svelte`, `terminal/[[symbol]]/+page.svelte`).
  Browsers now subscribe to `GET /api/stream` via `EventSource` and receive
  authoritative `ApiPriceTick` batches pushed the instant server sweeps update a
  price, falling back to 20-second `/api/snapshots` polling whenever the stream
  is unavailable or errors. Only the active open terminal symbol and the TopBar
  market tape's four index funds (`SPY`, `QQQ`, `DIA`, `IWM`) are marked `hot`
  for the server's 4-second regular-session lane; watchlist rows stay subscribed
  for push on their 25-second fast and 5-minute slow tiers without inflating
  upstream request budgets. Stream reopens coalesce across a 50 ms debounce
  during route transitions, and tabs hidden for 60 seconds disconnect their SSE
  stream until visible again so abandoned windows stop driving hot polls.
  `QuoteHeader` discloses the live cadence verbatim (`"refreshes every 4s"`
  while hot, `"refreshes every 25s"` / `"every 5 min"` by tier, or `"Close · …"`
  outside the session).
- **2026-12-29 — Directional tick flash restored on live terminal headline price**
  (`QuoteHeader.svelte`, `NumberFlow.svelte`, `terminal/[[symbol]]/+page.svelte`).
  Restored the directional tick-flash wash (`headline-tick-a`/`headline-tick-b`
  alternating on `data-tick-phase`) on `QuoteHeader`'s headline spot price so
  live ticks pair colour feedback with `NumberFlow`'s rolling digit reels
  without remounting. Kept the PR #543 chart-hover fix intact: the headline
  price stays strictly pinned to current spot (`q.last`) while hovering
  `PriceChart`, leaving hovered OHLC inspection to `Toolbar`.
- **2026-12-29 — Terminal headline price pinned to spot with rolling-only live updates**
  (`QuoteHeader.svelte`, `NumberFlow.svelte`, `terminal/[[symbol]]/+page.svelte`).
  The terminal's big headline price in `QuoteHeader` now reflects only the
  current spot price (`q.last`) and no longer switches to the hovered bar's
  close when scrubbing `PriceChart` — the chart's own `Toolbar` readout carries
  the hovered OHLC values so spot price and historical inspection cannot be
  confused. Live spot updates on the headline price animate exclusively via
  `NumberFlow`'s rolling odometer digit reels, dropping the competing red/green
  directional background-blink keyframes (`headline-tick-a`/`headline-tick-b`)
  that overlapped the roll; static non-rolling prices (`after-last`,
  `WatchlistRow`, `ViewingRow`, `ScreenerRow`) retain `.tick-flash`.
- **2026-12-28 — Pure tabless Signal Inspector and permanent QuoteHeader actions**
  (#524; `SignalInspector.svelte`, `QuoteHeader.svelte`, `TheRead.svelte`,
  `WatchlistRail.svelte`, `terminal/[[symbol]]/+page.svelte`). The right-hand
  Signal Inspector drops its `Signal Read | Market` tab bar and the redundant
  `Market` panel (`IndexFundsBlock`, `AgainstMarketBlock`, `RatesBlock`) to
  become a pure, tabless Signal Read column whose top bar carries only the
  `Signal Read` title and collapse toggle. Removing those blocks from both
  `SignalInspector` and `WatchlistRail` keeps the left rail focused strictly on
  the Watchlist and `MarketMovers` across every breakpoint, deletes the dead
  rail components, and stops unused background `1D` sparkline polling for index
  funds while preserving the live quote poll used by the top bar's index strip.
  Stock-level `Notes` and `Share` actions now live permanently in `QuoteHeader`
  at every viewport size (anchored beside the ticker on phones in a two-column
  header grid so they never collide with price or session lines, and right-aligned
  on tablet and desktop) rather than jumping between `TheRead`, `SignalInspector`,
  and `QuoteHeader` on resize or inspector collapse.
- **2026-12-28 — TopBar Market Tape carries Treasury yields & FOMC with a Nasdaq-style scrolling ticker**
  (#525; `IndexStrip.svelte`, `domain/marketTape.ts`, `(app)/+layout.svelte`).
  The top bar's market strip expands from the four index funds alone to a
  unified trading-floor read — `SPY`, `QQQ`, `DIA`, `IWM` separated by a subtle
  hairline divider from `10Y` and `2Y` Treasury par yields and the next FOMC
  decision date (from `/api/macro`, which carries these figures for both free
  and Plus readers). Each upstream settles and degrades independently: pending
  reads render skeletons, missing figures draw an em dash, and a failed feed
  dims only its own items. Rather than silently dropping overflowing symbols on
  narrower widths, the strip measures its single primary track against the
  container: on wide desktop viewports where every read fits, it remains calmly
  stationary with no duplicate DOM; once narrower than the track, it activates
  a continuous horizontal marquee (`translate3d(0) → translate3d(-50%)`) framed
  by soft alpha edge masks, pausing cleanly on hover and focus while keeping
  the duplicated cycle `aria-hidden="true"` with `tabindex="-1"` links so
  assistive tech and keyboard navigation read every item once. Below `768px`,
  a slim running ticker ribbon sits directly beneath the mobile top bar on
  `--canvas` with a `--seam` hairline floor, keeping the phone top bar clear.
  Under `prefers-reduced-motion`, the marquee stops, the duplicate cycle hides,
  and the single track scrolls smoothly sideways without a visible scrollbar.
- **2026-12-28 — Simplified 4-tier responsive shell: left NavRail from 768px and docked SignalInspector from 1024px**
  (#523; `viewport.svelte.ts`, `TopBar.svelte`, `SignalInspector.svelte`,
  `(app)/+layout.svelte`). Drops the awkward third `768–1023px` horizontal nav
  row from `TopBar` by lowering `NavRail` to `768px` (offsetting the slide-over
  watchlist overlay and scrim beside it from `768px` up), so primary navigation
  uses only two consistent Liquid Glass capsule layouts (`BottomTabs` below
  `768px`, left `NavRail` from `768px` up) and `TopBar` stays dedicated to
  branding, the live index strip, search, and account controls. Lowers the
  docked right `SignalInspector` (and matching `railCollapsed` threshold) from
  `1280px` to `1024px` at a trimmer medium width before expanding at `1280px`,
  keeping Signal Read beside the chart on medium laptop screens where the
  watchlist is already an overlay drawer while preserving collapse/restore via
  the top bar and inspector header.
- **2026-12-28 — Terminal layout and data-density polish** (#518;
  `CondensedBar.svelte`, `Drawer.svelte`, `ChainGrid.svelte`, `PriceChart.svelte`,
  `domain/chart.ts`, `MarketMovers.svelte`, `StatGrid.svelte`, `Crowd.svelte`,
  `Coverage.svelte`, `domain/checks.ts`, `domain/sentiment.ts`). Six regressions
  observed across the terminal pane and watchlist rail are resolved: the sticky
  condensed bar now sits flush on opaque `--panel-chrome` with a 1px `--seam`
  bottom divider and elevated stacking above scrolled chart and panel chrome so
  nothing bleeds through; from 1024px up, drawer tab subtitles and desktop Share
  actions move into a dedicated secondary strip beneath the tab row so neither
  tabs nor subtitles clip when both sidebars are open; the Option Chain spot
  divider spans the full `Calls + Strike + Puts` grid symmetrically with a
  centred spot readout at every breakpoint; `PriceChart` calibrates Y-axis steps
  against both measured plot height and the current price tag's clearance
  (`calibratedPriceTicks`) so desktop and mobile charts consistently hold 3–4
  readable price labels instead of collapsing to one; `MarketMovers` switches to
  a segmented `Gainers | Losers` toggle inside the narrow watchlist rail so
  symbols and percentages never collide; and `Overview` / `Signals` rebalance
  `Key statistics` to 5×2 / 2×5 (no orphaned bottom card), refine Stocktwits'
  split readout and hourly histogram floor so short samples never stretch into
  grey skeleton-like slabs, align the 12-month target `avg` label accurately
  beneath its tick mark with edge clamping, and capitalise Finviz in user-facing
  provenance copy.
- **2026-12-28 — Sign-in and sign-up auth craft refined for Obsidian Seam**
  (#520; `BrandPanel.svelte`, `AuthForm.svelte`, `Field.svelte`). The editorial
  brand panel drops the clipped background orbit watermark and corner
  registration ticks so the left pane rests cleanly on the Obsidian surface,
  typography, and ambient `SignalAura` field, and sets its display-scale proof
  counts in lining tabular `Newsreader` figures so thousands separators stay
  proportional instead of opening a monospace comma gap. On the form side, the
  password `Show`/`Hide` toggle moves off the label row into a trailing inline
  control inside the input with reserved right inset so typed passwords never
  collide with it; `Keep me signed in` swaps its bright-white checked fill for
  a restrained Obsidian checkbox with an accent border and tint across both
  themes; and the primary action button replaces its flat bright cyan fill with
  a calibrated `--raised` surface, top specular rim, and accent hairline border
  holding WCAG AA contrast in both Obsidian Night and Daylight Broadsheet.
- **2026-12-28 — Custom hairline scrollbars bypass Windows thin fallback**
  (#522; `global.css`, `tokens.css`, `AccountNav.svelte`). The previous global
  rule set `scrollbar-width: thin` and `scrollbar-color` inside
  `@supports (scrollbar-color: auto)`, which caused Chrome 121+ and Edge on
  Windows to disable `::-webkit-scrollbar` pseudo-elements completely and draw
  Windows' native thin scrollbar chrome down every independent workspace pane.
  Standard `scrollbar-width` and `scrollbar-color` are now scoped strictly to
  Firefox (`@supports (-moz-appearance: none)`), allowing Chromium, Edge, and
  Safari to render custom rounded hairline thumbs with transparent tracks and
  zero arrow buttons. Thumbs stay invisible at rest, reveal in a calibrated
  slate derived from `--seam` and `--ink` when hovering a scrollable pane, and
  brighten with a subtle `--accent` tint on thumb hover or drag across both
  Obsidian Night and Daylight Broadsheet. Chrome-only horizontal strips stay
  scrollbar-free across both engines.
- **2026-12-28 — Cross-view polish across Map, Screener, Macro, and Congress**
  (#519; `MarketMap.svelte`, `HeatTile.svelte`, `domain/format.ts`,
  `domain/heat.ts`, `PreviewDrawer.svelte`, `screener/+page.svelte`,
  `PolicyPanel.svelte`, `MedianPath.svelte`, `MeetingList.svelte`,
  `ReleaseList.svelte`, `politicians/+page.svelte`, `SidePanel.svelte`).
  Retires the oversized floating `HeatCard` popover on `/map` now that the
  docked `TileReadoutBar` pins the active tile's full identity and metrics
  without occluding neighbouring sectors; normalizes negative zero (`-0` and
  sub-rounding negatives) in `domain/format.ts` so `−0.00%` never renders,
  gives round wide capitals (`G`, `O`, `Q`) honest advance in `tileLabel` so
  narrow tiles never clip tickers at their right border, and standardizes US
  spelling (`color`) in map copy. Tightens vertical spacing above `Key metrics`
  in `/screener`'s quick-preview drawer with an odd-tile span safeguard,
  normalizes exchange badges through `exchangeLabel` (`NASDAQ-GS` → `NASDAQ`),
  replaces the solid cyan `Open in Terminal` fill with a restrained Obsidian
  Seam button (`--raised` surface, `--accent` hairline, `--accent-text` ink),
  and removes stray period punctuation before lowercase baseline header notes.
  Compacts `/macro`'s top policy cards and `MedianPath` height to eliminate
  dead vertical void inside `Target range` and `Next decision`, keeps
  consistent month labels with a single `Rate decision` phrase on the next FOMC
  row, and adds clean scroll-end breathing room in `ReleaseList`. Replaces
  internal in-memory wording on `/politicians` and member pages with clear
  user-facing sync copy, moves the `Member` search field inline into the filter
  bar across desktop and 390px mobile, and aligns the feed/aside hairline seams.
- **2026-12-28 — Mobile bottom dock becomes the horizontal Liquid Glass twin of NavRail with bottom fade skirt and edge-masked drawer tabs**
  (#521; `BottomTabs.svelte`, `domain/navRail.ts`, `Drawer.svelte`,
  `tokens.css`). Below 768, the full-width labeled bottom bar becomes a centered
  floating horizontal smoked-glass pill capsule sharing the desktop rail's
  Liquid Glass surface, specular hairline shadow, five circular icon targets
  (44×44 touch floor with `aria-label` and Plus shoulder dots), and
  spring-sliding active glass lens (translating horizontally, hiding on
  non-destination pages, and snapping under `prefers-reduced-motion`). A
  `pointer-events: none` bottom fade skirt behind the capsule dissolves scrolled
  rows smoothly into `--panel` across both Obsidian Night and Daylight
  Broadsheet so card content never peeks harshly beneath the pill corners, while
  `prefers-reduced-transparency` falls back to opaque `--raised` and
  `--surface-active`. In the terminal drawer below 1024, tab-strip overflow now
  measures synchronously on mount, animation frame, font load, tab change, and
  resize, pairing `-webkit-mask-image` and `mask-image` eased alpha stops so
  partially off-screen tabs cue horizontal scroll instead of cutting mid-word.
- **2026-12-28 — Daylight Broadsheet recalibrated to crisp editorial newsprint**
  (#517; `tokens.css`, `SignalAura.svelte`, `domain/signalAura.ts`,
  `domain/theme.ts`, `app.html`). The light theme moves off its dim warm-beige
  parchment ladder onto a crisp neutral-cool editorial paper hierarchy: pure
  white primary content panels, cool alabaster chrome shared cleanly across the
  top bar, watchlist rail, and signal inspector, a recessed cool slate gutter
  for the floating navigation dock, crisp slate hairlines, and cool slate
  shadows in place of warm-brown ink tints. Deepened slate metadata inks keep
  every muted label, axis tick, and figure well above WCAG AA across all
  surfaces and selection washes; price moves sharpen to crisp emerald and
  crimson; `StaleBanner`'s notice wash becomes opaque over panel paper so the
  frame seam never bleeds through; and a light-theme stale opacity preserves
  workspace legibility instead of collapsing the panes below the top bar when a
  feed stalls. `SignalAura` shifts to luminous mid-tone editorial hues with a
  higher peak alpha and fuller light-mode radial mid-stop so the conviction glow
  reads clearly on white paper without reducing Newsreader verdict contrast.
- **2026-12-28 — Desktop navigation rail becomes a Liquid Glass floating capsule dock**
  (#515; `NavRail.svelte`, `domain/navRail.ts`, `tokens.css`). The desktop left
  navigation rail moves from a flush chrome strip with inline micro labels to a
  floating smoked-glass vertical capsule and bottom theme utility anchor
  suspended inside a recessed `--canvas` gutter. Setting the capsule back from
  the vertical seam eliminates the edge-to-edge collision where an active
  navigation item met the watchlist's selected row, while replacing cramped
  micro labels with circular icon targets keeps the gutter calm and balanced.
  Route changes glide a single active glass lens between destinations on a
  restrained spring curve (hiding cleanly on non-destination pages such as Plans
  or Account and snapping instantaneously under `prefers-reduced-motion`), while
  pointer hover and keyboard focus reveal floating pill tooltips unclipped over
  the adjacent watchlist or slide-over drawer, appending the Plus suffix
  alongside the shoulder dot when a view is locked. Calibrated across both
  Obsidian Night and Daylight Broadsheet with opaque `--raised` and
  `--surface-active` fallbacks under `prefers-reduced-transparency`.
- **2026-12-28 — Terminal headline price adopts odometer digit reels** (#500;
  `NumberFlow.svelte`, `numberFlow.ts`, `QuoteHeader.svelte`,
  `terminal/[[symbol]]/+page.svelte`). The terminal's headline price moves from
  abrupt static digit swaps to eased vertical odometer reels so live quote
  ticks, symbol switches, and chart crosshair scrub readouts transition smoothly
  in place without horizontal layout jitter. Place values stay independently
  keyed from the decimal point outward so magnitude crossings never shift
  neighbouring columns, punctuation stays anchored, and alpha edge masking
  blends cleanly across both Obsidian Night and Daylight Broadsheet surfaces.
  Live ticks pair the roll with a restrained directional wash and ink tint using
  semantic price tokens that settles back to body ink without remounting the
  reels; scrubbing the price chart rolls the headline to the hovered bar's close
  without faking a live tick flash and returns smoothly to spot on pointer
  leave. Absent prices stay an em dash and pending loads keep their skeleton —
  digits never roll up from zero. Under `prefers-reduced-motion`, reel
  transitions disable completely for instant swaps while keeping the directional
  tick flash, and screen readers receive one coherent price string rather than
  individual columns. Tabular row prices elsewhere in the app stay static.
- **2026-12-28 — Price chart curve morphing and honest live-session comet endpoint**
  (#501; `domain/chartMorph.ts`, `terminal/chart/PriceChart.svelte`). Switching
  timeframes or symbols now resamples outgoing and incoming regular-session
  series onto a shared uniform vertex count and morphs both the price line and
  its area wash over a cancellable cubic ease-out gesture while crossfading
  stroke and wash tokens between `--up` and `--down`. Any rapid switch cancels
  the active frame immediately and continues smoothly from the in-flight curve
  so stale frames never overwrite the current view, while overlay toggles,
  resizes, and steady-state ticks stay snapped in place so moving averages,
  baselines, earnings marks, and note pins remain exact. When the authoritative
  New York regular session is genuinely open (`isRegularSession`) and the chart
  ends on a live regular-session point, the tip displays a subtle directional
  halo and radar-pulse ring calibrated for both Obsidian Night and Daylight
  Broadsheet; pre-market, after-hours, overnight, closed sessions, and
  historical scrubbing keep a static dot, and `prefers-reduced-motion` disables
  both the morph loop and the radar pulse.
- **2026-12-28 — Watchlist rows drop mini signal meters and background polling**
  (#490; `WatchlistRow.svelte`, `ViewingRow.svelte`, `WatchlistRail.svelte`,
  `signalReads.svelte.ts`). With the persistent right-hand Signal Inspector now
  keeping the full eleven-bar meter and grouped check breakdown visible beside
  the chart, repeating miniature meters down every watchlist row added visual
  noise without carrying new decision weight and fired serial background signal
  reads for unselected names in the sidebar. Watchlist rows now show only the
  ticker, optional notes mark, slow-tier timestamp when relevant, last price
  with tick flash, day move, and hover or touch remove control in a tighter
  high-density rhythm on desktop while preserving full touch targets below
  desktop. The rail stops polling `/api/read` altogether, keeping Signal Read
  reads strictly on the open name in the terminal.
- **2026-12-28 — Obsidian Seam Workstation and right-hand Signal Inspector**
  (`tokens.css`, `ViewScroll.svelte`, `NavRail.svelte`, `TopBar.svelte`,
  `SignalInspector.svelte`). The desktop shell replaces floating rounded
  islands over a warm charcoal desk with a flush hairline-seam workstation
  grid on a calibrated dark-slate surface hierarchy. Adjacent panes and
  chrome sit edge to edge across a single `--seam` divider rather than
  rounding off with inner rings, using three deliberate surface steps:
  recessed chrome (`--panel-chrome`) for the top strip, left navigation rail,
  watchlist rail, and right inspector; the primary panel (`--panel`) for the
  active workspace across Terminal, Map, Screener, Macro, Congress, and
  Account; and a raised surface (`--raised`) for inner cards, stat tiles,
  inputs, and segmented controls. Below desktop, views revert to edge-to-edge
  `--panel` stacks with no seam gap. Primary view navigation moves off the top
  strip into a dedicated slim vertical rail on the left on desktop, freeing
  the top strip to hold live index telemetry, session state, search, and the
  account control on one uncluttered row. On wide desktop screens, Signal Read
  lifts out of the scrolling terminal column into a persistent right-hand
  inspector pane alongside the quote, chart, and drawer — carrying the live
  verdict sentence, eleven-check breakdown, and Market context tab so the
  thesis stays visible while reading price action and filings, while narrower
  viewports keep the single-column reading flow.
- **2026-12-23 — Labels in sentence case, spacing on a 4px scale** (#446 A4,
  A5). The 11px labels — `.section-label` in `global.css` and the eyebrows,
  column heads, tile and group labels of about forty components (the quote
  header, Signal Read, the meter's group words, Macro's EFFR and SOFR, the
  rail, the drawer's tabs, the Plus showcases, sheet and plan pages) — drop
  `text-transform: uppercase` and their 0.06–0.1em tracking, and read as
  written: "Watchlist · 8", "Prev close", "Signal Read", "Try", "Gainers".
  The measure's face stays (#198) and so do the sizes; acronyms and tickers
  (EFFR, SOFR, EPS, OI, 13F, NVDA, 14D) stay upper case because they are
  written so. The wordmark keeps its caps and tracking; it is the brand, not
  a label. Spacing written as 5, 7, 9, 11 or 13px is rounded to the
  neighbouring step of 4 (5→4, 7→8, 9→8, 11→12, 13→12) wherever it is a
  padding, margin or gap; offsets, sizes, radii and chart geometry are
  untouched. Earlier entries below that describe labels as caps or tracked
  0.08em record how they were.
- **2026-12-23 — A failure is never red, and the stale banner speaks once**
  (#446 A1; `ui/ErrorPanel.svelte`, `domain/errorState.ts`). Every failed
  panel drew a box with a red border from a colour literal, so a failure read
  as a loss — red means a price went down — and one outage put six boxes on
  the terminal, all louder than the banner that explained them. The rule now:
  while the stale banner is up, the banner is the one message and each panel
  is one muted line (its title, the upstream's words on hover) with a plain
  "Try again" link; a panel that fails while the banner is down — its own
  upstream, nothing else on screen to explain it — draws a box in the neutral
  `--ink-line`, with the upstream's words under the title. No error state is
  red, uses `--up`/`--down`, or uses the accent. The banner grows to a second
  line at 390px rather than clipping it.
- **2026-12-23 — The accent on the selection and the primary action only**
  (#446 A2; `tokens.css`, `TopBar.svelte`, `BottomTabs.svelte`,
  `Toolbar.svelte`, `WatchlistRow.svelte`, `ListHeader.svelte`,
  `MarketMovers.svelte`, `RatesBlock.svelte`, `IndexFundsBlock.svelte`,
  `ConvictionMeter.svelte`, `AccountMenu.svelte`, `Drawer.svelte`,
  `AuthForm.svelte`). A review counted eight
  things in cyan on the terminal — the active nav item, the open watchlist
  row's bar and tint, the 3M chip, every "Try again", the rail's `+`, "Signal
  Board →" and the outlined "Sign in" — and with eight, nothing stood out. The
  accent now stays at rest on two: the open watchlist row, by its
  `--accent-selected` tint (the 2px bar is gone: a tint across the rounded pill
  reads at a glance where a bar bent round its corner is a sliver), and the
  primary action (the rail's empty-state "Add the top eight", a lock's
  upgrade button). The active nav item, top bar and bottom tabs alike, and the
  active range chip are a new surface step, `--surface-active`, a step above
  `--surface-hover`, in body ink; the drawer's active tab keeps its underline,
  in body ink. The rail's `+`, "Signal Board →", the rail's
  "Movers →" and "Macro ↗" and "Sign in" are ink, brightening on hover; the
  rail's row hovers are `--surface-hover` rather than an accent wash, so cyan
  in the rail means "open". The open rail's toggle is body ink. On the sign-in
  and sign-up form the filled button is the accent and nothing else is: "Back
  to terminal", "Show", "Forgot password?" and "Create an account" are ink,
  and the checked box is body ink. Focus rings
  keep the accent; "Try again" is A1's (`ErrorPanel`, `StaleBanner`).

- **2026-12-21 — Buy and sell indicators move to the verdict pair**
  (`OwnershipTab.svelte`, `TransactionMark.svelte`, `TradeTable.svelte`,
  `TradeTimeline.svelte`, `AmountBar.svelte`). The owner confirmed that buys and
  sells are sentiment-related positioning rather than price moves, so they take
  the strong verdict pair instead of `--up`/`--down`. On Ownership, buy and
  addition marks and change bars take `--verdict-bull-strong`, sell and trim
  marks and change bars take `--verdict-bear-strong`, and share-change figures
  take `--verdict-bull-text` / `--verdict-bear-text`; grants and transfers stay
  `--verdict-neutral` / untoned. On Politicians, purchase marks, amount bars and
  timeline bars take `--verdict-bull-strong`, sales take
  `--verdict-bear-strong`, and exchanges or unread types stay in ink. Actual
  price moves, returns, earnings beats/misses and income-flow profit/loss keep
  `--up`/`--down`.
- **2026-12-21 — Verdicts move from violet & amber to cobalt & terracotta**
  (`tokens.css`, `design/README.md`). The owner approved Option A from the
  Impeccable colour study: bullish is now cobalt and bearish terracotta across
  every verdict surface (Signal Read, the rail's mini-meters, Fear & greed,
  retail sentiment, analysts, note tags, the sign-in meter and share cards).
  Strong `--verdict-bull-strong` `oklch(0.72 0.13 262)` (`#77a4f6`) /
  `--verdict-bear-strong` `oklch(0.72 0.135 48)` (`#e88855`), text
  `--verdict-bull-text` `oklch(0.8 0.095 262)` (`#9cbefc`) /
  `--verdict-bear-text` `oklch(0.8 0.115 48)` (`#faa77b`), and soft
  `--verdict-bull` `oklch(0.71 0.065 262)` (`#8ba2cb`) / `--verdict-bear`
  `oklch(0.71 0.07 48)` (`#c6957c`) — measuring 7.30, 7.04, 9.74, 9.45, 7.08
  and 6.94:1 on `--panel` `#151513`. Both strong hues sit at equal perceptual
  lightness (`L=0.72`), stay `54°` clear of cyan chrome, remain CVD-safe, and
  stop reading as SaaS purple plus warning amber. Pill fills, neutral, absent
  and `--meter-line` are unchanged.
- **2026-12-19 — Fear & greed moves to the verdict pair** (`FearGreedDial.svelte`,
  `domain/sentiment.ts`, `tokens.css`). The owner agreed that the dial speaks
  the Signal Read's colour language: greed reads like bullish, fear like
  bearish. 70 and up is violet, `--verdict-bull-strong` on the arc and
  `--verdict-bull-text` on the score; 55–69 is the soft `--verdict-bull` on
  both; 40–54 is unchanged, `--ink-body`; below 40 is amber,
  `--verdict-bear-strong` and `--verdict-bear-text`. The thresholds are
  unchanged and there is no soft-fear band. `fgTone` is now
  `'bull' | 'bullSoft' | 'neutral' | 'bear'`, so the names say the stance, not
  price, and `--fg-greed-soft` is deleted. This reverses the owner's earlier
  call, stated under Rule 5's verdict paragraph, that fear & greed "is a mood
  in the market, not a verdict" and keeps `--up`/`--down`; the 2026-12-19
  verdict entry below left the dial there as "the owner's open question", and
  #427 (2026-12-16) had given its 55–69 band the `bullSoft` tone this renames.
  Prices, moves, the chart, the map and
  earnings keep green and red. Drawn at 1440 and 390 in all four tones.
- **2026-12-19 — Verdicts take violet and amber; notices move to yellow**
  (`tokens.css`). The owner asked for bullish and bearish, and the sentiment
  and signals like them, to stop sharing price green and red. A canvas compared
  four pairs — green/red, violet/amber, iris/amber and orchid/gold — against the
  whole palette: a blue collided with the cyan accent, and amber with
  `--notice`. Bullish is now violet and bearish amber, in both volumes: strong
  `--verdict-bull-strong` oklch(0.72 0.15 300) / `--verdict-bear-strong`
  oklch(0.8 0.14 70), as text `--verdict-bull-text` oklch(0.8 0.11 300) /
  `--verdict-bear-text` oklch(0.84 0.12 72), and soft `--verdict-bull`
  oklch(0.72 0.075 300) / `--verdict-bear` oklch(0.74 0.075 70) — 6.99, 9.56,
  9.47, 11.01, 7.20 and 7.84:1 on `--panel`. They reach Signal Read's band,
  meter and tally, the signal board, the rail's mini-meters, retail sentiment,
  analysts, the sign-in page's meter and the share cards (whose tallies, like
  the sign-in page's, had set their counts in `--up-text`/`--down-text`
  directly), and a note's `#bullish` / `#bearish` tag, the reader's own
  verdict, on new `--verdict-bull-pill` / `--verdict-bear-pill` fills in place
  of `--up-pill` / `--down-pill` (the lead's call). Violet and amber stay apart
  under red-green colour blindness.
  `--notice` moves from amber to a yellow, oklch(0.88 0.12 105), so the stale
  banner and the past-due alert are never read as a bearish verdict; still
  never `--down`. Unchanged: every price, move and chart, the map's heat scale,
  earnings beat and miss, the income flow, the option chain, the accent,
  neutral and absent — and fear & greed, whose 55–69 band keeps the old soft
  green as `--fg-greed-soft` (moving the dial to the verdict pair is the
  owner's open question). This reverses the 2026-10-23 entry that returned the
  strong pair to the price colours' values. The owner's request.
- **2026-12-16 — The near-duplicate tokens merge** (#427; `tokens.css`). Each
  token a few points from another would have been two decisions under a second
  palette (the light theme, #210; a colour-blind palette, #211), so they are one
  now. The Fear & Greed dial's `--dial-neutral` (#8ae6f2, a data colour in the
  chrome's cyan family) is gone: the arc and score of the 55–69 band, a lesser
  greed, take `--verdict-bull`, the soft form of the green 70 and up take, and
  the tone is `bullSoft` rather than `accent` in `domain/sentiment.ts` (the
  lead's call; the issue's `--verdict-neutral` turned 62 dimmer than 50 and lost
  the arc against its track). `--ink-caption` and
  `--ink-caption-dim`, both already 60%, are `--ink-label`. `--ink-mark-dim`
  (42%) is `--ink-mark-faint` (45%). The six border and rule steps (24, 20, 16,
  14, 12 and 9%) are three, named as a scale: `--ink-line-strong` 24% (was
  `--ink-border` and `--ink-border-soft`), `--ink-line` 14% (was
  `--ink-border-faint`, `--ink-rule` and `--ink-rule-soft`) and
  `--ink-line-faint` 9% (was `--ink-rule-faint`). `--r-pill`, a 4px rounding,
  is `--r-tag`. Entries below keep the names they shipped with.

- **2026-12-16 — Every page names itself, and a link unfurls** (#423, #424;
  `domain/pageHead.ts`, `src/app.html`, `hooks.server.ts`). Every view's tab
  read "Meridian" — a bank's and a fund's name too — and a link pasted in X,
  Slack, Discord or iMessage unfurled bare. Each title now ends `· Meridian`:
  `S&P 500 map`, `Screener`, `Macro`, `Congress`, a member's name before
  `Congress`, and the terminal's `NVDA 122.55 +2.79%` — the header's headline
  in the header's formatters, from the same snapshot, the symbol alone while
  pending or with no move, never the extended or overnight print. The root's
  is `Meridian — the stock terminal that tells you what it thinks`. The app is
  `ssr = false`, so a crawler only ever reads the shell: `app.html` carries the
  description, Open Graph and Twitter tags, `theme-color` (`--desk`, copied),
  an apple-touch-icon and a manifest, and the server swaps the title,
  description and URL per path from the same table, with a company's name
  only where the roster is already in memory — no upstream read, no await, no
  price (a crawler keeps the card for days). The card is the brand alone: the
  mark, the wordmark and the sign-in page's line on `--desk`, drawn with the
  favicon's tile at 180/192/512 by `npm run brand:images` from
  `/dev/brand/{og,icon}`, so a new mark is one command away.

- **2026-12-16 — Labels leave the accent** (#426; `ui/ViewHeader.svelte`,
  `terminal/TheRead.svelte`, `domain/plusLock.ts`, and the check in
  `scripts/ui-check.mjs`). The small uppercase label over each view's sentence
  ("MARKET MAP · S&P 500", "SCREENER", "MACRO", "POLITICIANS · …") and "SIGNAL
  READ" were set in the accent, and none can be pressed — rule 3 broken on the
  first line of every view. They are `--ink-label` now, the column heads' 60%
  ink; the labels stay (dropping them, the audit's alternative, was not taken).
  The same sweep moved every other unpressable accent text or icon to the ink
  its neighbours use: the sign-in panel's "Market map" label, the rail's
  "Viewing", Notes' "Editing", the screener pill's operator, the chain's spot
  label and at-the-money strikes (a figure; the bracket and the spot band stay
  accent, as drawn marks), and on the Plus surfaces the "Meridian Plus" and
  "Launch offer" eyebrows, the showcase's point icons, the plan cards' Plus
  name, badge and ticks, the plan table's Plus head, the sheet's and welcome
  page's caps and ticks, and the account's Plus cap and ticks. The showcase's
  and the sign-up box's accent outlines became `--ink-border-soft`. "Launch
  offer" is no longer a label over the lock's line but its first words ("Launch
  offer: new accounts get 3 months of Plus free. No card — it ends by
  itself."), one string in `LOCK_BUTTONS`. Kept in the accent: links, buttons,
  tabs, toggled chips and segments, selected rows and menu items, the Plus chip
  on the tab, nav item or menu row it marks, and directionless series (the
  median path, today's curve, the chain's bars). `check:ui` now fails on any
  visible text or inline icon whose computed colour is `--accent` or
  `--accent-text` outside a link, a button, a form control or its label, or an
  element with an interactive role, on every screen it measures for contrast;
  SVG series (`fill`/`stroke`) are outside it. This supersedes the 2026-11-14
  entry's "eyebrows" and "at-the-money strike" as accent chrome; rule 3 is
  edited in place.

- **2026-12-16 — The stale banner is notice amber** (`shell/StaleBanner.svelte`,
  `tokens.css`; #425). A lost feed drew a red tint, a red edge and a pulsing red
  dot directly above a name's +2.79%: red means a price loss (rule 5), and the
  banner says the prices are old, not that they fell. It now takes the notice
  tokens #365 made for the past-due alert: `--notice-wash` fill, `--notice-edge`
  edge (the rule under the bar on a phone, the inset edge on the desk), a
  `--notice` dot. The pulse's 1600ms is `--dur-pulse`, still off under reduced
  motion; the Retry stays accent, a control. The top bar's index funds now dim
  with the workspace (`--opacity-stale`, one value for both), where they stayed
  at full strength beside a frozen feed.
- **2026-12-16 — The screener's Signal column becomes Today** (`domain/marketScreen.ts`
  `todayOf`, `screener/ScreenerRow.svelte`; #417). NVDA was "Neutral" in the
  screener's Signal column and "tilts bearish" on its own page the same
  afternoon: the column was the day's move nudged by RSI and consensus, not
  Signal Read, under Signal Read's name, words and mark. Running the eleven
  checks over every listing is outside the request budget, so the computation
  stays and the words change: the column is **Today**, its values **Up**,
  **Down** and **Mixed** (not "Strong": half a percent is not strong; not
  "Flat": a 4% gain on an RSI over 70 is Mixed, not flat), its mark an arrow in
  the gain or loss text ink and a level dash for Mixed, never the meter cell.
  The quick filters read "Today is up" and "Today is down". The URL token is
  `today` (`UP|DOWN|MIXED`); a bookmark's `verdict:is:BULLISH` or `sort=verdict`
  opens the same screen and the page rewrites its address, and any value the
  old spelling never had is still a 404.

- **2026-12-16 — A projected earnings date keeps its "est."** (`StripCell.estimated`
  in `domain/quote.ts`, `terminal/QuoteHeader.svelte`; #403). The strip's Earnings
  cell was one string, "Feb 04 est.", and its ellipsis cut the qualifier first:
  "Feb …" at 1660, "Feb 04 e…" at 1280, a bare date that read as announced. The
  cell now carries the date and an `estimated` flag apart, and the header draws
  "est." as its own small muted mark beside the date, with a title and a
  screen-reader "estimated". If space ever runs out the date's ellipsis goes
  first, never the qualifier; the fourth column is a little wider so neither
  shortens from 1024 up. A confirmed date is unchanged; the phone's Earnings tab
  already says "projected".

- **2026-12-16 — The rail's session labels** (`terminal/rail/AgainstMarketBlock.svelte`,
  `IndexFundsBlock.svelte`, `domain/relative.ts`; #407, #408). Pre-market the
  "Against its market" label broke at the hyphen of "Pre-market", and every
  Index Funds row showed a lone dash where the session line goes. The tag is now
  one no-wrap run, so a narrow rail wraps before it and never inside it, and the
  label drops the symbol, which already heads the block's first row. Outside the
  session a fund with no line leaves its cell empty (owner's option 2: a slot
  that is expected to be empty is not an absence); the dash stays for a failed or
  empty read during the session. The caption says the lines are the regular
  session's, drawn from the open, when none is drawn.
- **2026-12-16 — Three literal colours become tokens** (#409; `--dial-neutral`,
  `--drawer-shadow`, `--drawer-scrim`, `--chart-tv-grid` in `tokens.css`). The
  Fear & Greed dial's middle tone, the overlay drawer's shadow and scrim, and the
  TradingView iframe's background and grid were literals. The owner's call: no
  visual change, so each token holds today's value (`#8ae6f2`; 0.4 black for
  both drawer values, not the 0.55–0.6 of `--overlay-shadow` / `--search-scrim`).
  TradingView, which takes strings, reads `--panel` and the grid token from the
  computed style at mount. None of the four follows a theme yet; `--dial-neutral`
  is the one a light theme should re-pick.

- **2026-12-16 — The screener's sector says whose it is** (#404;
  `domain/marketScreen.ts` `SECTOR_LABEL`, `ScreenerTable`, `FilterBar`). TSLA
  read "Industrials" in the screener beside the map's Consumer Discretionary:
  the column is Nasdaq's coarse scheme, the map's sectors are State Street's
  GICS, and nothing maps one onto the other. The owner chose to keep Nasdaq's
  sector on every row and name it: the column head, the filter menu
  ("Nasdaq sectors"), its accessible name and the pills and empty-state
  sentences read "Nasdaq sector", with a title, "Nasdaq's sector scheme, not
  GICS. The map's sectors are GICS, from State Street." URLs (`sector:is:`)
  and the wire are unchanged.
- **2026-12-16 — The map's counts meet** (`domain/heat.ts` `breadthRemainder`,
  `mapSentence`; #406). "79 of 502 names green" beside "503 names" was not a
  name missing a colour: WRB was priced and exactly unchanged, which is neither
  up nor down, and `unpriced` was 0. Breadth now carries `unchanged`; the
  footer says "· 1 unchanged" (and "· N without a move" where a close could not
  be established, each with the symbols in a title) and the sentence says "79
  of 502 names green (1 unchanged)". The denominator is still the names that
  moved; a flat name is not coloured as a gain or a loss.
- **2026-12-11 — The lock becomes a showcase** (`design/plus.md`, §2;
  `plus/PlusShowcase.svelte`, `src/lib/data/plusShowcase.ts`,
  `scripts/plus-shots.mjs`). The owner, the same evening as the screenshots
  below: "i think the sneak peak looks confusing because people might think
  they are real actual data or content. You need to make it clear visually
  that they are just like a product sneak peak. Also, in the big screen, the
  pictures look too big, text are big in the pictures … Think of this
  similarly to product marketing page … Make it nice." A full-width picture of
  a panel, at the panel's own size, on the panel's own colour, *is* the panel
  to anyone who glances. So each locked surface is now a small landing-page
  section: an eyebrow ("Meridian Plus" with the lock), a headline about what
  the reader gets ("See how the tape took every print", never "this is
  locked"), a lede, three points with phosphor icons, the lock's buttons
  unchanged — and the pictures as a composition rather than a panel: the
  desktop shot in a browser window (three dots, "meridianstock.app"), the
  phone shot in a phone over its lower-right corner, on an accent-lit stage
  (`--showcase-*`) no panel of the app uses, with a "Preview · example data"
  chip. The pictures are cut to their frames (16:10, 390×800), and the stage
  is capped at 560px, so a 1280px view's text lands at about a third of its
  size — a thumbnail, never legible as the reader's own figures. Copy left
  and visual right from 720px of the section's own box (a container query,
  so the drawer and a whole view need no prop); copy, buttons, then the
  visual below it, so the button stays on a phone's first screen. All seven
  surfaces' words are one table, written in the product's voice. No tilt and
  no motion: the shots stay crisp and the section is simply there. Pairs
  show more than one picture would — the Insider register on the desk and
  the 13F register on the phone, the feed beside a member page.
- **2026-12-11 — A product screenshot under every lock** (`design/plus.md`,
  §2; `plus/PlusShot.svelte`, `src/lib/data/samples.ts`,
  `scripts/plus-shots.mjs`). Two rounds with the owner. The first, the same
  day as the whole-feature lock: "I still want the fake screenshot to be
  shown. Same as earning tab before. But that should just be fake
  screenshots rather than real data." It was built as the live panel drawn
  from fictional data, dimmed and inert under a "Sample data" badge. The
  second, on 11 December, reworded the ask: "Sample data here means the
  pictures that is like a product advertisement screenshots." So a lock
  shows a picture: the card, then a screenshot of the feature with rounded
  corners and the frame shadow, undimmed, a phone shot under 768
  (`<picture>`), and the caption "What Plus shows · example data". The
  pictures are still the app's own components and the fictional data —
  Example Corp (`EXMPL`), made-up holders, insiders and House members, a
  2029–2031 sample year, no publisher credited — drawn on a dev-only page
  and photographed by `npm run plus:shots`, so they keep step with the
  design by one command rather than by hand. Under, not beside, on every
  surface, so the card's button is on a phone's first screen. The server
  still sends nothing of a locked feature.
- **2026-12-10 — Plus locks the whole feature** (`design/plus.md`, §2
  revised). The owner: "I want to lock the entire feature. Rather than now
  some pages would show a little sneak peek." The free slices of 4 December
  are gone: a reader without Plus sees the lock card — its question, what
  Plus holds, the button for their state — and nothing of the feature. No
  newest print or locked tiles on Earnings, no five largest holders on
  Ownership, no target range or next decision on Macro, no three newest
  filings on Congress (now a 402, as member pages were), no dated kept notes
  or disabled composer on Notes. The card lost its slice column; `LockedTile`
  and the Macro card's "Set [date]" went with it. What still travels from a
  gated route is only what a free surface reads — Signal Read's inputs, the
  chart's "E" badges, the rail's Rates block (which now fills for a Free
  reader, where the slice had left it dashed) — and kept notes are listed by
  name and count on the account page, to delete.
- **2026-12-01 — The account page, designed** (`design/account.md`; no
  product code). `/account`, reached from the avatar menu: Profile, Security
  (change password and email with re-authentication, confirm email, sign out
  everywhere), Preferences made visible, Lists and notes, and Your data
  (download as JSON, delete confirmed by typing the email). It gives controls
  to operations the server already had (rename, sign out everywhere, delete),
  and adds an action page that dispatches Identity Platform's mail links on
  `mode`, because `/reset` was the only action URL and ignored it. No devices
  list: session cookies cannot be enumerated. The owner confirmed the six open decisions
  as proposed the same day: optional name, re-authentication after ten
  minutes, a new password signing out other sessions, delete by typing the
  email, JSON plus a CSV per list, and ⌘ ,.
- **2026-12-01 — Notes, designed** (`design/notes.md`; no product code). A
  private timeline of notes per name, written and read in a seventh drawer tab
  and on the chart, where a note is a pin on the line at its date and price.
  Each note keeps the price it is about and Meridian's stance when written.
  Sentiment is a `#bullish` / `#neutral` / `#bearish` tag in the text, and the
  tags are the only colour it gets: pins and timeline dots are one ink, after
  the owner found a coloured dot on an icon read as a notification. Signal
  Read gains a note button beside Share. Signed in only. The same round
  settled two watchlists, no merge on sign-in, and a one-line signed-out
  nudge.
- **2026-11-26 — Cboe deleted, the docs made true** (PR C of
  `design/chain-from-nasdaq.md`; no design change). `sources/cboe.ts`, its
  answer classifier and fixture are gone; Cloudflare's block page, which
  `server/refusal.ts` still names, is kept as a fixture of its own. The
  responsive notes lose the greeks and the IV rank column: the chain's twelve
  heads scroll sideways below 1280, and the screener drops RSI and Yield, not
  IV rank, below 1024. The screener's legacy eleven-field backup row stays
  readable until after 4 December 2026, when every saved row will have been
  rewritten.

- **2026-11-26 — the chain tab on Nasdaq** (PR A of
  `design/chain-from-nasdaq.md`). One whole-chain read a name, held five
  minutes; switching expiry reads nothing upstream. Desk grid is six a side,
  mirrored — Last, Change, Volume, OI, Bid, Ask | Strike | Bid, Ask, OI,
  Volume, Change, Last — and the phone's views are Quotes, Last, and Volume
  and OI. The strip is three tiles: the at-the-money straddle ("4.71 · 1.3%
  of spot", with spot ± it under the figure and the strike it was read at),
  put/call OI and max pain, which now prints as its strike does (352.5, not
  353). Under it, "Nasdaq · read 9:25 PM PST" on the reader's clock; no
  "delayed" wording, because the delay has not been measured (the session
  was closed for Thanksgiving). With no spot the grid draws no rule, no
  shading and no straddle, and the footnote drops "Shaded cells are in the
  money". `showGreeks` is gone from the preferences; a `PATCH` still naming
  it is ignored, as any unknown key already was, so an old tab's range is
  not lost with it.

- **2026-11-26 — implied vol leaves the product, shipped** (owner approved
  `design/chain-from-nasdaq.md`, decisions 4–7; PR B). Cboe's delayed-quotes
  API went behind Cloudflare, and no keyless source publishes implied vol:
  Nasdaq's chain carries none and its greeks endpoint answers an IV of zero
  on every row. Nothing on screen or on the wire is implied vol now. The
  Signals tab's Positioning card is two tiles, Put / call OI and Short
  interest; the "Implied vol · 30d" tile is gone. The options-positioning
  check keeps its put/call verdict and drops its "IV N% vs realised" note, so
  Signal Read is still eleven checks with the same conviction count. The
  screener loses its IV rank column, filter and sort, and a URL naming `ivr`
  is a 404 like any unknown column; the 768–1023 table hides Yield and RSI,
  the phone still four columns. The snapshot and the company record stop
  carrying `iv30` and `volatility`, and the screener's warmer makes no Cboe
  request.

- **2026-11-26 — the option chain moves to Nasdaq, and implied vol leaves
  the product** (owner: "Approve", all eight decisions as recommended;
  `design/chain-from-nasdaq.md`). Cboe's delayed-quotes feed went behind a
  Cloudflare block on 25 November, and getting past it is not on the table.
  The chain becomes one whole-chain read of Nasdaq's option chain a name,
  held five minutes, serving the tab and the company record's put/call. The
  IV and greek columns, the Greeks view and `showGreeks` go; Last and Change
  join the grid; the expected move (S × IV × √T) becomes the at-the-money
  straddle, two published mids added, with the bracket at spot ± straddle;
  max pain and put/call stay. Implied vol leaves everywhere — the Signals
  tab's tile, the screener's IV rank column, the options check's note —
  because no keyless source publishes it and computing it from delayed mids
  would be rule 2's invented figure. Signal Read stays at eleven checks. Cboe
  is deleted.

- **2026-11-25 — Macro's next-meeting row and release marks move off cyan**
  (owner: bring Macro in line with Ownership, "Go ahead"). The rule is that the
  accent marks what can be pressed and a series that has no direction, and
  #241 had put it on three marks that state a fact. The next meeting is a
  neutral wash (`--ink-hover`) with body ink at weight 500, the way
  Ownership's open-market rows stand out (2026-11-18); the 2px edge is gone.
  A release that prints a figure is a filled ink dot (`--ink-body`), a speech
  still the hollow grey ring; the projections diamond on the next meeting and
  in the legend is body ink. The median path, its target band and the Treasury
  curve keep the accent: they are series with no direction. The rail's rates
  block keeps its accent hover and "open" link, because it is a link.

- **2026-11-25 — the Option Chain tab is hidden when there is no chain**
  (owner: "hide option chain subtab if it returns error", then "hide it for no
  listed options too"). The tab is in the bar while the chain read for the
  open name's nearest expiry is pending and once it has returned a chain, and
  out of it when that read settled with none — the feed down, a refusal, or
  the route's 404 for a name with no listed options. The other five tabs stay;
  the arrow, Home and End keys and the one-in-the-tab-order rule run over the
  tabs drawn. If the chain was the chosen tab the drawer shows Overview, but
  the choice is not overwritten, so the next name with a chain opens on Option
  Chain. A dated expiry the reader chose later failing does not hide it: they
  are already inside, and the expiry row and its error state stay. The tab
  returns when a read succeeds. The error panel's Retry is no longer reachable
  for the nearest expiry. `domain/drawerTabs.ts` decides.

- **2026-11-25 — the drawer's tabs on a desk go from C to A** (owner, looking
  again at the 20 November options: "Maybe A looks better?"; then, asked
  whether the phone should follow: A on desktop, C's edge fade on phones).
  From 768 the tabs are the head row of the drawer's own island again, not an
  island of their own: 45px (44 of tab over a 1px `--ink-rule`), labels at the
  body size, the same `--ink-secondary` ink, 600 weight and 3px accent
  underline for the chosen tab, and no desk between the row and its panel. The
  block is the top of the island, so its ring and corners are the drawer's and
  the stuck row stays opaque over the rows passing beneath it, with the
  condensed bar's 44/40px thresholds unmoved. Every width from 768 clears the
  44px touch floor. Below 768 nothing changes: C's fade stays because A alone
  left no sign that the phone's row scrolls ("Ownershi" cut by the edge).
  Supersedes the 20 November entry's desktop paragraph below.

- **2026-11-23 — Company card: 1D is drawn, marking "Today"** (owner, 23 Nov
  2026). Asked why the 1D chart could not be shared: the card drew a year on
  1D because the header's day pill already stated the day, and #291 cut that
  pill, leaving the "Today" row. Now the card follows the toolbar on 1D as on
  1M–1Y: the regular session on the clock, from 09:30 to 16:00 or to an early
  close, measured from the previous close (the caption and the line's
  colour; the terminal's dashed reference is not drawn, since unlabelled it
  read as a rule), captioned "Today" with the toolbar's 1D readout and marking the
  "Today" row — the three the header's day move. No grey extended hours, no
  means and no earnings badges: those are the terminal's 1D's too, or daily
  evidence. The price ticks step in cents a day moves by (every $2 on a $4
  day, every 10¢ on a 30¢ one). After the close the line ends on the
  official close from the daily bars rather than the feed's 15:59 minute, as
  5D ends each session, so "Today" is the header's figure to the cent. 5D and
  5Y still draw 1Y: #291 cut the 5-session row, and 5Y never had one.
- **2026-11-22 — Company card: conviction meter and tally removed** (owner,
  22 Nov 2026) — the Signals card carries them. Under the RIVN card posted to
  X the owner wrote that the measurement was already on the Signals card. The
  left column is now the stance line and its scale, set larger — the stance at
  64px over the ramp's 50, the scale's line 640px over 420 — and centred
  between the "Today" row's capitals and the "1 year" row's baseline, a block
  beside the five Performance rows. A read with no step has no scale, and its
  stance line is centred alone. The header, the chart and the footer did not
  move; the Signals card renders byte for byte as before.
- **2026-11-22 — the earnings card reads in the feed** (#292, part of #290;
  owner's board `Share-Flow-X`, approved as drawn). X draws the 1600 × 900
  card about 390px wide in a phone's feed, where #270's 12px flow labels were
  3px. Now no text on the card is under 28px. The row of five figures is gone:
  the flow carries revenue and the margins itself. The header is the title at
  60px (stepping down, never under 40, only where a long name would meet the
  corner), "AAPL · quarter to Sep 26 2026 · as filed" at 32px, and EPS against
  its estimate in the corner, still only for the statement's own quarter. The
  flow is the tab's `FlowGraph` one level coarser (`cardGraph`): the operating
  cost breakdown and the products nested in a segment fold back into the nodes
  the graph already has, and the segments' operating-income callouts go. A
  loss keeps its shape. `cardFlowLayout` places that graph with the tab's own
  `layout()`, spreads its columns evenly over the card and sets every label in
  two 28px lines (name in 600, figure in mono; gross and operating profit add
  their margin), beside the bar. A name too wide for its gap breaks at a
  space or a hyphen, and labels in one column are spaced apart. None is set
  smaller. No label sits on another node's ribbon or bar: each takes the
  nearest clear place beside its node (owner's review of RIVN, where gross
  profit's ribbon down to the uncovered expenses ran through "Cost of
  revenue"). A figure line never splits; the gap is given its room. The tab's
  asterisk is dropped on the card, which has no room for its note at 28px.
  `FlowSankey` draws it with `density: 'card'`; the tab does not pass
  it and draws exactly as before. The wordmark moves to the shared 28px
  footer (`CardFooter`, #291) with
  the link, and "10-K filed Nov 3 2026 · SEC" on the right.

- **2026-11-22 — The Signals card** (#294, part of #290; owner approved the
  board "as drawn", asking for both the Signal Board and the meridian line on
  one card). A fourth share card, from the Signals tab: the company card's
  header, its line "Apple Inc. · 11 checks on the Nov 13 close" ("as of" a
  time in the session); "Signals *lean bullish*" at 54px over the stance
  scale (380px here); the meter at 640 × 104 (`SHARE_SIGNALS`) with the
  tally under it; then all eleven checks in two columns, six and five in the
  meter's order, each a 58px row of its meter cell (`SHARE_ROW`), its card
  name (`card` in `domain/checkNames.ts`: "Trend (20-day)", "vs S&P (5
  days)"…), its verdict word and its figure. The figure is the check's own
  `value`, worded only where the tab's finding line carried the meaning —
  "Beat +3.5%", "P/C 0.90", "0 buys", "56% bull" (`cardFigure`,
  `domain/signalsCard.ts`). No findings line: it cannot be read in the feed.
  The rows are the page's `read.checks`, never `checks()` again; Share sits
  beside the tab's caption, is off while the read is pending, and links
  `/terminal/<SYMBOL>/signals`, which opens the tab.
- **2026-11-22 — Share cards read in the feed; the company card first**
  (#290, #291; owner approved the boards "as drawn"). X draws a 1600 × 900
  card about 390px wide in a phone's feed, so #269's 12–23px text landed at
  3–5px. The rule for every card is now **no text under 28px**
  (`CARD_TYPE_MIN`, about 7px in the feed) — only the map's tile labels go
  under it — and fewer things rather than smaller ones. The company card
  keeps a header (88px plate, the ticker at 74px, "Apple Inc. · Mkt cap ·
  P/E" at 32px; the price at 78px and its move under it, no pill), "Signals
  *lean bullish*" at 50px over the terminal's stance scale at card size and
  the meter with no names under it, five Performance rows, and the chart
  across the width with a 32px caption, a 28px key, $50 or $25 ticks and no
  month labels. Cut: the eyebrows, the sentence, the check names, the 52-week
  range, the analysts, the key figures, 5 sessions and vs S&P, the means'
  values, and the header's wordmark, which moves to a shared foot (mark,
  MERIDIAN, the link; the date on the right). The foot, header, stance scale
  and meter are shared pieces in `lib/share/` for the other cards, and
  `check:ui`'s `shareCards` suite measures every card against the floor. The
  boards' "E" in a badge was 18–19px; it is set at the floor instead.
- **2026-11-22 — the map's share card is read in the feed** (#293, part of
  #290; owner's board `Share-Map-X.dc.html`, approved as drawn). X draws a
  1600 × 900 card about 390px wide in a phone's feed, and #271's labels ran
  down to 8–8.5px there, 2px on a phone. This reverses #271's "more labels":
  a tile's ticker is 26–54px and its move at least 22px, each 5px clear of
  its tile's sides, so on the Nov 20 close 18 tiles are labelled (11 with
  their move) instead of most of them. A sector's strip is its full name at
  22px, else its short form at 22px, else the short form at 18px, else
  nothing — no ellipsis — with the move after it only where both fit. The
  header is one line (S&P 500 at 48px, when at 32px; SPY, QQQ and the
  breadth as "114↑ 336↓" at 32px; DIA and IWM are gone), and the footer is
  the mark, MERIDIAN and the link with "State Street · Nasdaq", all 28px.
  Colours, moves and the layout are the Map's, unchanged.

- **2026-11-20 — Signal Read's sentence stops at three lines on a phone**
  (owner's decision). The drawer's tabs have to start above y=645 at 390×844,
  and the sentence's length is live data: three lines put them at about 639,
  AAPL's four at 665, and the longest sentence `read()` can write (177
  characters) is five lines, 690. Below 768 the band's sentence now shows at
  most three lines and ends in an ellipsis where it is cut (`line-clamp: 3`);
  from 768 nothing changes. The whole sentence stays in the DOM, so a screen
  reader hears all of it, and the Signals tab draws it whole. A named check
  cut away with the end leaves the tab order while it is clipped, and the
  check's finding card is drawn beside the paragraph, not in it, so the clip
  does not cut it. The `check:ui` phone check measures the page as drawn and
  asserts the sentence is at most three lines at 390 and 360; it no longer
  counts the sentence back to three lines.

- **2026-11-20 — the drawer's tabs read as a control** (owner: "the subtab
  nav bar … is a bit hard to notice. Can we do something to make it stand
  out?"; chosen from three options, C, rendered at 1440, 1024 and 390 —
  https://claude.ai/artifact/J6TrMYr7BmBoQVbJnZFoyJ). On a phone the tabs sat
  12px under the chart's Sep · Oct · Nov in the labels' own 60% ink, so the row
  read as more axis text, and "Ownershi" was cut by the edge with no sign the
  row scrolls. From 768 the bar was a 31px strip of 13px text at the head of
  the drawer's island, the quietest words on the screen, read as the chart
  island's footer. Now, at every width, the tabs are in `--ink-secondary`
  (70%) and the chosen one is body ink at 600 over a 3px accent underline, its
  weight reserved in an invisible copy of the label so nothing shifts. On a
  phone the rule above the bar is `--ink-border` (24%, from 12%) and the side
  of the bar with more tabs past it fades out (a mask on whichever edge
  continues: the right at rest, both mid-scroll, the left at the end), at the
  same 46px and the same y=639 with a three-line sentence. From 768 the tabs
  were an island of their own, 48px at the body size, `--island-gap` of desk
  above the panel they choose, the gap painted desk so rows do not show
  through it while the strip is stuck (replaced by A on 25 November, above). Turned down: a segmented track on
  `--raised` with the chosen tab as a pill (B), the loudest of the three but a
  copy of the 1D–5Y control directly above it, so two controls with different
  jobs read as one; and the ink and weight alone (A), which left the phone's
  row giving no sign that it scrolls.

- **2026-11-20 — the phone's terminal has one left edge and one beat**
  (owner, from an iPhone on NVDA after hours: "the spacing and dividers look
  so wrong and badly designed in mobile screen"). At 390 the page had five
  left edges — the quote at 16, Signal Read's card at 10 with its text at 24,
  the range track and the readout at 10, the drawer's first tab at 19 — and
  between the quote and the card a hairline *and* the card's rounded edge,
  two separators stacked. Below 768 two tokens now set the page:
  `--phone-gutter` (16px), which bare text and every box start on (the
  quote, the card, the range track, the mean chip, the readout, the plot,
  the drawer's first tab's word, Overview's card), and `--phone-gap` (8px),
  the beat above the symbol, under the as-of line, round the card and inside
  it, and above the range chips. The quote draws no rule along its foot on
  a phone: the card's surface is the edge, and the only rules left on the
  page are the top bar's and the drawer's tab bar's. The card's text keeps
  the 342px it had (its padding went from 14 to the beat as its margin went
  from 10 to the gutter), so a sentence wraps where it did. The top bar's
  magnifier is a bare 16px glyph in the toggle's ink, no longer the only
  bordered box on the bar, and the watchlist glyph sits on the gutter; both
  keep their 44px press. The mean chips set their word one beat inside the
  outline (10px before), so both hold one line between the gutters at 360. The extended print's moon runs into the price as
  the as-of line's runs into the time — a stray space had set the price
  further from its moon, at every width. The icon stays on both lines, as
  2026-11-07 has it. The drawer's tabs start at y=640 at 390 with the print
  and its stamp, as before (the readout gave 4px of its foot back).

- **2026-11-19 — Share is icon only at every width** (owner, from a phone: the
  chip "looks so out of place… maybe they can just be the icon only", then
  extended to the desk). Share is the glyph alone — no fill, no border, the
  caption ink, a tint when pressed or open — named "Share NVDA" for a screen
  reader and by its hover title, and still a `--target` to press. A bordered
  chip with a word in it was the loudest thing on a line of small caps, and on a
  phone's Earnings tab it had a whole row to itself above the heading; there
  the icon now sits at the right of "The earnings read", on the heading's line.
  On the desk it stays where it was: the tab bar's right, Signal Read's
  corner, the map header.
- **2026-11-18 — Share, and the first card** (#268, #269; owner approved the
  boards "as drawn"). A Share chip in Signal Read's top-right corner opens a
  glass panel (the search panel's fill, blur and ring at `--r-share`, 16px):
  the card's preview, **Copy image** in body ink, **Copy link** outlined, and
  "The image is 1600 × 900, the size X shows in full." No download and no
  third action; a browser that cannot or will not write an image says so on
  the button. Below 768 the panel is a sheet above the tab bar, and the chip
  sits in the eyebrow's row, since the card's corner is "Signal Board →";
  from 768 the meter starts under the chip, the board's room above it. The
  company card is one SVG in the app's tokens — header, the read and its
  meter with the eleven names under it, the chart as the toolbar has it
  (`1D`, `5D` and `5Y` draw `1Y`), Performance with its row pressed, the
  52-week range, the analysts, seven key figures and a dated, sourced foot —
  drawn at the board's measured positions and copied as a PNG by the same
  path the Earnings and map cards will take (`lib/share/`). Nothing moves.

- **2026-11-18 — Scrollbars go quiet, not away** (owner: the classic scrollbar
  on a laptop browser "makes the website look a bit ugly"). Every view scrolls
  inside itself, so Windows, Linux and macOS-with-always-show-scrollbars drew
  the OS's grey bar down every pane. One global rule in `global.css` now makes
  them thin with a clear track and a thumb from `--scrollbar-thumb` that is
  transparent at rest and faint while the pointer is over the scroller (firmer
  over the thumb itself where the engine allows: Safari and older Chromium; the
  standard `scrollbar-color` path of Firefox and Chrome 121+ cannot style thumb
  hover). Colour only, never width, so nothing shifts. Not hidden, because a
  scrollbar is the only sign a panel scrolls. The tab bars' and chip rows' own
  `scrollbar-width: none` and the release list's stable gutter are unchanged,
  and the watchlist rail's one-off `thin` went, now redundant.

- **2026-11-18 — Open-market rows stand out by ink, not cyan** (owner, on #263:
  "i said cyan just a suggestion with a question mark. Please change if it
  violates a design rule."). It did: cyan means something you can press (#185,
  principle 4), and #243 had taken it off this tab. The kind words of a market
  buy or sale ("Buy · open market", "Sell · open market") now carry body ink
  (`--ink-body`) at weight 500; scheduled plan, grant, transfer and other are
  `--ink-secondary`. The marks and the green/red figures are unchanged. The cyan
  #263 drew on "open market" was removed the same day.

- **2026-11-18 — The logo leaves the quote header** (owner: "the logo should
  only appear in the overview because they are actually quite small. A lot of
  white background."). The 46px plate (40 on a phone) read as a mostly white
  box beside the symbol. Now the header's identity starts at the symbol at
  every width, in the full header and the condensed bar alike (which never drew
  one), and the logo is drawn once, on Overview's profile block, as before.
  `LogoPlate` and `--r-logo` are gone; `--logo-plate` stays for the block. The
  terminal still reads the profile for every name opened, for that block. This
  supersedes the logo in 2026-11-15's header anchor.

- **2026-11-16 — A member's page: one header island, the timeline, and the
  filings on the new surfaces** (#247, part of #212 under #185; the owner
  approved the board that day). The name, the sentence and four near-empty
  tiles took the first 400px, and the transactions used the feed's old row.
  Now the header island is the back link ("← All trades"), the portrait at
  72px beside "Democrat · House · CA-31", the name in the serif at 34
  (`--text-member-name`) and the sentence under it at 22 in the secondary ink
  (`--text-member-read`), then the four tiles as compact raised cards with
  mono figures (`--text-tile-stat`). The timeline is an island with its span
  in the heading and its key at the right, its rule unchanged. The record is
  an island: the Transactions · Holdings toggle and its count, then the feed's
  row (#246) — and the holdings take the same row, the owner as plain text,
  still the latest annual's Schedule A with no later trade added. Most traded
  (a neutral bar an issuer) and Filings (a row a filing, its date and rows, to
  the PDF) are islands beside it; on a phone they stack under the record, and
  every link there is 44px.
- **2026-11-16 — Congress's feed: the owner as plain text, the filters on the
  table, three-line rows on a phone** (#246, part of #212 under #185; the owner
  approved the boards that day). The owner was a dashed "NOT STATED" box on
  almost every row, louder than the trade; security names wrapped, so rows were
  75 to 95px; and the four filters sat in the headline island, away from the
  table. Now the headline island is the eyebrow, the sentence and the member
  search; the filters open the table's island with "Newest filing first" at the
  right; rows are 52px — the member's cell is one link (portrait, name, "R ·
  House · OH-2"), the security is the ticker over a name that truncates (whole
  in its title), the trade is a mark (up triangle gain, down triangle loss, a
  dash for an exchange: `tradeTone` in `domain/congressFeed.ts`, which the
  amount bar reads too) and a word, then the owner in plain small text, a blank
  still "Not stated". The amount bar keeps its eleven steps, one per range on
  the form (the boards drew nine). Most active and Filed after are islands of
  their own. Below 768 a trade is three lines — the member with the dates at
  the right, the security, then the trade, owner, amount and bar — window and
  trade stay segmented at 44px, chamber and party fold into one 48px menu
  button whose label carries what is picked, and the search is 48px. The
  ticker and the delay link take a 44px `::after` over neighbours that hold no
  control. Narrower than its columns at desk width, the table scrolls inside
  its island (`data-sideways`).
- **2026-11-16 — The Ownership tab on the new surfaces, and a mark per
  Form 4 row** (#243, part of #212 under #185; the owner approved the board
  on 16 November: "So far so good"). The toggle sits beside the sentence (the
  serif at 24, 21 under 640px of tab) and the row wraps; the tiles are four
  raised cards with the figure in the mono face at 26 over a 12px sub-line;
  the filters are a segmented pair with "Form 4 filings · newest first" at the
  right; the registers are one grid each, 40px rows with a rule above, figures
  in the mono face and right-aligned, no column change. Each insider row opens
  with `tradeMark`'s shape (rule 5's Ownership extension), replacing the
  open-market row's cyan dot, label and wash, since cyan is now something you
  can press. The footnote's two points became a list, word for word. The
  institutional view takes the same treatment. Widths are measured against the
  tab with a container query — every column; under 880px without Relation and
  Held after (Shares held on the 13F register); under 640px two-line rows — and
  a holder whose position did not move reads `0`, where it read `+—`.
- **2026-11-16 — Earnings tab: the read leads, the bar cards fill the row, the
  caveats are a list; a 2×2 grid of cards on phones** (#242, part of #212
  under #185; the owner approved the boards on 16 November, "So far so good").
  The read is the tab's first line, under "The earnings read", in the serif
  (24, 21 on a phone's drawer); under it one line states the next print
  ("Next earnings · No date announced · Est. EPS —", or its date, slot,
  "projected", period and countdown), the same facts the box held. The three
  tiles sit beside the read as raised cards, figures in the mono face. The
  reaction history's heading, order note and Bars · Table toggle are one row,
  the scale sentence in sentence case under it. The four bar cards share the
  row's width as raised cards, each with its period, "reported <date>", the
  verdict as a mark and a word (a triangle up for a beat, down for a miss, a
  level bar for a split or in-line print, nothing without a verdict) with
  "EPS 2.05 vs 1.98 est", the five bars, the windows and the revenue at the
  foot. Where four would not hold five windows — a phone, a narrow drawer —
  the cards are a 2×2 grid read oldest to newest, which **replaces the
  sideways strip that opened scrolled to its right-hand end**: the newest print
  is on screen without a scroll. The bars' figures and window labels are 11px
  at every width, never lifted, so five fit half a phone. The caveats keep their
  words and become a list, one point each, in columns at desk width; the flow
  sits on a raised card and its notes are the same list. The flow's shape, the
  bars' rules, their order and their arrival are unchanged; no motion is added.
- **2026-11-16 — Macro: separate islands, marks in place of chips, readable
  footnotes, a two-line release row on phones** (#241, part of #212 under
  #185; the owner approved the boards on 16 November: "So far so good. I think
  i'm ok with what you have here."). Target range and Next decision are two
  islands in a wrapping row with the median path; the four sources are one
  quiet line under the sentence. "Projections" and "Press conference" are a
  small accent diamond and words, not chips; the diamond replaces the
  meeting list's asterisk and leads the footnote as its legend. The meeting
  list grows with its year instead of clipping it, the next meeting on the
  accent row wash with a 2px accent edge. A release that prints a figure has a
  filled accent dot, a speech a hollow grey one and the secondary ink — speech
  rows had been set in the accent text colour and are not links. On a phone a
  release is two lines (name and actual; time, forecast, previous), so nothing
  scrolls sideways and no column is dropped. Footnotes are a paragraph a point
  at `--text-caption` in the secondary ink. The median path draws the target
  range as a tinted band (`--accent-band`), the curve's comparison is dashed
  grey. The owner had rejected a first draw that took cyan off the charts
  ("this feels too shallow. Only one white color for text.... Why did you
  revert the colors we are having."), so #188's rule is refined, not dropped,
  and edited in place under rule 3: the accent marks what can be pressed and
  a series that has no direction, and never states a verdict or a figure.
- **2026-11-16 — Search: a floating glass panel at the desk, a full-screen
  sheet on a phone** (#248, part of #212 under #185; boards approved 16
  November). At the desk the panel is 680px wide and as tall as its results
  up to its cap — it stretched to the cap whatever it held, so seven results
  left its lower third empty — at radius 18 (`--r-search`), on the raised
  surface at 78% under `blur(24px) saturate(1.4)` with an inner hairline at
  16% ink and a soft shadow (`--search-fill`, `--search-blur`,
  `--search-shadow`), over a scrim with a 3px blur. Without `backdrop-filter`,
  or with reduced transparency, it is `--raised` and opaque, by the tab bar's
  test. The input is 18px with Clear and the Esc hint; a row is the symbol over
  a one-line name, then the price and move, or the type as plain small text
  ("ETF") where the boxed uppercase badge was; 50px rows, the cursor's row the
  accent wash with a 1px accent outline and the Enter hint; group heads in
  sentence case; the footer the three key hints and the count. On a phone it
  is a full-screen sheet with Clear and Cancel, 56px rows, no hints, the count
  under the list. Tab now stays inside the panel and closing returns focus to
  what opened it (`domain/focusTrap.ts`). No motion.
- **2026-11-16 — The option chain: one expiry row, bars for volume and open
  interest, no green or red; quotes first on phones** (#244, part of #212;
  boards approved 16 November: "So far so good. I think i'm ok with what you
  have here."). A first draw coloured calls green and puts red, and the owner
  turned it down: "In options, people can sell calls to be bearish and sell
  puts to be bullish." So the rule for the screen is that colour says how much
  and where the stock is, never which way (rule 5). The bid, which #188 left
  green on both sides, is ink at weight 500 like the ask; greeks and IV are the
  secondary ink. Volume and open interest carry a bar of the accent behind the
  figure, against the largest on screen, growing toward the strike. Strikes
  inside spot ± the expected move are bracketed in the accent, max pain has a
  diamond, and a sentence under the grid says what each mark means. Twenty-four
  chips in three rows became one row with an "N later" menu; the four readings
  are a raised card with the expected move on a track of the listed strikes and
  the open interest split between calls and puts. On a phone the grid is Bid,
  Ask | Strike | Bid, Ask, with a segmented control for Volume and OI or IV and
  Delta on the same strikes, and nothing scrolls sideways but the expiry chips.
- **2026-11-16 — The News tab: the headline first** (#245, under #212; the
  owner approved the boards on 16 November, "I think i'm ok with what you
  have here."). The 148px side column for age and source is gone at every
  width: an item is the headline (a link, 600, `--text-body`, capped at 78ch),
  the summary (secondary ink, 84ch) and one meta line — the source as a link
  with its arrow, the age in the mono face, the section in sentence case as
  plain text; the boxed uppercase tag is removed. Items are separated by a
  rule, and a linked item keeps the row wash on hover. On touch the three
  steps are `--text-lead`, `--text-small` and `--text-label` (17, 15, 14 with
  the drawer's reading lift), one step down each from the lift's 19, 16.5 and
  15, which the board's 16, 14 and 13 is closest to. The headline and the
  source link are 44px tall there (`--target`), met by their own boxes because
  two hit areas this close would split their overlap. The GDELT citation under
  the list is unchanged.
- **2026-11-16 — Phone: a floating tab bar, 44px controls, and the terminal's
  top redrawn** (#209, part of #185; approved with the canvas on 14 November,
  "Ignore the old design rules"). The bottom bar floats on glass, 10px off three
  edges, 64px tall at radius 22, opaque under reduced transparency or without
  `backdrop-filter`, and every view's scroller clears it. The top bar's
  controls, the range chips (seven across, 44px) and the drawer's tabs (46px)
  are drawn at touch size; Signal Read's sentence is 19 on 25; the phone's
  chart is 168px, from 199, to give the height back. Overview gets the next
  report as one line. The condensed bar drops the brackets round the points
  move at every width ("+0.39% +1.39", owner, 15 November). The target check
  now runs at 360 too, and on every route and drawer tab on a phone; the map's
  tiles are exempt, because a tile's area is the name's weight.
- **2026-11-15 — The watchlist rail: 50px rows, and the market under the
  list below 1600** (#204, part of #185; the owner approved putting the
  context under the watchlist on 14 November: "Ignore the old design rules").
  At 248px a five-digit move ran into the remove control and the mini meter
  sat cramped under a 13px symbol; and below 1600 the index funds, the name
  against its sector and the market, and rates were nowhere, so a 1440
  laptop never saw them. Rows are now 50px, the symbol at 14px over the
  meter and the price over the move, pills in the island with the open name
  tinted and barred; the remove control keeps #189's reveal and 44px touch
  box; the column heads went, since stacked figures have no columns. Below
  1600 the rail is one scroller of islands: the list, the right rail's three
  blocks, the movers. RightRail was split into `IndexFundsBlock`,
  `AgainstMarketBlock` and `RatesBlock`, mounted by either column; the index
  funds are drawn price over move so "Russell 2000 fund" fits 248px.
  Supersedes "1280–1599: right rail collapses, and its contents go with it"
  (October 2026), edited in place under Responsive.
- **2026-11-15 — Screener: one query bar with filter tokens, a quiet preset
  row, and 44px rows** (#208, part of #185; the owner approved the canvas on
  14 November). Twenty-two bordered chips in three labelled rows stood between
  the headline and the first result, the applied filters sat on a fourth row
  in small type, rows were 34px with 11.5px figures, and 76% of the text at
  1440 was under 12px. Now one field under the headline holds every filter in
  force as a token — "Market cap ≥ $1T", the column in secondary ink, the
  operator in the accent, the value in the figures' face, a names-unchecked
  count where a filter could not check some, and a remove button — then "Add a
  filter", which opens the builder as before, and at its right a Sector menu
  (the platform's own `select`) and Reset. The tokens render
  `screener.query.filters` and nothing else, so every filter a URL can carry
  is one; the grammar did not change and a malformed link is still a 404.
  Under the field one borderless row of presets, in plain words ("Up more
  than 3%", "RSI under 30"; `presetLabel`), each adding its token, pressed
  while it is in force; on a phone the row scrolls sideways. The column's
  label is "Market cap" in a token, and the Signal values are words
  ("Signal is Bullish"). The headline reads "14 names match your filters."
  with "of 5,310 US common-stock listings" beside it in label type, or the
  universe alone with none; the no-matches panel still names the filter that
  emptied the result, and its token is outlined while it does. The table is
  a table to assistive technology at last (deferred from #190): `table`,
  `row`, `columnheader` with `aria-sort`, `cell`, the symbol a real link; the
  head buttons lost their "— sorted descending" labels. A 40px head in 12px
  words, 44px rows, the symbol at 14px semibold over the name at 12, every
  figure at 13 in the figures' face, the sort arrow #190's. RSI is its value
  and a 34px track from 0 to 100 with 30–70 shaded and a marker at the value
  (`domain/rsiTrack.ts`); no value, no track. Consensus is a plain ink word,
  the Signal #201's mark and word, the watch control 32px, an accent tick or
  a plus. Columns drop at the same widths, in the same order; the footnote is
  one line. Turned down: a chip-styled custom sector menu (the native one is
  the keyboard and the phone's wheel for free).
- **2026-11-15 — Sign-in shows the product working: the tape's sentence and a
  live read** (#207, part of #185; approved with the canvas on 14 November).
  The brand panel described "a terminal that tells you what it thinks" and
  showed nothing it thinks. Now, under the lockup, the Newsreader headline and
  one supporting line, it draws two cards on `--raised`: "Market map · S&P
  500", the map's sentence over `/api/overview` with a breadth bar of names up
  against names down and the two counts; and "Signal Read · <symbol>", the
  tape's largest index weight, its sentence character for character the
  terminal's (`/api/read` now carries `readFor`'s `sentence` and `parts`) with
  the stance in its side's tone and the meter at the new `CARD` scale (36px,
  14px bars, grouped). Each says when it was read. The stats are counts —
  listings searched, `CHECK_COUNT`, names on the map — and one that cannot be
  read is left out; the literal "All" and the sector count went with
  `SECTOR_COUNT`. Pending cards are skeletons; failed ones are not drawn. The
  screen is two islands on the desk, the form first in the DOM and on the right
  from 1024; below 1024 the form leads and the cards follow, kept at 390.
  Fields and the submit are 48px, input type `--text-input` (16), field labels
  sentence case, and a line under the form says everything on the left is open
  without an account. The throttle, the failure wording and the password rule
  are unchanged.
- **2026-11-15 — The quote header gets an anchor** (#202, part of #185;
  approved with the canvas on 14 November). The symbol, price and sentence
  were 23, 32 and 25px within 150px, the eight stats floated mid-row with
  about 480px of empty panel to their right at 1440, and "52W 243 – 359"
  left the reader to place the price. Now: the company's logo (the profile's
  `/api/logo`, so the profile is read for every name opened, not only on
  Overview), the symbol with its exchange, name and industry under it; the
  price at 46px with the move as a pill, percentage first as decided on
  31 October; a four-by-two grid filling the row, Prev close and Volume
  spelled out (Overview's Session block takes the same words), the 52-week
  range a bar placed by `rangePosition` (`domain/weekRange.ts`). The as-of
  line's words, the extended print, its moon and sunrise, and the tick flash
  are unchanged; the print moved under the price at every width so the grid
  keeps the row. Nasdaq's `PSE` is printed NYSE ARCA. The condensed bar is
  untouched and still brackets the points.
- **2026-11-15 — The top bar carries the index funds; search moves right**
  (#203, part of #185; the owner approved the canvas on 14 November: "Ignore
  the old design rules"). At 1440 the bar's right half was empty and the
  market's state was one word, while the four index funds that say how the
  market is doing were drawn only from 1600, in the right rail. From 1280 the
  bar now reads: lockup, the five views, a strip of SPY, QQQ, DIA and IWM
  with their day moves, right-aligned in the remaining width, the session
  word, search, the account. The strip reads the rail's own state, so the two
  cannot disagree, and drops a fund whole from the end when it does not fit.
  Search went from beside the lockup to before the account from 768 up, 190px
  with "Search" and ⌘K (it was 220, 242 from 1600, with "Symbol, option, or
  news…"); the phone's bar is unchanged. Supersedes the desk label "Market
  map": the map is "Map" at every width, as it already was from 768 to 1023.
- **2026-11-15 — The market map: sectors as islands, the industry on hover,
  and no tile label under 11px** (#206, part of #185; the owner approved
  dropping the industry strips on 14 November: "Ignore the old design
  rules"). At 1440, 76% of the map's characters were under 11px: the industry
  strips were 8px type and many were cut ("COMPUTER SOFTWARE: PROGRAMMING DATA
  PROC…"), tile labels went down to 6px, and the map carried `data-small-type`
  to stand outside the type floor. Each sector is now an island — `--raised`,
  radius 8, 6px apart — with its name at 12px semibold and its move beside it
  from 150px across where the whole name still fits; the industry strips are gone and their height went to the
  tiles, while the three nested treemaps stay, so industries still cluster (a
  Vitest case pins it; the board's mock-up laid tiles out by weight alone, a
  shortcut that was not followed). `tileLabel`'s ticker and move floors are
  11px, and a tile under that draws no label but keeps its button and
  accessible name. The hover card is glass (`--glass`, new) and gains the
  name's industry, said to be Nasdaq's, its index weight and its market cap.
  The caption drops the industry count. `data-small-type` is removed from the
  markup and from `check:ui`'s floor. Supersedes the industry header strips
  and the tiles' exemption from the floor.
- **2026-11-15 — The chart draws the evidence: a price tag, the 20-day and
  200-day means, and an earnings marker** (#205, part of #185; the owner
  approved overlays on 14 November: "Ignore the old design rules").
  Supersedes "The chart is a single line, by choice": the sentence said
  "trend is bullish" and the picture could not show why. On `1M` to `5Y` the
  toolbar gains two toggles, "20-day mean" and "200-day mean", each showing
  the figure its board row shows (`sma` over the checks' daily bars; an em
  dash under 20 or 200 sessions), and the line each draws is that mean at
  every session, dashed in `--chart-mean`, the 200-day's dash longer; the
  200-day widens the axis to hold it and reaches across `6M` and `1Y` from the
  `5Y` read. A reported print inside the window is a dashed rule and an 18px
  "E" badge (a 24px press, 44 on touch, reaching down; badges closer than
  that share one), its tip the Earnings check's `printFinding`. The last price
  is a tag on the axis, filled `--up` or `--down` with `--chart-tag-ink`
  (9.8:1 and 5.8:1). The toggles are view choices: `showMean20` (on) and
  `showMean200` (off) in the account's preferences, and in `localStorage`
  signed out. Nothing animates on a toggle. At 390 the toggles take a line
  under the range chips and the plot gives that line's height back (240 to
  199), so the drawer starts where it did. Still no library, candles, volume,
  zoom or drawing tools; `1D` and `5D` unchanged.

- **2026-11-15 — Overview: a profile card, performance drawn against zero, and
  stat tiles** (#197, part of #185; approved with the canvas on 14 November).
  At 1440 the tab was a column of text that stopped at about 750px, then two
  lists whose labels sat 300px from their values, and Performance was seven
  numbers in a column that did not show a year was thirty times today. It is
  three cards now: the profile (48px logo tile, the name in Newsreader at the new
  `--text-profile-name`, CEO / employees / website with their labels above,
  the summary and its credit unchanged); performance as bars on one scale, zero
  placed by the largest fall's share of the span and held 12% from either edge;
  the statistics as tiles, the 52-week bounds carrying their distance from the
  price. Tile labels read in words ("EPS, trailing 12 months", "Beta, 5 years")
  now that a tile has the room. Not animated on arrival. A figure whose read
  failed says "Unavailable" rather than a dash.
- **2026-11-15 — The Signal Board, grouped like the meter, the verdict a mark
  and a word** (#201, part of #185; the owner approved replacing the boxed
  pills on 14 November: "Ignore the old design rules"). The Signals tab was
  four unrelated columns on one plane, nothing tied a row to its bar, and
  eleven boxed upper-case pills read as a wall of badges in which NEUTRAL was
  as loud as BULLISH. The board now lists the checks under Price, Street,
  Positioning and Crowd in meter order, each header saying what it reads
  ("the daily closes", "analysts and the last print", "options, short
  interest, insiders", "Stocktwits") and tallying its rows. Each row opens
  with the check's meter cell at 14×28 (a 10px bar 2px off the line, a 5px
  pill on it, hollow for no data). `SignalPill` became the mark and the
  word, in the screener too: the sides semibold in their text tones, neutral
  in secondary ink at regular weight, no data in label ink, sentence case;
  the box and the capitals went, the 2026-10-23 colour decision stands. A
  failed ownership or earnings read reads "Unavailable" (`Check.failed`),
  counted apart from no data in the tally. The evidence is four cards —
  Fear & greed left the Crowd column for a card of its own, "Market-wide, not
  a check on this name" — beside the board from 1024 and stacked below. At
  390 the figure goes under the verdict so a row keeps its name, finding,
  verdict and figure without scrolling sideways.
- **2026-11-14 — The sentence in parts, a stance scale, and checks that point
  at their bars** (#200, part of #185; approved with the canvas that day). The
  sentence was one string in one weight. `read()` now also returns its parts —
  text, the stance, each named check with the check it names, the basis —
  which join to the sentence exactly, pinned over every case in
  `theRead.test.ts`; no wording changed, and `/api/read` is untouched. The
  stance is italic, in `--verdict-bull-text` or `--verdict-bear-text` by its
  side, ink when it takes none; the basis is in the label ink. A named check
  is a button with a dotted underline: under the pointer or the keyboard's
  focus its bar rises as the hover wave's crest and its finding (the board's
  line) shows in a card under it; a click, Enter or a tap opens the Signals tab
  scrolled to its row and focused (`showSignal`, `checkAnchor`). On the phone
  the names sit above the card's press, so a tap on one opens its row and the
  rest of the card still opens the board. From 768 a 198px scale under the
  sentence has seven ticks, the middle taller, "bearish" and "bullish" at its
  ends and the meridian's ring on the step (`stepFor`); no step, no scale, and
  its row keeps its height so the band is one height pending and settled. On
  the phone the sentence's box is three lines, pending and settled, so the card
  stays 145px at 390 rather than growing 20px as the read lands. The sentence
  keeps its 1.16 line height rather than the canvas's 36 on 28: at 36 the band
  grew another 9 to 12px wherever the sentence holds three lines. Nothing new
  animates.

- **2026-11-14 — The meter's bars in four groups, named under it** (#199,
  part of #185; the owner approved it that day, asked about labels under the
  meter specifically: "Ignore the old design rules"). Eleven unlabelled bars
  were the first thing a newcomer had to decode, and their order already had
  a structure nothing on screen showed. The bars are spaced into Price (trend,
  RSI, MACD, the move vs S&P, the 200-day trend), Street (analysts,
  earnings), Positioning (options, short interest, insiders) and Crowd
  (retail sentiment): 8px between groups where the bars are 4px apart, 7 and
  3 below 768, so the gaps fall after the fifth, seventh and tenth bars at
  every width (`group` in `domain/meterCell.ts`, `CHECK_GROUPS` in
  `domain/checkNames.ts`, both tested; the rail's 86px meter keeps its even
  pitch). PRICE, STREET, POSITIONING and CROWD sit under the bars in the
  small-caps label (11px, the measure's face, 0.08em, label ink), each from
  its group's first bar and CROWD ending at the meter's right edge, and
  `aria-hidden`, since the button's name already reads the counts. They are
  drawn only where all four fit with CROWD 4px clear of POSITIONING, a
  container query on the meter in ems (30em and 19px, so it follows the type
  step): from 1280, where the meter is 384px, and not at 768–1279, where it
  is 324 and the two would run together — the issue expected them from 1024,
  on the board's 340px meter at 0.06em. The row's height is kept whether or
  not the words show, so the band is one height across the query and pending
  or settled: 140px at 1440, from 122; 140 at 1024, from 129.5; the phone
  card has no words and is unchanged. The hover's crest became the nearest
  bar centre, since the bars are no longer evenly spaced. Supersedes, narrowly,
  "there is no row of names under the bars" (October 2026): these are four
  group words, and the eleven check names stay on hover.

- **2026-11-14 — The meter becomes a meridian** (#196, part of #185; the
  owner approved it that day, asked about this change specifically: "Ignore
  the old design rules"). The meter was eleven 6px bars where a bullish bar and
  a bearish one differed only in colour, and at the rail's 5×3 cells that was a
  few pixels of hue. It takes the brand mark's line: a bullish check is a bar
  above a line through the meter's middle, a bearish one a bar below, a
  neutral one a grey pill on it (opaque, `#6F6E6A`, so the line stops at it)
  and no data the same pill hollow (the surface, a 1px outline at 55% ink).
  From 768 the meter is 56px, eleven equal slots 4px apart, 22px bars 2px off
  the line, 6px pills, radius 3 (`--r-bar`), the line 1px at 26% ink
  (`--meter-line`); below 768 it is 40px, 15px bars, 3px apart. The rail's mini
  meter is 86×11 — 6px cells 2px apart, a bar 4.5px above or below the middle,
  a neutral 2px on it, no data a 5×3 outline, no line — in the soft pair, and
  the condensed bar draws the same in the strong pair. One table,
  `domain/meterCell.ts`, gives every meter its places and boxes, tested; the
  Signal Board's verdicts are still pills, which #201 turns into this mark.
  The arrival grows each bar out of the line in its own direction to 1.5× and
  back, and swells each pill about the line to 2× and back, on the same beat,
  order and three-cell crest; 1.5× is the issue's starting peak, kept after
  recording it beside 1.25× (the overshoot barely showed past the growth) and
  1.75× (the crest bar stood well clear of its neighbours), and 2× for a pill because 1.5× of 6px was too small to read as
  part of the wave. The hover wave raises each cell in its own direction (a bar
  to 1.4×, a pill to 2×, `WAVE_RAISE` in `domain/meterWave.ts`); the crest's
  name moved into the half of its slot its check leaves empty, because over a
  raised bullish bar it stood 10px out of the band, and the zone the wave
  listens in reaches 12px above the meter, from 30, because the band now
  leaves 13px there and 30 would have lain over the island above. The loading chop grows
  about the line, symmetric, so no frame implies a direction. The band's foot
  now reserves two lines, because the taller meter makes the button set the
  band's height and a wrapping tally grew it 18px as the read landed; pending,
  mid-arrival and settled are one height at 1440 (122px, from 102) and at 390
  (the card 125 with a two-line sentence). The button's name, each slot's
  title, the beat, the order, the counts, the hover naming and the rule that
  the arrival fires once are unchanged. Supersedes "the wave keeps its floor"
  (2026-10-23) and the 6px-row geometry.

- **2026-11-14 — every control takes a full press (#189, part of #185).**
  Measured on 13 November: 34 of the 56 controls on the terminal at 1440 were
  under 24×24 — the watchlist's remove 11×16, add-symbol 13×13, a signed-out
  account circle of 22×22 with no word on it — and at 390 the range chips were
  36×23 against the 44 this file asked of a phone. The 44px rule now covers
  every width below 1024, not only below 768, and a desk gets WCAG's 24:
  `--target` in `tokens.css` is the number, and the `.target` utility in
  `global.css` gives a control a press larger than it draws, so a row keeps
  its height where only its button needed the room. What grew: the rail's
  movers (a line is 24px tall, from 17), the screener's chips, Macro's year and release toggles, and
  on touch the range bar, the drawer's tab bar at 768–1023, the rail's header
  and the screener's rows and column heads at 768–1023. What did not: the
  avatar, the remove glyph, the add control, the top bar's items, the range
  chips on a desk and the screener's watch buttons, which take a larger press
  than they draw. The remove control is hidden with a mouse until its row is
  pointed at or focused. On a phone the whole Signal Read card opens the
  Signal Board, because the bars alone were 18px with no room round them.
  Signed out, the account control says "Sign in". `check:ui` gained a target
  suite at 1440, 820 and 390 that measures the press, not the box
  (`underTarget()`); a link in a sentence is exempt, and anything else smaller
  carries `data-target-exempt` with its reason beside it.

- **2026-11-14 — A third face for the measurement** (#198, part of the design
  refresh #185; the owner approved a third typeface that day, asked about it
  specifically: "Ignore the old design rules"). "Two faces, and the division
  between them is the point" became three roles: Newsreader the voice,
  Onest the chrome, Geist Mono the measure — every figure but the headline
  price, and the 11px uppercase labels, now tracked 0.08em where they ran
  0.02–0.18em. The board is Foundations, "Type: three roles". Geist Mono is
  0.6em a glyph, measured, against Onest's 0.665em tabular digit, so figures
  got narrower; caps labels got wider, and three widths that hold them grew:
  the option grid's per-column floor 5.25 → 6 of `--text-tag` ("OPEN INT" had
  run 4px past its column in Onest too), the screener's first filter label
  56px (44 on a phone) → 4.9 of `--text-micro` ("FILTERS", and "SECTOR",
  which had been cut on a phone by 11px), and IncomeFlow's estimate of a value
  line 6 → 7.2px a glyph. Macro's release heads ("Forecast") are sentence-case
  words and stayed in Onest. Measured at 390, 820, 1280, 1440 and 1660 over
  the terminal and its six tabs, the screener, Macro, the map and Congress: no
  figure overflows its box except BRK.A's six-figure price in the rail's 62px
  column, which overflowed it in Onest as well and was left rather than widen
  every row for one name. The Fear & Greed score and the Crowd block's mention
  count moved from Newsreader to the measure: big numbers, not the product
  speaking.
- **2026-11-14 — One ladder with an 11px floor at desk width** (#195, part of
  the design refresh #185; the owner approved the canvas that day, "Ignore the
  old design rules"). Measured at 1440 on 13 November, the terminal's median
  text was 11.5px, 27% of its characters under 11px and 65% under 12 across
  twelve sizes, and the screener's 76% under 12; the symbol (23), the price
  (32) and the sentence (25) did not lead. The desk's ladder is now 11 / 12 /
  13 / 14 / 15 for the text and 18 / 28 / 46 / 54 for the display steps (the
  table under Type); the scale stays 1.1 from 1600. The touch lift is
  re-derived as 1px and the reading lift as 3, with nine steps declared again
  below 1024 at their old sizes, so a phone and a tablet are unchanged within a
  pixel — the price stays 34 there. Signal Read's sentence is 24px from 1024 to
  1599 and its box holds three lines where its column is under 29em. Widths
  that hold words are written in terms of the step rather than of the lift; the
  option grid takes its head-sized floor at every width and scrolls sideways
  with the greeks shown; the screener's sector is 124px from 1600. `check:ui`
  gains a desk suite running the 11px floor at 1440 and 1660. Supersedes the
  Type section's sizes and its promise that widths below 1600 were unchanged to
  the pixel.

- **2026-11-14 — Regions become islands on a desk** (#193, part of the design
  refresh #185; the owner approved the canvas that day, "Ignore the old design
  rules"). The app was one flat plane cut by 1px rules — 56 visible border
  edges on the terminal at 1440, 127 on the screener — with the rail, the
  quote, Signal Read, the chart and the drawer on one `--panel` at one weight,
  so nothing led. From 768 up the frame is now `--desk` with `--island-gap`
  (8px) round its edge, and each region is an island on it (`.island` in
  `global.css`): `--panel`, `--r-frame`, the inner hairline `--island-ring`
  (`inset 0 0 0 1px` ink at 0.06) in place of a border, 8px of desk between
  any two. The top bar and the rail are islands; on the terminal the quote,
  Signal Read, the chart (with its range chips) and the drawer are four, and
  the right rail from 1600 is three. The condensing header keeps every
  behaviour: the bar is an island of its own, `--island-gap` above the
  drawer's, and the stuck tab bar is the top of the drawer's island, so the
  bar shows at the same scroll position and a tab chosen while condensed
  opens at its own top. Map, Screener, Macro and Politicians put their header
  in an island (the screener's and Congress's with the filters they make) and
  their body in one or more; Macro's five panels are five. Inside an island a
  group is a card on `--raised` at `--r-tile`, with no border; rules between
  list rows stay. `--header-wash` is retired, and the Signal Read band and
  every view header are plain. Below 768 the gap is 0: the views run edge to
  edge on the panel with a rule under each region, as before, and only cards
  are rounded — Signal Read becomes one. The watchlist is 248px from 1280 up,
  where it was 184 to 1599 and 232 from 1600, so its rows keep the price's
  time at every desk width. A solid hover surface, `--surface-hover`
  (`#232320`), replaces the ink wash on the top bar's views, the condensed
  bar's button, the screener's ghost buttons and replay's transport. Edits the
  "What shipped differently" row for the app frame in place.

- **2026-11-14 — A heat scale every tile label can be read on** (#194, part of
  the #185 refresh; the owner approved replacing the finviz ramp). Measured at
  1440 on 14 November, 58% of the map's characters missed WCAG AA: ink on the
  brightest red tile (`#f63538`) was 2.8:1, and near zero the ramp ran through
  a slate (`#414554`) that a small gain and a small loss shared. `HEAT_SCALE`,
  the 41-step table transcribed from finviz, is now `heatColor`, a function in
  OKLCH: lightness `0.30 + 0.18t`, chroma `0.03 + 0.12t`, hue 158 or 25, `t`
  saturating at ±3%; exactly flat is `oklch(0.27 0.005 100)`, `NaN` is flat and
  an infinity clamps to its own end. The move on a tile drops its 88% ink for
  the full `--ink` the ticker has. The legend samples the same function and
  replay colours through it, so a stored session reads as the live map does.
  The map is now in `check:ui`'s contrast check at every width. Membership,
  weights, sectors and the last-session basis are unchanged; no motion was
  added.

- **2026-11-14 — the chart toolbar reads what the range did.** With nothing
  hovered the toolbar printed the last bar's open, high, low and close, which
  on the session's bar are the quote header's figures one row up (#191, part
  of the #185 refresh). It now reads the range's own summary — "Since Aug 13
  +17.38% +53.06 · High 360.48 · Low 302.05": the move since the window's
  first bar, on `1D` since the previous close ("Since prev close"), then the
  window's high and low. `rangeSummary` in `domain/chart.ts` reads the chart's
  window, baseline and live fold, so the move's colour is the line's; only the
  move is coloured. Hovering the chart shows that bar's date and O/H/L/C,
  dashes for what `5D`'s fifteen-minute closes do not carry. The readout,
  hidden below 768 before, now takes two lines under the chips there: the
  move, then High and Low.

- **2026-11-14 — An ink floor, text tones for gain and loss, and a contrast
  check** (#187, part of the design refresh #185). Measured on 13 November,
  15% of the terminal's characters at 1440 missed WCAG AA, 32% of the
  screener's and 34% of Macro's, and 47% of both at 390. The four faint ink
  steps (55%, 50%, 45%, 42%) are now 65% and 60%, the thirteen literal
  `rgb(var(--ink) / 0.32–0.4)` text colours are `--ink-caption`, and
  placeholders read `--ink-caption` too. `--up-text` `oklch(0.80 0.15 158)`
  and `--down-text` `oklch(0.72 0.17 25)` set every gain and loss figure and
  word; `--up`/`--down` keep every line, bar, fill and wash, and `--ink-mark`
  holds the neutral sparkline, share bar, dots and extended-hours line at the
  old greys, so nothing drawn changed colour. `check:ui` measures contrast
  on the terminal's every tab, the screener, Macro, Politicians and the auth screens at 1440, 820 and 390.
  Rule 3 says the rest.

- **2026-11-14 — the accent stops drawing data (#188, part of #185).** Cyan had
  come to mean "you can press this", "this is the consensus" and "this is a
  series" on one screen, against rule 3. The consensus word (Signals tab and
  screener), the target-average marker, the chatter bars (the still-filling hour
  is a stronger ink, not a colour) and the option chain's delta column are now
  ink; delta is set apart by weight. The accent stays on controls, the selected
  row and chrome — eyebrows, the chain's spot rule and its at-the-money strike.

- **2026-11-10 — the extended print reads as a price, not a footnote.** The
  owner: make the after-hours price more noticeable, "normal color and clear
  with green and red accordingly". The print under the headline now sets its
  price in the body ink and its move in `--up` / `--down` by sign — the
  headline's own `[data-dir]` rule and `direction` — at the same size. The
  moon / sunrise icon stays muted, and a print with no percent shows a dash
  with no colour.

- **2026-11-08 — The top bar's date is gone.** Owner: "Remove the date on top
  right. This date is confusing, especially in the weekend." Outside the
  session the cluster read "Closed · Fri, Nov 7" (two stacked lines below
  1280px), and on a Saturday a reader took a date that was not today for a
  wrong one. The bar now says the session word and its dot on one line at every
  width, and nothing replaces the date. The header's as-of line, the map's
  eyebrow, the movers' tag and the screener's eyebrow keep their own dates.
  Supersedes 2026-11-06, "The market's close is the top bar's at every width".
- **2026-11-07 — the extended session is an icon, not words.** The owner: use
  an icon next to the price or the snapshot time instead of "After hours". The
  header's extended print and its stamp on the as-of line now lead with a
  Phosphor `Moon` after the close and `SunHorizon` before the open, in place
  of the words "After hours" / "Pre-market". It is the label, not decoration:
  each is a `role="img"` carrying the words as its name and hover title, so a
  screen reader still hears "After hours 342.88". 1em, `currentColor` — never
  `--up`/`--down` or the accent — and the icon stays with its time across a
  wrap.

- **2026-11-06 — `5D`'s intraday line joins across sessions.** The owner: the
  gaps between dates are not wanted, `1M` has none, "connect the data points
  normally". The line is now one path and the wash one shape: each session's
  last close runs straight to the next session's first, as `1M` joins its daily
  closes, and the condensed bar's trend line is continuous too. Positions are
  unchanged — a fifth of the width each, no overnight drawn — so the join is a
  short step from the 16:00 close to the next 09:45 close. Dates at each
  session's start stay; the faint rules there were removed too, at the owner's
  request. The five-daily-closes fallback, its note
  and "all five or none" are untouched.

- **2026-11-06 — The market map replays a stored session.** Owner approved
  `design/heatmap-replay.md` with all eight decisions as recommended. A
  Replay button beside the legend opens session chips (the newest six stored,
  the exchange's date) and a transport — play/pause, step, a scrubber of 26
  fifteen-minute frames (14 on an early close), 600 ms each, no speed control;
  the URL carries `session` and `at`. It lands on the last frame, paused, which
  is the map after the close; nothing autoplays or loops. Under Motion it is
  rule 1, a change the reader chose: in replay only a tile's colour eases over
  `--dur-tick` on `--ease`, position never moves, digits snap, and under
  reduced motion the colours snap while play still steps. At 390 the chips
  scroll away with the header and the transport is the one strip pinned
  above the bottom bar.
- **2026-11-06 — The market's close is the top bar's at every width.**
  Owner, on a phone after hours: "Close · Thu, Nov 5" was still under the
  headline, where they expected it beside "After-Hours" in the top right. It
  was there by design — below 1280px the top bar dropped the session word,
  so the header kept the date. Now the top bar's cluster draws the session
  word, and outside the session the market's close, at every width: one line
  from 1280, and below it two right-aligned lines of `--text-micro` in label
  ink, the session word and its dot over the date, "Thu, Nov 5" (the word
  "Close" was dropped the same day: "Closed · Close Thu, Nov 5" said it
  twice), which fit the
  phone bar at 360px beside the lockup's 14px wordmark and the magnifier.
  The header no longer draws the market's close at any width; a name whose
  close is another session's still says so there (owner, 6 November 2026).
- **2026-11-06 — On a phone a view's header scrolls with it.** Owner, on an
  iPhone: the header "just sticks when we scroll" and is "like 1/3 of the
  phone screen". It was: every view drew `ViewHeader` and its filters above a
  scroller of its own, and `AppFrame` clips, so at 390×844 the pinned block
  was ~60% of Congress's view and left the screener a 363px strip of rows
  between it and the pinned pager. Below 768, Congress, the screener, Macro and
  the map are now one scroller each (`ui/ViewScroll.svelte`): the eyebrow, the
  sentence, the filters, the table, and at the end the pager and the
  footnotes. At most one slim strip stays pinned, and only where a column of
  figures needs its labels — the screener's column heads, 28px; Macro's
  release-day rows still stick inside the calendar as they did. The sentence
  is a step smaller there (`--text-read-narrow`, 22px with the touch lift),
  whole and never truncated; the header's padding is tighter; Macro's four
  source credits are one line of the smallest step, naming a source by its
  host alone unless it failed; Congress's "Member" label is visually hidden
  under its placeholder and its four filters keep their two rows. Nothing
  hides on scroll down or returns on scroll up — no new motion. 768 and up is
  unchanged (owner, 6 November 2026).
- **2026-11-06 — The extended print says how current it is, and the grey
  line keeps up with it.** Outside the session the header's pre-market or
  after-hours print now carries its trade's time on the reader's clock and its
  refresh ("After hours 343.32 (−0.53%) · 4:59 PM PST · refreshes every 1
  min"), in the headline stamp's voice; the headline's own stamp still names
  the close. The print flashes as the headline does when an answer moves it.
  The `1D` chart's grey line is re-read every minute in an extended session —
  it was read once per opening and then held — and the header's print is
  folded onto it at its `tradedAt`, so the line ends where the header says
  (owner's request). In the same change the market's last-close date moved
  from under each headline to the top bar ("After-Hours · Close Thu, Nov 5"),
  since outside the session it describes the market rather than the name; a
  name whose close is another session's still says so in its header, and
  below 1280px, where the top bar has no session word, the header keeps the
  date (owner, 6 November 2026; the narrow-width split was undone the same
  day, see above).
- **2026-11-05 — Screener: the whole market, and one price store (approved).**
  `screener-whole-market.md`: every US common stock held in the server's
  memory in two tiers, the 1,023 largest names and funds every 20 seconds and
  the rest every 5 minutes, and every feature reads its price from there. The
  screener searches, sorts, pages and counts all of them on the server, with
  editable filters on any column. Nasdaq becomes the one price source; Cboe
  stays for the chain and IV. Measured in session from the dev address: about
  11,700 Nasdaq requests in 67 minutes with no refusal, and Cboe's quotes a
  fixed ~15 minutes behind Nasdaq's. A rail row outside the fast tier now shows
  its price's time. No price is stored in a database.
- **2026-11-04 — Politicians: the member page.** `/politicians/{bioguide}`,
  from the canvas's member board and its share of the phone and states boards
  (issue #126, phase 5b). A header on the accent wash with the member's
  portrait (Wikimedia Commons, through `/api/politicians/{id}/portrait`, over
  their initials, which stay when there is none), the plain party badge,
  "House · CA-11", the name, one sentence ("Nancy Pelosi disclosed ten trades
  in the last six months, all of them purchases made between … — every one in
  a spouse’s name.") and four tiles: trades, filings, issuers, last traded.
  **The board's "Value as filed" tile is not built**: it was a low–high sum
  of ranges, and the issue's rule is never a midpoint or a total; the
  timeline already draws every filed range where it was traded, which is the
  distribution a tile could only have summarised. Under it, the timeline:
  one bar a trade by date traded, as tall as its band (the amount bar's
  eleven steps), purchases above the line in `--up` and sales below in
  `--down` — the only colour on the page besides the amount bars. Drawn once
  on arrival, the bars growing out of the line swept left to right over
  eight `--stagger` beats, keyed by trade so a refresh replays nothing; none
  of it under reduced motion. The Transactions / Holdings switch: the feed's
  table without its member column (the phone's two lines keep the trade and
  dates), with paper as one line, "N reports filed on paper, not itemised —
  view PDFs"; the holdings are Schedule A as filed — asset (a resolved ticker
  links the terminal), owner (Spouse, Joint, Child, Not stated), the value
  range short, thirteen steps — under a line naming the report and its date
  and saying it is a year behind and later trades are not added. A paper
  annual is "Filed on paper — view PDF". Beside it, most traded (a neutral
  bar, no colour) and the filing list with each PDF. Each half fails apart
  as a notice in the store's words; a malformed or former member's ID is the
  absent state. The feed's member marks and most-active list now draw the
  portrait over the initials too, lazily, a day at the edge.
- **2026-11-01 — Politicians: the feed.** The fifth view, from the design
  canvas's feed and states boards (issue #126, phase 4): a header sentence in
  the other views' voice ("Nine trades disclosed in the House since October
  20, all of them sales — seven by Pete Sessions."), the chamber, party,
  trade and window filters with a member search, and the table — member with
  a plain D/R/I badge and seat, security (a linked ticker opens the terminal;
  an unlinked asset is plain text with no logo and no link), traded, days to
  filing against the 45-day limit (a late one carries a ring and the word),
  trade with the owner as filed ("Not stated" for a blank, never "Self"), and
  the amount as a short range with the form's eleven steps lit green for a
  purchase and red for a sale. No party colours anywhere. Beside it, the most
  active members and the median filing delay. As built, against the boards:
  the window is 14D/30D/90D (six months are kept; the board drew a 1Y); paper
  filings appear nowhere (owner, 1 November); no logos in the Security
  column, because a logo is four upstream reads a symbol and a 90-day feed
  names hundreds; the member's mark is initials, the portrait waiting for the
  member page. Below 768 the table is the phone board's two-line list, its
  header row gone and the mark and amount bar given way — answer 2 under
  "What a dense row does". The Senate is not collected (its site's firewall
  refused us), so the sentence says "in the House" while it is the only
  chamber read, and choosing Senate says so rather than drawing an empty
  table; a House that could not be read is a notice over the table in the
  store's words, the rest of the view standing. The top bar gives the fifth
  view its room below 1280 out of item padding, and below 1024 by dropping
  the refresh countdown as the phone already did. The disclosure under the
  feed quotes 5 U.S.C. § 13107(c). Nothing animates.
- **2026-11-06 — Every time follows the reader's clock.** Owner: "make sure
  all the time in this website follows browser timezone, i'm seeing the chart
  showing ET time". The `1D` axis labels the reader's whole hours where they
  fall in the session (a half-hour zone gets 20:00, not 19:30); the hover
  reads "Oct 16 · 07:35 PDT", the reader's date with the reader's time. The
  macro calendar's release times, which Nasdaq stamps on New York's wall
  clock, are shown on the reader's; the row stays under the release's date,
  with the reader's date in small type beneath a time whose instant is
  already another day (a 10:00 print is 00:00 the next day in Tokyo). The
  fear & greed reading's date is the reader's, not UTC's. Session boundaries,
  bucketing and session dates are untouched — New York's.
- **2026-11-05 — Freshness moves beside the price.** Owner's request: the top
  bar's `DELAYED PX` chip, its refresh countdown and the `HH:MM ET` clock
  "seem to apply to all stocks" when the 20-second cadence is the price
  store's fast tier only. All three are gone; the top bar keeps the session
  dot and the exchange's word for the session. The terminal header has one
  quiet line under the price, in the label ink: "As of 11:32:05 AM PST ·
  refreshes every 20s" (seconds only under a one-minute cadence), "Close · Wed,
  Nov 4" outside the session, the time alone for a name the store does not
  hold yet. Not a countdown, no badge, no "delayed". The clock is the
  browser's — the rail's slow-row time and the stale banner's too — because a
  stamp of when a price was taken is the reader's to read; schedule times stay
  ET. The interval is the server's (`ApiSnapshot.refreshMs`), so a changed
  `PRICE_STORE_*_MS` cannot make the label lie.
- **2026-10-31 — The profile's summary is Wikipedia's.** Owner's choice:
  Nasdaq's company-written blurb was a sentence of promotion for Intel and
  one line for NVIDIA, so the paragraph under the facts is now the first
  paragraph of the company's English Wikipedia article — the one the
  Wikidata entity's own sitelink names, never a title search's guess. It
  keeps the 260-character excerpt and its More. Directly under it, in the
  caption type and colour the Sources line uses, sits "From Wikipedia ·
  CC BY-SA 4.0", each half a link (the article; the licence), because the
  text is licensed and a reader of the paragraph should not have to find
  the attribution two lines further down. Wikipedia also joins the Sources
  line, linked to the article. No article, or a disambiguation page, is no
  paragraph and no line — Nasdaq's blurb does not come back to fill it.
- **2026-10-31 — The `1D` chart shows the extended hours; the move leads with
  its percentage.** With Google Finance's RIVN chart as the reference, the
  owner asked for the after hours on the chart: the session keeps its green or
  red line and wash, and from 16:00 the line carries on to 20:00 in a muted
  grey (`--chart-extended`) with no fill, the axis widening to meet it and
  the dashed previous close running the full width. The pre-market gets the
  same treatment before the open, drawn left of where the session will be,
  and is dropped once the session has a bar, so a day never spans sixteen
  hours on a phone. A day with neither draws exactly as before. Not animated:
  it arrives with the line. In the same round the move reads `+6.20% (+0.71)`
  rather than `+0.71 (+6.20%)`, in the quote header and the condensed bar
  (where the bracket is what gives way below 768). It is drawn for every
  account, under the single tier below.
- **2026-10-31 — One tier: nothing is sold.** The owner: "Just treat everything
  the same tier for now. I don't have a good plan for monetization yet." The
  docs had described "Meridian Pro" as a product with four paid features
  (option chain, screener per-symbol columns, extended-hours prices, chatter
  history); they now say what is true — a single tier, every feature available
  to everyone. The billing code stays, dormant, off while the Stripe keys are
  unset (as in production), and is documented as machinery for if a paid tier is
  ever turned on. A check of the UI with `billable: false` found nothing that
  draws Pro, Upgrade, a lock, a price or a plan: the client never reads
  `features` or `billable`, and the account menu has no billing item. No design
  change was needed. No monetization plan exists; `MONETIZATION.md` is research,
  not a decision.

- **2026-10-31 — `5D` draws intraday sessions, collected as they close.** The
  owner chose to accumulate our own rather than read `charting.nasdaq.com`,
  which answers only to a spoofed nasdaq.com Referer. A run after the close
  keeps each session's fifteen-minute closes from the `1D` read, and `5D` is
  five of them: one fifth of the width each, on its own 09:30–16:00 clock,
  each its own subpath so no line crosses an overnight, a faint rule where
  each session after the first begins and its date at its start. The newest
  session is `1D`'s own bars, and every session ends on its daily close. Short
  of five sessions the chart stays five daily closes and says why in one line
  above the plot, inside the same 220px block — "still being collected", "not
  collected", "does not keep", "could not be read" — never some sessions of one
  and some of the other. Nothing animates on the switch; the condensed bar's
  trend line breaks at the sessions too.
- **2026-10-31 — Quarters in the Earnings bars are separated.** The owner:
  "it's a bit hard to know which bar is for which quarter". The gap between
  cards was 14px against 5px between bars, so twenty bars read as one strip.
  Cards now sit 36px apart with a `--ink-border-faint` hairline down the
  middle of that gap, spanning the bar area only (not the header or the
  labels); the baseline breaks there, and the date and verdict pill share a
  content box with their own five columns. Tokens only, no new colour; the
  arrival animation, the sideways scroll and the opening at the right-hand end
  are unchanged.
- **2026-10-31 — The watchlist opens the terminal.** A watchlist row used to
  only select its name on the map, screener and macro views, and navigated
  only when the reader was already on the terminal. It now always opens
  `/terminal/<SYM>`, by the owner's choice: a new history entry when it
  changes the view, so Back returns to the map or screener, and a replace when
  already on the terminal. Where the rail is an overlay (below 1280, and the
  phone) it closes on the click so the terminal is what the reader sees.

- **2026-10-31 — The avatar opens an account menu.** It used to sign out on
  the click itself, with only its tooltip to say so, and the owner was signed
  out by tapping it to see whose it was. Signed in, it now opens a small menu
  anchored under it — the address signed in, then Sign out — that closes on Escape (focus back on the avatar), on a click
  outside and on choosing an item. It opens without animation, for the reason
  the ⌘K panel's was removed. Signed out it still goes straight to `/signin`.
  No upgrade or billing item: there is one tier and the client has no billing call. Sign out of
  all devices was drafted and dropped: focus lands on the first item, so two
  presses of Enter would have ended every session.
- **2026-10-31 — Google and SSO sign-in buttons removed.** The owner reversed
  the earlier call to draw them disabled. "Continue with Google", "Single
  sign-on", the "or" divider above them and the note under them are gone from
  `/signin` and `/signup`; the form now ends on the submit button and the link
  to the other screen. Both providers would need a registered third-party
  client, and a disabled control is still a control that does nothing.
- **2026-10-31 — The Alert button and the bell removed.** The owner declined
  the alerts design for its cost to scale (see `design/alerts.md`). The quote
  header's `Alert` button and the top bar's bell were the two controls that
  went nowhere, and both came out with it: the header's action slot and the
  spacer that pushed the button right, and the bell's icon, styles and its
  phone-width rule. Nothing took their place.
- **2026-10-31 — Alerts and the bell, declined.** The owner declined
  `alerts.md` before anything was built, because alerts are the one feature
  whose cost grows with users. Email runs from about $170 a month at 10k
  accounts to $1,150 at 100k. The free Nasdaq feed stops supporting
  one-minute checks at around 1.5k–2k accounts, and a licensed feed costs
  $1,750–4,500 a month. The scaled Google Cloud architecture adds about
  $140–375. The doc is kept as a record, with what would reopen it. The
  `Alert` button and the bell are unchanged and still go nowhere; whether to
  remove them is a separate call.
- **2026-10-30 — Alerts by email too, and how they scale (later declined).**
  The owner chose "email + push": on an iPhone Web Push needs Add to Home
  Screen, so email is the one channel that reaches every phone. In
  `alerts.md` the bell stays the record and both channels point to it. The
  bell's footer and the account sheet gain an email line whose every state is
  a sentence ("Confirm your address", "Stopped: the address bounced"), and
  nothing is drawn as a toggle that cannot work. The popover gains "Email
  me · Notify this device". The mail is the inbox row with the same
  provenance line: plain text, no images, no tracking. A new Scaling section
  answers the worry about polling. Nasdaq load is capped by distinct symbols
  and then trades freshness, with a licensed feed as the upgrade path. Email
  is the one cost that grows with accounts. A staged Google Cloud
  architecture (Memorystore, Cloud Run behind one NAT address, Pub/Sub,
  Eventarc, Cloud Tasks) is priced at about $140 a month before email at 10k
  accounts. v1 carries three seams, so moving there swaps implementations
  rather than rules.
- **2026-10-29 — Alerts and the bell, designed (later declined, not built).**
  `alerts.md`. The Alert button opens a popover on the open name (a bottom
  sheet below 768) with the price it will be sided against stated first; the
  bell opens an inbox and a manage list; on a phone the avatar carries both,
  in an account sheet that also holds Sign out. Every fire states the quote's
  own time, the feed and "delayed", and a span the evaluator could not read is
  shown as a gap in the upstream's words, never as "nothing happened". No
  motion: the popover, the panel and the badge appear without transition, as
  the ⌘K panel does since its rise was removed. The owner's ten open decisions
  are the doc's last section.
- **2026-10-29 — A crowded Flow label moves before the flow turns down.**
  The owner, on GOOG: the Flow chart read top to bottom on a wide screen.
  Alphabet's two segment columns narrow the statement's gaps, and one pair of
  labels — Cost of revenue beside its bar, Operating expenses under its own —
  met in the 166px between the gross and operating columns, which marked the
  whole layout crowded and sent it down. Two moves are now tried before that
  verdict, in order, each re-measured against every label and bar. A terminal
  label (one beside the end of its bar) may sit anywhere along its own bar:
  the top first, as before, then a line lower at a time down to the bar's
  foot, taking the first place that meets nothing. If anything still meets, a
  label whose one-line name is its widest line takes the name on two lines
  ("Operating / expenses*"), provided that stays inside the box, and the
  terminals slide again. GOOG is across at 900 and 1100; a phone still goes
  down, and a real overlap still sends the flow down. Live, at 700 · 900 ·
  1100 before → after: GOOG down·down·down → down·across·across; AAPL
  down·across·across → across at all three; MSFT down·down·across → across at
  all three; AMZN and META unchanged (down·across·across, down·down·across).
- **2026-10-29 — The News tab draws GDELT coverage beside Nasdaq's wire.**
  The owner chose a scheduled collection over live lookups (GDELT's search
  allows a request every five seconds per address) and approved
  `design/gdelt-news.md` before it was built. On screen it is deliberately
  nothing new: a GDELT headline is the same row as a Nasdaq one, the
  publisher's domain as its source (`cnbc.com ↗`), no summary because
  only the headline is ours to show, interleaved newest first. GDELT's terms
  ask for a citation and a link wherever its data is used; the tab carries it
  **once, under the list**, in caption type, and only when a GDELT row is
  drawn — a per-row badge was considered and turned down, because it would
  rank the rows by who indexed them, which a reader does not ask. Both tiers
  are drawn (the owner: an article that mentions a company is its news), and
  a failed half is not announced, also the owner's call. Drawn at 390 with the
  row's stacked layout; the citation wraps.
- **2026-10-28 — The Flow view reads left to right to its bottom line, and
  costs turn red (owner's choice, October 2026).** The owner, on RIVN: the
  flow stopped at operating expenses, the operating loss came in as a dashed
  inflow from the left, nothing flowed on to pre-tax or net, and the net loss
  was a sentence under the chart — a reader could not follow it left to right
  or find the bottom line. Now every flow ends in its last column on **Net
  profit** in green or **Net loss** in red, labelled with its figure and
  margin, in the same place either way, and the columns are the statement's
  order with no ribbon running back. A loss is a solid red node that flows on:
  Operating loss → Pre-tax loss → Net loss. The question was how a loss
  connects to the costs that caused it while every node still balances. As an
  inflow into the costs it sits upstream of them, so carrying it on draws the
  same $836M twice, once paying the costs and once carried forward. So a
  cost nothing covered keeps its full bar; ribbons fill what was covered, the
  rest is outlined in red at the end nearest the loss, and the red node beside
  it in the same column is exactly that much plus any loss carried in. RIVN:
  gross profit ($179M) flows into operating expenses ($1.0B), the uncovered
  $836M is outlined and is the operating loss above it, which flows to the net
  loss ($833M) with the $1M tax benefit branching off. A year earlier, revenue
  covers part of cost of revenue and the $206M gross loss carries on, growing
  by the wholly uncovered operating expenses to a $1.1B operating loss. Costs
  that come on top of a loss make it larger; income that offsets one branches
  off it; income larger than a loss cancels it, the cancelling part outlined.
  **Colour:** costs (cost of revenue, R&D, SG&A, other operating costs,
  non-operating costs, tax) went from ink to a muted red, the loss red at
  lower alpha (`--flow-cost`, `--flow-node-cost`), so spending reads as money
  leaving and a loss still stands out from it; the loss ribbons are
  `--flow-lost`. "Non-operating loss" is now "Non-operating costs", so the
  word loss is only ever on a red node. Profitable flows are drawn exactly as
  before apart from the cost colour: META, AAPL, JPM and every segment
  fixture lay out node for node and ribbon for ribbon as they did. **At 390**
  the same graph runs top to bottom with the red chain down the left edge,
  where the kept stem runs, ending on the net loss's row.
- **2026-10-28 — The Flow view shows profit and loss in green and red (owner's
  decision, October 2026: green and red are no longer reserved for price; they
  mean gain and loss, first used by the Flow view's profit and loss).** The
  owner first asked for red and blue, then for the point to be profit and loss
  shown clearly. Rule 5's reservation is removed rather than excepted.
  Green marks gross, operating, pre-tax and net profit, nodes and ribbons, when
  positive; red marks a gross, operating, pre-tax or net loss, which stays a
  shortfall drawn as an outline with nearly no fill. Revenue and its segments
  keep the accent, and costs stay ink, because the two colours that carry the
  answer should be the only two that are not chrome. Three palettes were drawn
  on META, RIVN, RIVN a year earlier and JPM: the price tokens themselves at
  ribbon alpha; the muted verdict pair; and a pair of the flow's own with the
  costs in a cool slate. The price tokens shipped: one green and one red for
  gain and loss across the product. Only token values changed
  (`--flow-profit` and `--flow-loss`); roles and labels are as they were. The
  earlier red-and-blue palette was drawn and not shipped.
- **2026-10-28 — The income statement gets its own section.** The owner's
  call: the flow was a third button on the Earnings tab's toggle (Bars ·
  Table · Flow), so a reader had to know it was there and click for it, and a
  name with no reported prints — a fund, a fresh IPO — drew no toggle and could
  not reach it at all. The toggle is Bars · Table again, and the tab is two
  sections stacked and both drawn on opening it: the reaction history with its
  controls, then **Income statement · latest filed quarter**, "From the SEC",
  under the same label-and-sub header row the history uses, the rule between
  them the header's own. History first, because the tab's question is how the
  print was received and the statement is what was printed. Each section loads,
  fails into its own error panel and states its absence on its own: SPY,
  which has neither prints nor a 10‑Q, reads as two short stated absences
  rather than a blank tab. The statement is still read only while the tab is
  open. At 390 the sections stack in the tab's one scroller, and `check:ui`'s
  phone pass checks the section where it stands instead of clicking for it.
- **2026-10-28 — The Flow view stops drawing itself.** The ribbons used to
  open along the flow on arrival, column by column on `--stagger`. The owner
  did not think it looked good, so the animation, its keyframes and its
  reduced-motion override are gone, and with them the `{#key}` on symbol and
  filed period, which existed only to make the draw run once. The flow is
  simply there when it loads, as the bars and labels always were. Rule 2 now
  names the conviction meter, the dial, the map's sector blocks and the
  earnings reaction bars. The entries below that describe the draw are kept as
  history.
- **2026-10-28 — The Flow view gets its segments.** Phase 2 of the
  earnings-flow research: revenue by segment is a column to the left of
  Revenue, and operating income by segment a callout on Operating profit —
  META's Advertising and Other flow into Family of Apps, which joins Reality
  Labs into Revenue, and Operating profit reads "Family of Apps $17.1B ·
  Reality Labs −$4.1B". Every segment node carries its share of revenue and
  its Y/Y. The rule is the owner's, in order: the reported segments when they
  sum to revenue within half a percent; products nested only where the filing
  nests them; for a filer whose segments are only regions, the product split
  instead (AAPL: iPhone, Mac, iPad, Wearables, Services — "By product · Apple
  reports its segments by region"), with the regions' operating income kept in
  the callout; otherwise no column and a sentence saying why, never an "Other".
  The callout is figures, not ribbons, because a filer allocates costs to its
  segments in its own way and drawing them would split every cost node by an
  allocation the view cannot see. **Colour and motion are unchanged**: the
  segments are revenue sources, so they take the accent like any source, and
  they draw on arrival with the rest of the flow, keyed by member so a refresh
  replays nothing. **On the desk** the segment columns are spaced to their own
  labels rather than taking an even share, so the statement's columns keep the
  room they had. A segment's long name, and a long callout line, takes two
  lines. A terminal label that would collide when centred on its tall bar sits
  at the bar's top instead. All seven names checked fit across at 1100px.
  **At 390** the segments do not get a column: they fold into the list under
  the chart, indented under Revenue, with nested products indented again and
  each segment's operating income under Operating profit — the same fold the
  operating-cost breakdown already used.
- **2026-10-28 — The Earnings tab gets a Flow view.** A third view beside
  Bars and Table: the latest filed quarter's income statement drawn as a
  left-to-right flow from revenue, through the costs, to net profit, in plain
  SVG from SEC EDGAR's `companyfacts` (research: the earnings-flow report and
  its prototype). Every node carries its value, its margin or share of
  revenue, and its change against the same quarter a year earlier. The shape
  follows what each filer tags — gross profit only over a filed cost of
  revenue (computed and asterisked where it is not filed, the owner's
  default), S&M and G&A only when both are filed and SG&A otherwise, never
  split by estimate, an unnamed "Other operating costs" for what the named
  lines leave, a bank's own shape, a tax benefit as an inflow — and a
  statement whose lines do not add up draws nothing and says why. Losses are
  shortfalls: an operating loss enters as a dashed inflow beside the costs it
  did not cover and the net loss is stated in text; a gross loss sends revenue
  wholly into cost of revenue. **Colour stays inside rule 5** (the owner's
  default over the research's green/red comparison): kept versus spent is
  position — what remains along the top, costs peeling downward — with ink at
  three weights and the accent only where revenue comes from; a shortfall is
  an outline, not a fill. **Motion:** the ribbons draw along the flow once, on
  arrival, column by column on `--stagger`, keyed by symbol and filed period
  so a refresh or a resize replays nothing; under reduced motion they are
  simply there. **At 390** the prototype's top-down drafts collided, so the
  phone got its own pass: top to bottom, the kept stem down the left edge,
  every label beside its bar in its own row's band with long names on two
  lines, rows spaced so a ribbon turns below the labels rather than through
  them, the joining source (non-operating income) placed beside the kept node
  so its ribbon never sweeps across a cost's label, and the opex breakdown,
  margins and Y/Y folded into a list under the chart. The caption names the
  filing and, when the print is newer than the filing, says the view is a
  quarter behind it.
- **2026-10-28 — The header condenses; the drawer gets the screen.** The
  drawer's panel was what the quote, the read, the chips and the 220px chart
  left over — 291px at 1440×780 — and Signals' eleven rows scrolled inside it.
  The owner chose option D from the canvas (issue #96) over a draggable
  divider (a chore on every name), the chart beside the drawer (a second
  layout below ~1280) and a chart height per tab (the header behaving
  differently per tab). The column is one scroller at every width, the
  drawer takes its content's height with a floor of the column less 44px, and
  past the chart the quote, read and chart fold into a 44px sticky bar with
  the tab bar under it: 659px of panel at 1440×780, all eleven Signals rows
  in view, every tab able to condense, a tab switch keeping the reader at the
  tab bar. The tabs' own vertical scrolling goes, as it already had below 768.
  The 200px floor and the short-viewport rule of 2026-10-22 are folded into
  the one floor. Motion was the open question: Snap (rule 1 as written) or
  Slide; the owner chose Slide, recorded under Motion as an exception.
- **2026-10-28 — The meter's hover becomes a wave.** The owner asked that the
  meter answer a pointer near it, not only one on a 6px bar, that the raise
  track the pointer's height, and that the bars beside the raised one rise
  too, like the arrival wave. The meter now listens in a zone 26px above and
  below its bars (from 768 up, band padding beside the sentence; below 768,
  6px up to the gap under the sentence and 10px down to the band's edge). The
  bar in the pointer's column is the crest and its neighbours take a half and
  a quarter of its extra height — the swell's three-bar crest with a shoulder
  each side; the whole wave stands as high as the pointer is near, from full
  level with the bars to flat at the zone's edge, linearly; and every bar
  eases on `--dur-hover`, so the crest follows the pointer across. The name
  shows for the crest once the wave is at half height and rides the bar up.
  The arithmetic is `domain/meterWave.ts`, tested; the component writes a
  `--lift` per slot from a `pointermove` handler, once a frame, with the
  geometry measured once per visit. Unchanged: nothing while pending, no bar
  rises before its own swell ends, 2× and no label below 768, touch does
  nothing, the click still opens the Signal Board, reduced motion keeps the
  wave unanimated, and the rail's meters do not hover. In the same round the
  owner had the meter's hover wash removed: the band's background no longer
  greys behind the meter under a pointer, since the rising bars and the
  pointer cursor are the affordance; the keyboard focus ring is unchanged.
- **2026-10-28 — The signal board stops fading in, the evidence goes loud,
  the movers link loses its underline.** Three owner calls. The board's
  verdicts no longer land row by row on the meter's beat when the Signals tab
  opens: they appear at once, because the arrival replayed on every opening
  of the tab and read as a delay; the meter's wave still shows the answer
  landing. The Signals tab's evidence (the Stocktwits split, the analysts' bar
  and counts) moves to the strong verdict pair, the price colours' values,
  leaving the rail's mini-meter as the only soft surface. And the rail's
  "S&P 500 movers →" heading drops the browser's link underline, which no
  reset removed, as every other link in the shell already does.
- **2026-10-23 — The band's loading meter chops like rough water.** The owner
  asked for the main meter's loading bars to move in height too, at random
  frequencies and magnitudes, "like choppy waves on the surface of rough
  water", with the rail's mini-meter left as it was. Four versions were
  recorded against the live app with the band held pending: a calm swell
  rolling across the row, an independent chop, rare whitecap spikes, and a
  rough surface with one swell under every bar's own chop. The owner chose
  the chop, as is. Each bar of the band's meter (`Skeleton` `variant="chop"`)
  now keeps its blink and also rises and falls on two swells that multiply,
  one on its blink period and one on a new non-harmonic table, with a
  per-bar amplitude (`--dur-chop-*`, `--amp-chop-*` in `tokens.css`): fixed,
  not generated, and every bar independent, since a travelling wave would
  claim an order the checks are not read in. Transform only from the bar's
  floor, and never above the arrival swell's peak, 4× and 2× below 768, so
  the band does not change height. Unchanged: the greys, the arrival wave at
  the handoff, the hover raise once a bar has landed, the rail's blink, and a
  still, flat bar under reduced motion.
- **2026-10-23 — The meter names the bar under the pointer.** The owner asked
  that hovering the band's meter raise the bar under the cursor and show what
  it is — "MACD", "Analysts", "RSI". With a mouse, the hovered bar now scales
  to 3× (18px from a 6px row, under the swell's 4× peak) from its floor and
  its `checkNames.ts` label sits 3px above it, centred, or aligned to the
  outer edge at the meter's two ends so neither hangs off the band; measured
  from 800 to 2560 the label stays inside the band's padding, beside the
  sentence rather than over it. A bar rises only after its own swell has
  ended (`animationend`): raising it under a running swell would have either
  snapped on at the swell's last frame or multiplied with it into a 72px
  tower. Touch is unchanged; nothing hovers while pending; below 768 the raise
  is 2× with no label; reduced motion keeps both, unanimated. The label is
  `aria-hidden` and the slot keeps its native title. The rail's mini-meters
  are unchanged.
- **2026-10-23 — The main meter and the pills go back to red and green.** The
  owner reversed part of the verdict-palette choice below: the read band's
  main meter and tally, and the bullish / bearish pills, return to the price
  colours' values. The rail's mini-meter and the Signals tab's evidence keep
  the softer pair. Done with a second token pair, `--verdict-bull-strong` /
  `--verdict-bear-strong` (= `--up` / `--down`), so components still say
  "verdict". The pill is one component, so the screener's pills change with
  the board's. Neutral and absent unchanged. The owner's call.
- **2026-10-23 — The meters blink like a busy machine.** The owner found the
  scan "not quite" it: they pictured each bar blinking on its own time and
  frequency, "like a loading robot". The pending bars (`Skeleton`
  `variant="scan"`, both meters) no longer carry one blink across the meter
  on `--stagger-wave`; each blinks on its own period from its own offset, out
  of a fixed eleven-row table in `tokens.css` — periods 730–1870ms, mutually
  non-harmonic and arranged so neighbours differ, offsets under 0.7s and
  shuffled against position — so the row flickers without ever sweeping or
  lighting in lock-step. The left-to-right scan had also claimed an order the
  checks are not read in; they are eleven independent reads. A blink is a
  quick step up, held, a quick step down, lit for about a tenth of its period,
  then rest. Unchanged: the scan's two greys, below the neutral fill; the
  settled cell's box, so the read lands with no shift; the arrival wave on
  `--stagger-wave` at the handoff; one blinking row at a time on the rail; and
  a still grey bar under reduced motion. `--dur-scan` is gone with the scan.
- **2026-10-23 — Verdicts get their own colours.** The owner found the signal
  surfaces "too much red and green": the band's meter, the board's pills and
  every rail row's mini-meter wore `--up`/`--down` beside price changes in the
  same two colours. Verdicts now take `--verdict-bull` / `--verdict-bear` /
  `--verdict-neutral` / `--verdict-absent`, and `--up`/`--down` are price-only
  again (rule 3). Three palettes were drawn for the owner, switched by the two
  hue tokens alone — **A**, muted green and red; **B**, blue against amber;
  **C**, green and red stepped in lightness so the pair parts without hue —
  with screenshots in `proposals/verdict-palette/`. **The owner chose A**: the
  board keeps the meaning it always had, at well under the volume of the price
  colours beside it. B and C are recorded there as the alternatives
  considered. Moved with the meter and pills: the Stocktwits split and the
  analysts' bar and counts. Kept as they were: every price, the Ownership
  tab's share changes (the owner's call of 2026-10-22, a trade being a
  position on the price), earnings beat/miss, fear & greed, and the
  screener's consensus column.
- **2026-10-23 — The meters scan while they load.** The owner wanted the
  loading meters to blink in greys, bar by bar. Both meters' pending bars are
  now a **scan** (`Skeleton` `variant="scan"`): each blinks from
  `--ink-rule-faint` up to `--ink-border-soft` and back over four beats of
  `--stagger-wave`, a beat after the bar to its left, and the pass repeats
  every eighteen beats (`--dur-scan`, 1.62s) — the same beat and crest width
  as the arrival wave, so the scan reads as that wave's rehearsal rather than
  a second idea. Linear, as loops are. The greys stop short of the neutral
  fill (`--ink-border`), so the scan never looks like a reading. Colour only:
  the band's bars stay 6px at a 2px radius and the rail's cells 5 × 3px, so
  the read lands with no shift. **On the rail only the row on the wire
  scans**; the rows queued behind it show the scan's resting grey, still. The
  rail reads one row at a time, so on a cold list most pending rows are
  waiting, and scanning all of them was a block of blinking down the rail for
  as long as the list took to fill; one scan moving down the list instead
  says which row is being read. `signalReads.reading()` is the pure read
  that tells the two apart. Under reduced motion every bar is the still grey.
  The Motion section records why this loop is allowed and what bounds it.
- **2026-10-23 — The wave keeps its floor** (superseded 2026-11-14, #196: the
  bars grow out of the meter's line now, not from a floor). The swell grew each cell 9px up and 9px down, because `transform-origin` was `left center`; it is now `left bottom`, so bars rise from a fixed floor like a chart's, 18px at the peak, and below 768 the peak is 2× so it stops short of the sentence.

- **2026-10-23 — Wave v2, a smaller rail meter, no range dot.** The owner
  found the meter's wave abrupt and small. **The wave** now has its own beat,
  `--stagger-wave` at 90ms, rather than `--stagger`, which the map, the median
  path and the earnings strip keep at 50ms. Each cell's swell lasts four beats
  (`--dur-wave`, written as `calc` of the beat so the ratio cannot drift) and
  rises and falls on a sine (`--ease-wave`), peaking at 4× (24px). Four beats
  is what makes the crest three bars wide: when one cell peaks its neighbours
  are a quarter of a swell from theirs, at half the extra height, and the
  next pair is flat — measured 15 · 24 · 15px. Three beats would leave the
  neighbours at a quarter; the old swell peaked at 45% on `--ease` and read
  as a spike. End to end 1.26s, from 0.78s. The fill (`transform`) and the
  swell (`scale`) are separate animations so each has its own curve. The
  signal board moves to the same beat and still does not swell. **The rail
  meter** is a fixed glyph, eleven 5 × 3px cells with 2px gaps, 75px, left
  under the symbol, instead of stretching across the row. **The 52-week
  line and its dot are gone** from both rail rows, with `rangeMarker`: only
  the open name has its company record in the browser, so every other row
  drew an empty line.

- **2026-10-22 — Signals down the watchlist.** Every watchlist row draws its
  name's read as an eleven-cell meter under the 52-week track, so a reader can
  scan the whole list's signals without opening each name. The cells are the
  band's, in the band's order and fills — `--up` bullish, `--down` bearish, a
  filled neutral, an outline where a check has no input — with no labels: the
  row is a scan, and its hover title and accessible name say the tally in the
  band's words ("NVDA signals: 7 bullish, 2 bearish, 2 neutral", and "no
  data" counted when there is some). No stance text: at 184px a phrase would
  push the figures off the row. **Same answer as the band, by construction:**
  one function, `readFor`, builds both, and the open name's row draws the
  band's own read once its inputs are in. **Loading** is an eleven-cell
  skeleton, never a neutral meter. A read that failed or a name nobody knows
  leaves the line empty rather than eleven outlines, which would claim every
  check was asked and found nothing. Rows are asked one at a time in list order,
  the open name first, and the rail holds while the open name's own reads are
  out. So a long list fills top-down over about two seconds a cold row,
  and instantly once the server holds the names. **Not animated on arrival**,
  unlike the band's meter: twenty rows landing one after another would be
  half a minute of motion in the corner of the eye, which rule 2 does not
  cover — the band's wave is the answer the reader is waiting for; a rail row
  is not. A verdict that flips under a drawn cell crosses over in colour, as
  a band cell does, and not under reduced motion. Drawn the same at every
  width; at 390 the rail is the Watchlist overlay at 88% of the screen and the
  eleven cells fit with room to spare.

- **2026-10-22 — Signal Read.** The band's eyebrow was "The read", which
  sounded editorial — a columnist's take — where "Signal Read" says what the
  product does: it reads the signals. Code names (`read()`, `theRead.ts`,
  `TheRead.svelte`) stay. The meter's link was two texts, "See what each check
  found →" with the bars named and "See what the meter means →" without, and is
  now one, **"Signal Board →"**, at every width; the drawer's tab stays
  **Signals**, by the owner's decision. The meter's cells now arrive as a
  **wave**: each swells to 2.5× its height as it fills and settles back, the
  swell running left to right on `--stagger` (`--dur-wave`, 280ms a cell,
  780ms for eleven). Transform only, so the band's height is identical before,
  during and after; on arrival only, never on a quote poll; none under reduced
  motion. The signal board keeps the beat and does not swell.

- **2026-10-22 — Eleven checks.** The owner approved four more checks, each
  reading evidence the read did not use and data the terminal already loads
  for every symbol, so none costs an upstream request: **Long trend · MA200**
  (the last close against its 200-day mean — the one more technical, because
  it can disagree with the 20-day), **Earnings** (the newest print's EPS
  surprise and the first session's move after it, bullish only when both
  agree; the surprise alone until that session has traded; absent past 120
  days), **Short interest** (finviz's: bearish at a tenth of the float, or a twentieth
  up a fifth in a report; bullish on a fifth covered from under a tenth;
  absent for a fund, where short interest is hedging) and **Insider activity**
  (distinct insiders buying and selling on the open market over 90 days, from
  the Form 4 rows rather than the counters, and saying so when the rows run
  out first). Order on the meter: the price series, then the street, then
  positioning and flows, then the crowd. **The stance scales** with the
  checks that answered above seven, keeping the shares the steps were tuned
  at — strong at 3/7 of the answered checks, lean at 2/7 — so a fully
  answered seven reads exactly as before, and eleven needs a net of five for
  "strongly" where three used to do. A failed ownership or earnings read
  says so on its row and is never drawn as no filings or no prints. **The
  meter's labels** go under the bars only where eleven fit at the step the
  meter already uses, decided by a container query on the meter; the row goes
  whole or not at all, and without it the link reads "See what the meter
  means →". The meter widens for them only where the band also keeps 38em of
  sentence, the width the longest possible sentence needs for two lines — about
  1513–1599 and 2195 up. At 1440, 1024, 820 and 390 the bars are unnamed. The
  longer sentences cost the phone card a line more often: three lines for 19
  of 20 names at 390, from 11.

- **2026-10-22 — Ownership in colour.** The owner reversed the tab's untoned
  rule: both registers read as one grey column, and the selling could not be
  seen without reading every label. A bought or added figure is now `--up` and a
  sold or trimmed one `--down` — the insider row's Shares (open-market buy; open
  market and scheduled sells), the 3M buys and sells counters when above zero,
  the 12M bought and sold figures, the institutional Change by sign, the Net
  change tile, and the Increased/New and Decreased/Sold out share figures. The
  change bar's fill takes the same colours in place of the accent, on the same
  side of the centre rule. The % beside Change stays ink, so a row carries one
  toned figure and the bar, and on a phone, where the bar is hidden, one.
  Grants, transfers, labels, Price and Held after are untoned, and nothing
  gained a background: cyan's dot, label and wash on an open-market row are
  unchanged and still the only thing saying "a decision".
  Rules 3 and 5 say why. `tradeDirection` and `changeDirection` in
  `domain/ownership.ts` decide the tones, with tests. `--down` went from
  `oklch(0.65 0.2 25)` to `oklch(0.66 0.2 25)` app-wide, so red text clears AA
  4.5:1 on an open-market row's cyan wash, where it had measured 4.38:1.

- **2026-10-22 — Short screens.** On a phone held sideways the drawer was
  unreachable. From 768 up it took what the quote, the read and a fixed 220px
  chart left over, and at 844×390 that was one pixel, in a column that did not
  scroll. A tab click made it worse: the browser scrolled the clipping frame
  to show the button and took the top bar off the screen. The terminal's column
  now scrolls at every width. The drawer has a 200px floor from 768 up, which
  holds Key statistics whole at every type tier, and below 500px of height the
  floor is the whole column. Panel reach went from 0 to 312px at 844×390, 0 to
  352 at 932×430, 20 to 168 at 820×600, 102 to 168 at 1024×600 and 152 to 168
  at 1280×650. 1440×700, 1660×700 and 1920×700 already cleared the floor and
  did not change. `check:ui` gained a short-viewport suite at 844×390 and
  1024×600: per tab, the panel can be scrolled to at 160px or more and no
  clipped box has been scrolled. It fails on the previous `main`. 1280×800,
  1440×900, 1660×1010 and 1920×1080 are unchanged to the pixel by element box
  and computed size. Their screenshots differ only by the same top-bar
  antialiasing that `main` shows against itself.

- **2026-10-22 — The wordmark is back.** The owner overruled the mark-only top
  bar that Phone type and Tablet type had shipped below 1024: on a phone the
  site was named nowhere on screen. The wordmark is drawn at every width at
  14px. Below 1024 the status chip says its state in one word (`DELAYED`,
  `LIVE`, `NO FEED`, `WAITING`; the full label stays in its accessible name),
  the bar's gap went from 12px to 8px, the status cluster's from 10px to 8px,
  and the chip lost a pixel of padding a side. Below 768 the refresh countdown is no longer drawn, because that was
  still 17px short at 360. With the chip at its widest word the bar now has 8px
  spare at 360 and 14px at 768, where it had run 59px and 23px past the edge
  with the wordmark forced back in. `check:ui` checks the wordmark and the
  right edge at 360, 390 and 820, with every chip word forced in turn. 1024
  and up: unchanged to the pixel by element box and screenshot at 1024, 1440
  and 1660, compared against the previous build on replayed answers.

- **2026-10-22 — Reading first.** The owner's call for small screens: the
  drawer's content is what a phone is read for, so the room and the type go
  there. Below 768 The read is a compact card — eyebrow, a two-line sentence
  at body size, the seven named bars — at 109px from 206 (226 at 360), which
  moved the drawer's tabs from y=635 to 538 at 390×844 and from 655 to 538 at
  360×780, and the lines of Overview fully visible above the bottom bar on
  first load from 3 to 6 and from 0 to 4 (News 5 to 8 and 0 to 6). Below 1024 the drawer's panels take a reading lift, 2px over the
  base, scoped by `[data-reading]`; the chrome keeps the base lift. Found and
  fixed in the panels it resized: the option grid's "Open int" and "Volume"
  heads touched with the greeks shown (0px at 390 and 820), so its floor below
  1024 now also holds every column at its widest head plus 8px; and the
  Earnings "Nov 02" broke over two lines everywhere but 768–1023, so the rule
  that stopped it there applies at every width. `check:ui`'s phone suite now
  asserts the tabs start above y=580, runs every drawer tab at 360 as well, and
  checks `clipped()` on each; both touch suites check the chain's heads keep a
  gap. The owner also dropped the phrase "Seven checks" from the product's
  interface at every width: the meter's eyebrow goes, its "on 6 of 7" basis
  moves to the end of the tally, and the Signals tab's hint is "Each check and
  the evidence behind it". At desk that makes The read's band shorter wherever
  the meter set its height — 91 to 72px for AAPL at 1440, 108 to 92 for SPY at
  1024. The sign-in page's "Seven checks per name" is marketing copy and
  stays. 1024 and up: unchanged by element box, computed size and screenshot
  at 1024, 1440 and 1660, except those two — the Earnings date and the meter.

- **2026-10-22 — Tablet type.** The phone's 2px lift now covers everything
  below 1024, because Apple sets the same point sizes on iPad as on iPhone.
  At 768, 820 and 844 the median went from 10.5px to 12.5px, the share under
  11px from about 52% to 1–5% (the map's labels) and under 12px from 74% to
  about 30%; `--text-control` is 16 there, so iPad Safari no longer zooms into
  a focused input. The phone's type fixes that were about the type rather than
  the single column now reach the band: the meter's slots, the watchlist's add
  field and label, the mark-only lockup, the sign-in controls, the truncating
  company name. New for the band: the quote header's two rows (Alert had been
  12px past the edge at 768), the chain's expiry track, one-line drawer tabs,
  and Ownership dates that grow with the lift. A screener bug found on the way,
  independent of type: from 768 to 1093 its twelve columns scrolled sideways
  and its header ran off the edge, unseen; it now drops columns instead.
  `check:ui` gained a tablet suite at 820 and 768 in the responsive widths, and
  a check for anything clipped past the window's edge, which the frame hides
  from `sideways()`. 1024 and up and below 768: unchanged to the pixel by
  element box, computed size and screenshot at 1024, 1440, 1660, 390 and 360,
  except the screener from 1024 to 1099, which is the bug fix.

- **2026-10-22 — Phone type.** A `--type-lift` of 2px on every step below 768,
  added rather than multiplied, so the small text gains a fifth and the display
  type a sixteenth. At 390 the median went from 10.5px to 12.5px and the share
  under 11px from 57% to under 4%. What it displaced: the release calendar's
  names take a second line (the Fed row had been an ellipsis), the top bar
  shows the mark without the wordmark, the option grid's sideways floor grew
  from 900 to 1100px, the quote header's company name truncates rather than
  wraps, and the sign-in controls stack. The map's tile and block labels keep
  their size as geometry. `check:ui` now fails on HTML text under 11px at 390,
  with `data-small-type` as the marked exemption. 768 and up: unchanged to the
  pixel, compared against the previous build at 768, 1024, 1440 and 1660.

- **2026-10-21 — The market rail.** The right rail stopped repeating the
  Signals and News tabs and became the market around the open name: four index
  funds labelled as funds, with the session's line over a dashed previous
  close; the name's move against its Select Sector SPDR and SPY, in three bars
  and one Newsreader sentence; the 10- and 2-year yields and the next Fed
  decision, opening Macro. Below 1600 it has no other home, by the owner's
  choice. Checked at 1600, 1728 and 1920 at the `1.1` step: nothing clips.
- **2026-10-21 — Type step at 1600.** The `1.1` step moved down from 1800 to
  the three-column breakpoint, so 15- and 16-inch laptops take it and 1660 now
  renders at `1.1`. Measured at 1600 and 1728: the option chain's `Open int`
  header kept to one line, and the Ownership dates (which had been wrapping at
  1920 too) took the scale.
- **2026-10-21 — The read band.** The meter's bars are named, the conviction
  percentage gave way to a tally in words with "no data" counted apart from
  neutral and drawn as an outline rather than a grey fill, and the block opens
  the Signals tab. The sentence's stance describes the signals in the meter's
  words instead of the price, naming checks from the same table the bars are
  labelled from. The chart came down from the TradingView embed's height to
  suit one line of closes.
- **2026-10-20 — Phone watchlist.** The watchlist left the bottom bar for the
  toggle before the logo, the same control it is from 1024 to 1279.
- **2026-10-20 — Navigation.** The watchlist moved to the bottom bar's first
  tab; the top bar took the bottom bar's icons, from one shared list; and the
  768–1023 top bar stopped running off its right edge.
- **2026-10-20 — Wide-desk type.** A `--type-scale` factor under every
  `--text-*` step, `1.1` from 1800px. The 80 literal font sizes left in
  components became tokens (five new steps: tag, caption, small, figure, lead)
  or scaled one-offs at their exact old values, so nothing below 1800 moved.

- **2026-08-26 — Motion pass.** The two permitted classes above, named — the
  second of which the conviction meter had been obeying since it was written,
  unwritten. Shipped against it: the fear & greed dial's sweep and swing, the
  signal board landing on the meter's beat, and the market map assembling by
  sector, with `--stagger` extracted as the token that keeps the meter and the
  board answering together. Six gestures were proposed against the *first* rule
  and all six were turned down — see above, since the reasoning is the useful
  part. Also removed a `@media (prefers-reduced-motion)` rule in the app layout
  that had never applied to anything.
- **2026-08-03 — Search + Viewing row.** ⌘K overlay with grouped results
  (Recent / Jump to / Try when empty; Symbols, Options, Sectors, News once
  typing), keyboard navigation, no-results state. The Viewing row: an off-list
  symbol pins provisionally above the watchlist with "Keep on watchlist", so
  browsing never mutates the list on its own.
- **2026-08-02 — Option chain rebuild.** Context strip (expected move, IV & rank,
  put/call OI, max pain), spot rule between straddling strikes, OI bars, and the
  ticket that prices legs. `showGreeks` reduced to toggling greek columns only.
- **2026-08-02 — States, responsive, motion.** The five states, the breakpoint
  layouts, and the motion rules above.
- **2026-08-01 — Identity.** The meridian mark and wordmark lockups; the account
  screen with its sign-in / create-account toggle.

### What shipped differently

The original design was implemented in full except where noted:

| Designed | Shipped | Why |
| --- | --- | --- |
| Hand-drawn SVG candles, MA, volume and MACD bands | A hand-drawn SVG line of closes with a crosshair, from our own bars (TradingView embed behind a flag) | TradingView's embed replaced the first drawing for its pan, zoom and crosshair, but drew from its own delayed feed, so the chart could disagree with the figures above it. The line came back to our bars and to no third-party code |
| Toolbar with 9 drawing tools + indicator chips | Range control + a readout of what the range did (the hovered bar's O/H/L/C under the pointer) | Drawing tools were never built; dead controls would promise them. The readout was the last bar's O/H/L/C until November 2026, which repeated the quote header |
| App frame `1660 × 1010`, radius, ring, shadow | Fills the window, with no card round the product; from 768 up the window is the desk and every region is an island on it — the top bar, the rail and each region of a view, 8px apart, rounded, outlined from inside (#193, 14 November 2026). Flat, one plane cut by rules, until then | The boxed frame drew a border around the product on any display bigger than the mock. The flat plane that replaced it let nothing lead: 56 visible border edges on the terminal at 1440 and 127 on the screener |
| `SIMULATED DATA` chip | A per-name line beside the headline price: its time on the reader's clock and its tier's refresh interval | Nothing is simulated any more. The chip first disclosed currency instead (`DELAYED PX`), then went (November 2026) because one chip for the screen read as true of every name when the cadence is per tier |
| 12 modelled symbols + 61 hashed names, 9 sectors | ~5,300 live common-stock listings, every one searched, sectors drawn from the tape | Real upstreams replaced the fixture entirely |
| Option-chain ticket, `Trade` button | Not built | The product reads; it does not trade |
| Account proof stats `61 / 9 / 7` | `All / 11 / 7`: every US common stock, sectors read from a constant | Copy that moves with the thing it describes |

`1660 × 1010` survives as the width the views were *drawn* at — a reference, not
a ceiling.
