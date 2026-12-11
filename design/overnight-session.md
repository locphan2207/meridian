# Overnight: the Night Session and what Meridian shows

Status: **Part A is a fix list, for the lead. Part B is a proposal, for the
owner's approval.** Nothing here is built. Probed 10–11 December 2026; the raw
answers are in the appendix.

## 1. The question

The owner (10 December 2026): "the market is now 23 hour per day. I wonder if
our system handles that? We should have after hour price most of the time."

Since Sunday 6 December 2026 Nasdaq and NYSE Arca trade US equities 23 hours a
day, five days a week. The **Day Session runs 04:00–20:00 ET**, then trading pauses
from 20:00 to 21:00, and the **Night Session runs 21:00–04:00 ET**. The week opens
Sunday 21:00 ET.

**Short answer: it does not.** Some of that is a missing feature: Meridian
never shows a night price, though Nasdaq publishes one in reads we already
make. Some of it is broken today, before any feature work. From 21:00 the 1D chart is
empty, the top bar says "Closed" while the market trades, and a fund the price
store does not hold shows its night print as its headline.

## 2. What Nasdaq publishes overnight

Probed at 12:35 (Day Session), 20:30 (the pause), 21:40 and 01:30 (Night
Session) for AAPL, NVDA, TSLA, RIVN, SPY, QQQ and two thin names, KRUS and
ALTO, plus one read each of ARKK and of production. About forty requests a probe, one a second.

| Read | Day Session | Pause | Night Session |
| --- | --- | --- | --- |
| `market-info` indicator | "Market Open" | "Market Closed" | **"PRE_MID_GT"**, shown as "Global Trading Session" |
| `market-info` calendar | today's; `pmOpenRaw` is **21:00 the evening before** | unchanged | **rolls to the next trade date at 21:00** |
| `quote/info` `marketStatus` | "U.S. Trading Session" | "Closed" | **"Global Trading Session"** |
| `quote/info` `primaryData` | the live price | the close, a bare date | **the night print**, `isRealTime: true`, a minute stamp with its date |
| `quote/info` `secondaryData` | none | none | the session's close: "Closed at Dec 10, 2026 4:00 PM ET" |
| batch quote `marketStatus` | "Market Open" | "Market Closed" | **"PRE_MID_GT"** |
| batch quote price | live | the close | **the night print**, with its time |
| `extended-trading` `pre`, `post` | as before | `post` row empty | **no night trades**: `post` ends at 19:59 |
| other `markettype` values | `overnight`, `night`, `globex`, `ah` all **400** | | |
| chart `rs` | the whole trade date, **21:00 the evening before** → now | the whole day | the new trade date: **night minutes only, ~20 min behind** |

What decides the design:

1. **The night print exists, keyless, in reads Meridian already makes.** The
   quote page and the batch quote carry it with its minute, and the `rs` chart carries
   the minutes.
2. **The extended-trading table does not carry it**, and no `markettype` asks for it.
3. **Nasdaq dates the Night Session to the next trade date.** The calendar and
   the `rs` read both roll at 21:00.
4. **Nasdaq measures the night move from the official close** (`chartPrevClose`,
   AAPL $341.43), not from the last sale in "Closed at" ($341.39). Meridian's
   headline close is also $341.43.
5. **A thin name keeps its last trade at that trade's own time.** KRUS read $19.38 at
   "7:30 PM" when probed at 21:40. The stamp says when it traded, not when it was asked.

## 3. Audit: where Meridian assumes nothing trades from 20:00 to 04:00

