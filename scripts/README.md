# `scripts/`

Four drivers that run the real thing. None is part of `npm run build`, and that
is the point — each catches something the build cannot see, or produces something
the build does not.

## What each one is for

| Script | Command | Proves / produces |
| --- | --- | --- |
| `api-check.mjs` | `npm run check:api` | The routes and the upstreams still answer the way the adapters believe they do — including that five of the map's tiles agree with Nasdaq's own quote page for the session they are coloured by, and that the one-session chart read the `5D` collection stores states its close and downsamples to a whole session. |
| `house-check.mjs` | `npm run check:house` | The House Clerk's index still parses and its newest electronic PTRs still read: rows equal to each filing's `Filing Status` lines, and a readable filer block. `--count=N` reads N (default 20). |
| `ui-check.mjs` | `npm run check:ui` | The app actually renders, in a real engine, in the states a user hits. |
| `design-snapshot.mjs` | `npm run design:snapshot` | Captures of every view plus a resolved token dump — what the product currently looks like. |

## Why they exist at all

`npm run check` typechecks. `npm run test` proves the pure functions in
`$lib/domain/`. `npm run build` proves it ships. Between them they still miss
the two failures this project keeps hitting:

**An upstream renaming a field is invisible to a stub.** A test that supplies
its own payload agrees with itself by construction. Only a live call notices
that `primaryData.lastSalePrice` became something else — so `check:api` loads
the app's own modules through Vite, with the same `$lib` aliases and the same
runes, and puts them on the wire. It asserts *shapes*,
never values: every value here is a real market figure and will be different
tomorrow.

**An infinite rune loop is not a type error.** All the other checks passed for a
long stretch while the app threw `effect_update_depth_exceeded` on every page
load, because that defect does not exist until something renders. `check:ui` is
the check that catches it, in about a second.

## `check:ui` asserts states, not pixels

A screenshot diff would fail every time a price moves, which here is always. So
the assertions are about which of three answers a panel is giving:

```
pending           → a skeleton
settled and empty → an em dash, or a stated absence
failed            → an ErrorPanel
```

Those are stable across sessions, market hours and price moves — and confusing
two of them is precisely the defect class this codebase keeps finding. The
`pending` and `error` suites manufacture the second and third states with
`page.route`, because a loopback dev server otherwise settles far too quickly
for the loading window to be observable.

Seventeen suites: `baseline`, `pending`, `error`, `responsive`, `phone`,
`tablet`, `targets`, `short`, `news`, `interactions`, `macroOwnership`,
`extended`, `chartExtended`, `dayMove`, `auth`, `contrast`, `a11y`.

`targets` measures every control's hit area — the press, found by hit-testing
outward from its centre, not its box — on the terminal, the screener and Macro
at 1440 (24×24, WCAG 2.2) and at 820 and 390 (44×44, touch), signed out and
signed in. A link inside a sentence is exempt; anything else smaller carries
`data-target-exempt` with its reason beside it.

`responsive` opens one route at seven widths; `phone` (390) and `tablet` (820)
open every route and every drawer panel at one. All three assert that nothing
scrolls sideways, and they measure it per scroll container rather than on the
document — `AppFrame` is `overflow: hidden` and each view scrolls inside itself,
so a table running past the right edge of a phone never changes
`document.scrollWidth`. Deliberate horizontal scrollers opt out with
`data-sideways` in the markup. The same frame is why `responsive` and `tablet`
also assert that nothing is *clipped* past the window's right edge: a row too
wide for the window is cut off by the frame rather than scrolled, and the
screener's header sat off the right of every tablet that way under a green run.

```bash
npm run check:ui                    # every suite
npm run check:ui -- --only=pending  # one of them
npm run check:ui -- --shots         # also write PNGs to /tmp/meridian-ui/
```

## `design:snapshot` is a producer, not a check

The other three answer yes or no. This one writes `design/current/` — a capture
of every view at the width it was drawn for, plus every design token resolved
from the running app, plus a manifest naming each file.

It exists because the alternative failed. The design bundle used to carry fifteen
hand-captured screenshots of an HTML prototype; they were accurate the day they
were taken and wrong within a release, and by the time anyone looked again four
of them showed a chart, an app frame and a status chip the product no longer had.
A reference that drifts is worse than none, because it still reads as
authoritative.

So the current look is generated and gitignored — you re-run it, you never edit
it, and it cannot disagree with the product because it *is* the product.
`design/README.md` keeps the other half: the intent a screenshot was never able
to carry.

```bash
npm run design:snapshot                    # AAPL, into design/current/
npm run design:snapshot -- --bundle        # also write BUNDLE.md — see below
npm run design:snapshot -- --symbol=NVDA
npm run design:snapshot -- --out=/tmp/look
npm run design:snapshot -- --port=5173     # capture the dev server you already have open
```

`--bundle` writes `BUNDLE.md`: a brief stating what the reader is looking at,
then the resolved token table, then `design/README.md` inlined whole. It exists
because "which of these do I attach, and what do I say about them?" is a question
worth answering once instead of every time — attach that one file plus the
captures the work touches. Images stay separate; a design tool wants them as
images, and base64-inlining thirteen screenshots would produce megabytes of text
no reader benefits from.

It starts its own server on 5199 — away from Vite's 5173, so a run never
collides with a dev server you have open — and stops it afterwards. Point
`--port` at a server that is already up and it captures that one instead,
leaving it running: it only ever stops what it started.

The token dump is enumerated from the live stylesheet rather than a list kept in
the script, so a token added to `tokens.css` appears in the next snapshot without
anyone remembering to add it.

### Playwright is not a dependency

`playwright-core` is a browser harness no build, test or deploy path needs, and
pinning it into `package.json` would make every `npm ci` pay for it — including
the container that only ever runs `vite build`. The driver resolves it at
runtime and prints a one-line install if it is missing.

## Cost, and where they run

`check:api` spends ~200 real requests across the sources, none of which publishes
a rate limit — about forty of them are the map: State Street's twelve holdings
files and Nasdaq's twenty-six batch quotes. About fifteen are Overview's company profile —
Nasdaq's profile, the SEC's submissions record and two Wikidata queries each
for INTC, AAPL and SPY, Wikipedia's summary of the Intel and Apple articles,
and one logo from Commons. Wikidata's query service
does publish its limits (five concurrent queries, a minute of query time a
minute, an address) and the run stays far inside them. That is why it is deliberately **absent from `cloudbuild.yaml`** and runs
nightly instead: per-build, in parallel, it would be a rate limit you inflict on
yourself.

`check:house` is ~22 requests to the Clerk, at its gate of two a second. The
parser depends on one generator's template, and a change to it shows up here
as filings that fail their self-check — not as wrong rows.

Run them before a release, and after any change under `$lib/server/sources/`.

## The intraday collection, by hand

`POST /api/ingest/intraday` is not in any driver: it writes, and the session it
stores is whichever one Nasdaq's feed is serving, so a check could only ever
see one. Run it against `npm run dev` (memory driver, no token needed off
production) with `?limit=25` for the funds and the ten heaviest names, or with
no limit for the whole population (~520 requests, ~85 seconds); the report
carries the session, the counts, the gaps and the document's size. A second run
reads one name and writes nothing. Past sessions cannot be read, so showing a
full `5D` locally means answering `/api/bars/{SYM}/sessions` with fixtures via
`page.route`, the way the `pending` and `error` suites manufacture their states.
