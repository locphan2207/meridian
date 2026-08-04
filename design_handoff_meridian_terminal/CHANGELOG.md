# Changelog

Newest first. Each entry lists what changed and which README sections to re-read.

## 2026-08-03 — Search flow + Viewing row
**New**
- Search overlay (⌘K / ctrl-K or the top-bar field): grouped results — Recent, Jump to,
  Try in the empty state; Symbols, Options, Sectors, News once typing. Keyboard nav,
  live result count, no-results state.
- Viewing row: an off-list symbol pins provisionally to the top of the watchlist rail
  with "Keep on watchlist". Browsing never mutates the watchlist on its own.

**Fixed**
- Search symbol rows now read price/change from `DB` when a name is fully modelled, so
  they agree with the watchlist instead of the coarser universe figures.

**Read** — README §"5. Search", §"6. Viewing row", the Search bullet under
Interactions & behaviour, and the `search:` line in State.
**Screenshots** — `11-search-empty`, `12-search-query`, `13-viewing-row`.

## 2026-08-02 — Option chain rebuild
Context strip (expected move, IV & rank, put/call OI, max pain), spot rule between
straddling strikes, OI bars, and a live ticket that prices legs (net, max gain/loss,
breakeven). `showGreeks` now only toggles the greek columns.
**Read** — README §"Option chain" under the Terminal drawer. **Screenshot** — `03`.

## 2026-08-02 — States, responsive, motion
Loading / empty / no-match / stale / error specs; 1280 laptop and 390 phone layouts with
breakpoint rules; motion durations, easing and the never-animate list.
**Read** — README §States, §Responsive, §Motion. **Screenshots** — `07`, `08`, `09`.

## 2026-08-01 — Identity
Meridian mark (circle cut by a rule) and wordmark lockups; account screen with
sign-in / create-account toggle.
**Read** — README §Brand, §"4. Account screen". **Screenshot** — `06`.