| Where | Assumes | Overnight today |
| --- | --- | --- |
| `domain/session.ts` `sessionOf` | four session words; "Global Trading Session" left unknown on purpose (8 Dec) | "PRE_MID_GT" and "Global Trading Session" are unknown. **A1, A2, A4** |
| `domain/session.ts` `sessionAt` | the day opens at the calendar's 04:00 pre-market; `isBusinessDay: false` is closed | Answers `closed` from 20:00 to 04:00. **A4** |
| `domain/dayMove.ts` `dayMove` | an unknown session with no close is "a price, no move" | The night print becomes the headline for names the store does not hold. **A1** |
| `server/sources/nasdaq.ts:1804` `parseWatchlist`, `domain/priceStore.ts:549` `nextDue` | an unknown session is neither inside nor outside | A night sweep drops the captured close and sweeps all night. **A2** |
| `server/sources/nasdaq.ts:832` `sessionAt`, `intradayBars` | a minute outside 04:00–20:00 is no session | Drops every night minute; 1D is `[]` from 21:00. **A3** |
| `domain/chart.ts:56–59, 312` `intradayDay` | the axis runs 04:00–20:00 at most | No room for 21:00–04:00. **B4** |
| `server/sources/nasdaq.ts:1170` `currentSession` | outside the day it is `post` | Asks the evening's `post` table all night. **A5, A6** |
| `server/sources/nasdaq.ts:1233` `extendedHours` | the table's `consolidated` cell is the print | It is empty from 20:00, so the after-hours print vanishes. **A5** |
| `domain/extendedPrint.ts:40–43, 89` `inExtendedSession` | `post` ends 20:00, `pre` starts 04:00 | A night trade is "outside its session" and dropped. **B1** |
| `domain/extendedBasis.ts:154` `tableTradeTime` | a `post` time is dated to the close it follows | After midnight a trade would be dated a day early. **B1** |
| `domain/extendedPrint.ts:113` `extendedSessionDate` | weekends have no session | Sunday night has no date. **B6** |
| `domain/priceStamp.ts:222`, `terminal/QuoteHeader.svelte:136` | moon or sunrise | No word or icon for night. **B3** |
| `state/company.svelte.ts:55`, `terminal/[[symbol]]/+page.svelte:196` | the print is live while `pre` or `post` | Polls every 20 s all night for a print that cannot change. **A6** |

Regular-session only, and staying so: `server/intraday.ts`,
`domain/fiveDay.ts`, the map, the screener, breadth and the rail's movers. 5D
is unharmed overnight. When the 1D read is empty it takes today's session from
the store, which the 16:20 and 20:20 collections wrote before the roll. Note for any build: `intradaySession`
keeps every *unmarked* bar, so night bars must be marked, never left unmarked.

---

# Part A — regressions to fix now

All of these are broken tonight with no feature work, and each fix keeps
CLAUDE.md's rules: the headline is the regular close at every hour, absent means
absent, a failure keeps its status. They share one change, a session for the night
in the tape model. Part B builds on it.

**The shared change: `TapeSession` gains `'night'`.** `sessionOf` reads
"PRE_MID_GT" and "Global Trading Session" as `night`. The pair is unambiguous:
the day's word is "U.S. Trading Session". `isExtended(night)` is true, so
every reader that treats `post` as "outside the session, measured from the last
close" treats `night` the same. Pure, in `domain/session.ts`, with Vitest cases
for both words.

### A1. A name the store does not hold shows its night print as its headline — confirmed in production

At 21:46 ET `/api/snapshots?symbols=ARKK,TQQQ,SOXL` answered `basis: "live"`
with no move, and ARKK at **$67.78**, its night print (9:41 PM), against a **$68.90**
close. The volume was 945 shares, the night's.

The cause: the snapshot's quote path (`server/market.ts` `snapshot`, for names
outside the store) asks `sessionOf("Global Trading Session")`, gets nothing,
falls back to `marketSession()`, which also gets nothing ("PRE_MID_GT"; the clock
fallback says nothing at night), and `dayMove(undefined, …)` keeps the last trade
as "a price with no move".

**Fix:** the shared change alone. With `night`, `dayMove` takes its close
branch, which reads the quote page's "Closed at" block (`closeBlock` already reads
`secondaryData`), and `officialClose` confirms it against the daily bars. Add a
Vitest case on `dayMove` with the night quote. Files: `domain/session.ts`, its test.

### A2. A night sweep breaks the price store — confirmed from the code and a throwaway test

Production is safe *tonight* only because the store captured the close at
16:09 and rested (`at` 4:09:59 PM on AAPL's snapshot). Any sweep after 21:00
breaks it: a deploy or restart in the evening, or the 15-minute re-read of a
capture that was not settled. Traced, and proved with a Vitest case run
locally and not committed, on the 21:42 rows:

1. `parseWatchlist` reads "PRE_MID_GT" as no session, so a row is neither inside
   nor outside: `lastClose`, `closeDate` and `closeMove` are absent, `pct` is
   the night move (−0.26%), and `volume` is kept.
2. `merge` replaces the held entry. The captured `lastClose` ($341.43) and
   `closeDate` are gone, and the entry's `px` is the night print, $340.55.
3. `headline` finds no `lastClose`. With no join, or a join on the previous session,
   it answers **nothing**, so the snapshot falls to the quote path and A1. With a
   join on the last session it takes the screener's close and move, which holds.
4. The sweep's session is `prevailing([undefined…])`, so `lastSession` becomes
   undefined. **`nextDue` then answers "due at cadence"**, and the test returned
   `lastStart + 20 s` for fast and `+ 5 min` for slow. So the store sweeps at full
   cadence all night, about 3.3 Nasdaq requests a second, and every sweep
   re-poisons the rows.
5. The map's reductions and the rail read those headlines, so they go with it:
   a name with no headline is uncoloured on the map and a dash on the rail.

**Fix:** the shared change, plus how a `night` row is dated. `parseWatchlist`
already treats a non-regular row as outside: `lastClose` = price less its change.
Nasdaq states the change from the official close, so that is $341.43, the
headline's own. `closeDateOf(stamp, 'night')` dates the close like `post`: a stamp
after 16:00 is that date; after midnight the stamp's date is the next day, so it
is left undated, and the join's date, the calendar's last session, stands in. `nextDue`
then sees a captured, non-regular session and rests. Vitest cases: the three
steps above, on the real 21:42 rows. Files: `domain/session.ts`,
`domain/lastSession.ts` (`closeDateOf`), `server/sources/nasdaq.ts`
(`parseWatchlist` needs no change beyond the word), tests.

### A3. The 1D chart is empty from 21:00 until the pre-market — confirmed in production

`/api/bars/AAPL?range=1D` answered `[]` at 21:45. At 21:00 the `rs` read
rolls to the next trade date, which holds only night minutes, and `intradayBars`
drops all of them. The toolbar readout and the header's open, high and low
(`sessionRange`, from the same read) are absent with it. Before 6 December the read
served the evening's day until the pre-market. What should 1D show once it has rolled?

| Option | For | Against |
| --- | --- | --- |
| (a) The day's read kept in memory from before 21:00 | five-minute bars, the grey line, O/H/L | only names someone opened before 21:00 on this process; a restart or a name first opened at 23:00 has none. Two readers see two different charts for no reason they can see |
| (b) **The stored session** (`/api/bars/{symbol}/sessions`, the intraday store) | durable across restarts; written at 16:20 and 20:20, before the roll; the same session 5D draws, so 1D and 5D agree | 15-minute closes (26 points, not 78 bars); no grey line; ~520–620 names (S&P 500, funds, names opened this week); none on the memory driver |
| (c) A dated note | always honest, no new path | a blank chart where there used to be one |

**Recommended: (b) where the store has the session, else (c).** It is composed on the
client, where 5D is already composed from the same two reads, so `/api/bars?range=1D` stays
Nasdaq's read and never invents bars:

- A pure `overnightDay(regular, stored, daily)` in `domain/chart.ts`. When the 1D
  read has no regular bar and no pre-market bar, and the newest stored session is
  the last session's date (the daily bars' newest), draw that session's closes
  with its date. Otherwise `undefined`.
- The chart draws it as the session line and its wash, measured from the
  previous close, with a note under it: "Dec 10 session · 15-minute closes".
  The readout reads the same points. Open, high and low stay **absent**: a set of
  closes has no high or low, and inventing one from closes would be a plausible
  wrong number.
- With nothing stored, the chart says "No intraday chart overnight · Dec 10
  closed at $341.43", over the dashed close. It is never empty and silent.
- From 04:00, with pre-market bars, 1D is as now: the pre-market line alone.
  Part B adds the night to it.

Files: `domain/chart.ts` (+ test), `terminal/chart/PriceChart.svelte`, and the page
loading `sessions` on 1D when the read is empty; the 5D resource already loads it.
Drawn at 390px: the note is one line under the axis, the same slot as 5D's note.

### A4. The top bar says "Closed" while the market trades

`sessionAt` reads the calendar's hours first. At 21:42 the calendar has rolled to
the 11th, whose stated pre-market opens at 04:00 (`preMarketOpeningTime`), so the
evening before reads `closed`. **Fix:** `marketCalendar` also reads `pmOpenRaw`
(21:00 the evening before). `sessionAt` answers `night` from `pmOpenRaw` to 04:00
on the calendar's own statement. Its other answers, including the 20:00–21:00
pause, are unchanged, and `isBusinessDay` is consulted after the hours for `night`
(see B6). `sessionWord(night)` prints a short word. Its wording is the owner's
(Part B, decision 2). Until then "Overnight", which fits the 390px bar as
"After-Hours" does. Files: `domain/session.ts` (+ tests at 20:30, 21:42, 01:30,
04:01), `server/sources/nasdaq.ts` (`marketCalendar`).

### A5. The after-hours print disappears at 20:00

From 20:00 the `post` table's `consolidated` cell is empty for the liquid names,
though its trades table still starts with the 19:59 trade. At 21:00 the `rs` read rolls away,
so the chart's last extended minute goes too. `/api/extended/AAPL` answered
`{ session: "post" }` with no price. The header used to keep the evening's print
"overnight … rather than blanking" (`currentSession`'s docblock). **Fix, if Part B
is not approved:** when `consolidated` is empty, take the trades table's first
row as the print, which it is (ten of ten names, 5 November) and which carries its own
time. `pickExtendedPrint` already places it at 7:59 PM. If Part B is approved, B2
replaces this from 21:00, and the after-hours print still covers 20:00–21:00.
Files: `server/sources/nasdaq.ts` `extendedHours` (+ test).

### A6. Polling all night for nothing (efficiency, not correctness)

`currentSession()` answers `post` from 20:00 to 04:00, so the page re-reads the
record every 20 s and the grey line every minute, all night, for a print that
cannot change until Part B. **Fix:** `currentSession` answers `night` from 21:00 to 04:00.
Until Part B, `extendedHours` treats `night` as the evening's `post` table and the
page treats it as not live. One line each.

### Part A effort and order

About **one working day** with tests, plus a check the first night after deploy.
Order: the shared change, A2 and A1 (the same commit), then A4, A3, A5 and A6. A2 is
latent and severe, because a deploy after 21:00 triggers it, so it goes first.

---

# Part B — the night print (for the owner)

Nothing below changes the headline: it stays the regular close and its move at
every hour, as do the map, the screener, breadth, movers and 5D. The night
price is an extended print. It sits on the header's own line with its own trade time and
is measured from the headline's close.

### B1. The session model

`ExtendedSession` becomes `'pre' | 'post' | 'night'`. On the week that opens Sunday 21:00:

| ET | Session | The header's second line |
| --- | --- | --- |
| 04:00–09:30 | `pre` | the pre-market print (as now) |
| 09:30–16:00 | regular | nothing (as now) |
| 16:00–20:00 | `post` | the after-hours print (as now) |
| 20:00–21:00 | pause | the after-hours print, at its 7:59 PM time |
| 21:00–04:00, from Sun 21:00 | `night` | the night print; before the first night trade, the after-hours print stays |
| Fri 20:00 – Sun 21:00 | none | Friday's after-hours print, as on a weekend now |

A third session rather than a longer `post`: each has its own source, its own
dating and its own words, and a reader should be able to tell 7 p.m. from 2 a.m.
The move is from the last regular close: today's before midnight; after
midnight and on Sunday night, the last close before today, which is
`followsPrint`'s existing rule for `post`. Nasdaq's own change is not used, as
after hours. Its basis is the same official close in any case.

### B2. Where the print comes from

1. **`quote/info` `primaryData`**, when `marketStatus` is the Night Session's,
   the stamp has a time inside 21:00–04:00 on its own date, and `secondaryData`
   carries "Closed at", so the close it follows is dated. The stamp carries its own date and
   minute ("Dec 10, 2026 9:40 PM ET"). The snapshot already makes this read for every open
   name, held 30 s.
2. **The `rs` chart's newest night minute**, about 20 minutes behind, only where
   (1) answers no night print, and never when older than (1).

CLAUDE.md records that `primaryData` after hours once held the regular close
under the current minute (TSLA, 5 November). That is why after hours reads the
trades table, and overnight there is no table. The guard: a `primaryData` print is
taken only when its stamp is inside the night window, not after the time of
asking, and, where the chart has a minute for it, within that minute's range. Anything
else is absent, never shown undated (`extendedPrint`'s rule). The 21:40 and 01:30
probes support the stamp: liquid names stamped within a minute of asking, thin
names at their last trade.

### B3. The as-of line and icon

"✦ 1:28 AM EST · refreshes every 30 s". The title reads "Last overnight trade
1:28 AM EST, from Nasdaq's quote. Re-read every 30 s." The icon is **stars**,
the night sky, beside the moon (after hours) and the sunrise (pre-market), in the
same muted ink. The print keeps the body ink and its move's colour (owner, 10
November). It is the same length as the after-hours line, so nothing reflows at 390px.

### B4. The 1D grey line

`sources/nasdaq.ts` `sessionAt` marks 21:00–24:00 and 00:00–04:00 as `night`.
`intradayBars` keeps them and `intradaySession` still drops every marked bar,
so 5D and the collection are untouched. `domain/chart.ts` `intradayDay`
treats `night` like `pre`: drawn only **before the regular session has a bar**,
as one grey line through the night and the pre-market, the axis running **21:00 → 16:00**, the way
a pre-market morning runs 04:00 → 16:00 now. The previous close is the dashed line.
Once the session opens they fall away, exactly as the pre-market does now.

Before the first night minute arrives (~20 minutes behind), or all night for a
name nothing traded in, A3's stored session or note stands. Once night bars exist they
replace it: the evening's session is then on 5D.

### B5. Refresh cadence

- The print: the quote read's 30-second hold and the page's 20 s, stated as the
  slower of the two, as now.
- The grey line: the existing one-minute timer, widened to `night`. The read
  lags 20 minutes, so five would lose nothing. One line either way.
- The price store does not change cadence (B7).

### B6. Sunday 21:00, inferred from the calendar (not yet observed)

On Thursday evening the calendar rolled at 21:00 to Friday's trade date, with
`pmOpenRaw: "2026-12-10T21:00:00"` and `nextTradeDate: "Dec 14, 2026"`.
Read the same way, Monday's trade date opens at `pmOpenRaw` Sunday 21:00. So
**the night is taken from `pmOpenRaw`, not from a weekday rule**: the session is
`night` from `pmOpenRaw` to 04:00 of the stated trade date. Sunday needs no special case,
and neither does the eve of a holiday: the calendar names the next trade date and its night.
`isBusinessDay` must not decide first: on a Sunday it is presumably false, which today
answers `closed` before the hours are read. The night is measured from Friday's
close, the last before today, which `followsPrint` already requires.
`extendedSessionDate` and `tableTradeTime` learn that a `night` print on a
Saturday or Sunday date is dated by its own stamp.

**Not observed:** what the calendar says on Friday evening, Saturday and
Sunday before 21:00, whether `pmOpenRaw` is Sunday's 21:00, and the eve of a holiday.
The build ships behind the calendar's own statement, so a wrong inference reads
as no night, never a wrong one. **One probe on Sunday 13 December after 21:00 ET**
(eight names, the same script) settles it before the build is called done.

### B7. The price store and the rail

Unchanged. They hold the regular session's price, and the rail shows it. After
A2 the store rests overnight as it did before 6 December. Carrying the night move
on the rail would mean sweeping the fast tier all night: decision 4.

### B8. Deliberately not proposed

- No source but Nasdaq's public reads. Nothing is spoofed and no key is used.
- No night move in the map, screener, breadth, movers or Signal Read.
- No night bars in 5D or the intraday store.
- Nothing shown for 21:00 to the first night trade beyond the after-hours print: absent is absent.

### Part B effort

About **two working days** after Part A: the domain changes and their Vitest
cases (`extendedPrint`, `extendedBasis`, `chart`, `priceStamp`, `session`), the
source reads, the header's icon, and a 390px check of the header and 1D at night.
Then one night and one Sunday-evening live check.

## 4. Decisions for the owner

1. **Show the night print?** Recommended: yes (Part B). The alternative is to
   "show nothing overnight and say so": Part A only, and the as-of line says
   "Overnight trading isn't shown".
2. **Its word and icon.** Recommended: "Overnight" with stars. Nasdaq's own words
   are "Night Session" and "Global Trading Session" (too long for the 390px bar).
3. **1D overnight, before the night trades.** Recommended: the stored session with its
   date and a note (Part A, A3 b). The alternative is the dated note alone.
4. **The rail.** Recommended: the close only, as now. The alternative is a small night
   move on fast-tier rows, at about 1 Nasdaq request a second all night.
5. **The basis.** Recommended: the official close the headline shows ($341.43),
   which is also Nasdaq's basis, rather than the last sale ($341.39).

---

## Appendix: the probe, raw fields

All times are ET. Each probe ran `market-info`, then for each name `quote/info`,
`extended-trading` with `pre` and `post` (`time=0`), the `rs` chart, then one
batch quote and the `overnight` markettype. Fields are trimmed to the relevant ones.
The full outputs are kept with the session's working files.
