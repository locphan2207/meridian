# Overnight: the Night Session and what Meridian shows

Status: **Part A is a fix list, handed to the lead. Part B was approved by the owner on 11
December 2026, with all five recommendations (section 4).** Nothing here is built. Probed 10–11 December 2026; the raw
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
| `market-info` indicator | "Market Open" | "Market Closed" | **"PRE_MID_GT"** before midnight, **"POST_MID_GT"** after; shown as "Global Trading Session" |
| `market-info` calendar | today's; `pmOpenRaw` is **21:00 the evening before** | unchanged | **rolls to the next trade date at 21:00** |
| `quote/info` `marketStatus` | "U.S. Trading Session" | "Closed" | **"Global Trading Session"** |
| `quote/info` `primaryData` | the live price | the close, a bare date | **the night print**, `isRealTime: true`, a minute stamp with its date |
| `quote/info` `secondaryData` | none | none | the session's close: "Closed at Dec 10, 2026 4:00 PM ET" |
| batch quote `marketStatus` | "Market Open" | "Market Closed" | **"PRE_MID_GT"**, then **"POST_MID_GT"** after midnight |
| batch quote price | live | the close | **the night print**, with its time |
| `extended-trading` `pre`, `post` | as before | `post` row empty | **no night trades**: `post` ends at 19:59; `pre` is emptied at midnight |
| other `markettype` values | `overnight`, `night`, `globex`, `ah` all **400** | | |
| chart `rs` | the whole trade date, **21:00 the evening before** → now | the whole day | the new trade date: **night minutes only**; 20 min behind at 21:40, current to the minute at 01:30 |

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
"PRE_MID_GT", "POST_MID_GT" (the batch quote's and the calendar's words before
and after midnight) and "Global Trading Session" (the quote page's) as `night`.
They are unambiguous: the day's word is "U.S. Trading Session". `isExtended(night)` is true, so
every reader that treats `post` as "outside the session, measured from the last
close" treats `night` the same. Pure, in `domain/session.ts`, with Vitest cases
for every word.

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

`/api/bars/AAPL?range=1D` answered `[]` at 21:45 and again at 01:32. At 21:00 the `rs` read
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

# Part B — the night print (approved by the owner, 11 December 2026)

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
2. **The `rs` chart's newest night minute**, only where (1) answers no night
   print, and never when older than (1). It ran 20 minutes behind at 21:40 and was current to the
   minute at 01:30.

CLAUDE.md records that `primaryData` after hours once held the regular close
under the current minute (TSLA, 5 November). That is why after hours reads the
trades table, and overnight there is no table. The guard: a `primaryData` print is
taken only when its stamp is inside the night window, not after the time of
asking, and, where the chart has a minute for it, within that minute's range. Anything
else is absent, never shown undated (`extendedPrint`'s rule). The 21:40 and 01:30
probes support the stamp. Liquid names were stamped within a minute of asking, and at
01:30 AAPL's print ($341.81, 1:29 AM) was the chart's 1:30 minute to the cent. Thin
names were stamped at their last trade (KRUS, 7:30 PM).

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

Before the first night minute arrives (at 21:40 the read was 20 minutes behind), or all night for a
name nothing traded in, A3's stored session or note stands. Once night bars exist they
replace it: the evening's session is then on 5D.

### B5. Refresh cadence

- The print: the quote read's 30-second hold and the page's 20 s, stated as the
  slower of the two, as now.
- The grey line: the existing one-minute timer, widened to `night`. The read was
  current to the minute by 01:30, so a minute is right.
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

## 4. Decisions (owner, 11 December 2026)

The owner approved Part B and took every recommendation:

- **Show the night print**, as Part B describes.
- **"Overnight", with stars.**
- **1D overnight:** the stored session, dated, before the night trades, then the grey night line.
- **The rail** shows the close only.
- **The basis** is the official close the headline shows.

The options as they were put to the owner:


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

Production, read the same night: `/api/snapshots?symbols=AAPL,NVDA,KRUS` at 21:45 gave
AAPL `px 341.43, pct −3.08, basis close, closeDate 2026-12-10, at 16:09:59`.
`/api/snapshots?symbols=ARKK,TQQQ,SOXL` at 21:46 gave ARKK `px 67.78, basis live`,
no `pct`, `volume 945.83`, against Nasdaq's ARKK `primaryData $67.78 · 9:41 PM` and
`secondaryData $68.90 · Closed at 4:00 PM`. `/api/extended/AAPL` gave `{session: post}`, no
price, at 21:45 and 01:32. `/api/bars/AAPL?range=1D` gave `[]` at 21:45 and 01:32.
`/api/overview` gave `status: Global Trading Session, sessionNow: closed`.

### 12:35 Thu (Day Session)

`market-info`: marketIndicator: `Market Open`, uiMarketIndicator: `Open`, pmOpenRaw: `2026-12-09T21:00:00`, openRaw: `2026-12-10T09:30:00`, previousTradeDate: `Dec 9, 2026`, nextTradeDate: `Dec 11, 2026`, isBusinessDay: `True`

| Name | `marketStatus` | `primaryData` | `secondaryData` | `post` table | `rs` read |
| --- | --- | --- | --- | --- | --- |
| AAPL | U.S. Trading Session | $344.71 -7.56 · Dec 10, 2026 12:34 PM ET · real-time | — | row $349.0493 +4.7593 (+1.38%); first trade 19:59:55 $349.0493 | 886 pts, 12-09 21:00 → 12-10 12:33; prev close 352.27 |
| NVDA | U.S. Trading Session | $126.96 -5.86 · Dec 10, 2026 12:35 PM ET · real-time | — | row $134.4 +7.525 (+5.93%); first trade 19:59:59 $134.4 | 935 pts, 12-09 21:00 → 12-10 12:34; prev close 132.82 |
| TSLA | U.S. Trading Session | $351.34 +2.32 · Dec 10, 2026 12:35 PM ET · real-time | — | row $351.46 +1.16 (+0.33%); first trade 19:59:58 $351.46 | 936 pts, 12-09 21:00 → 12-10 12:35; prev close 349.02 |
| RIVN | U.S. Trading Session | $11.10 +0.29 · Dec 10, 2026 12:35 PM ET · real-time | — | row $11.06 +0.005 (+0.05%); first trade 19:59:59 $11.06 | 730 pts, 12-09 21:00 → 12-10 12:35; prev close 10.81 |
| SPY | U.S. Trading Session | $709.44 -15.31 · Dec 10, 2026 12:35 PM ET · real-time | — | row $723.7496 +13.9396 (+1.96%); first trade 19:59:58 $723.7496 | 910 pts, 12-09 21:00 → 12-10 12:35; prev close 724.75 |
| QQQ | U.S. Trading Session | $639.32 -14.37 · Dec 10, 2026 12:36 PM ET · real-time | — | row $651.9248 +10.9748 (+1.71%); first trade 19:59:59 $651.9248 | 932 pts, 12-09 21:00 → 12-10 12:35; prev close 653.69 |
| KRUS | U.S. Trading Session | $19.89 -0.47 · Dec 10, 2026 12:36 PM ET · real-time | — | row $20.7 +0.69 (+3.45%); first trade 19:30:01 $20.7 | 86 pts, 12-10 09:30 → 12-10 12:34; prev close 20.36 |
| ALTO | U.S. Trading Session | $3.045 -0.055 · Dec 10, 2026 12:36 PM ET · real-time | — | row $3.14 +0.095 (+3.12%); first trade 19:49:16 $3.14 | 135 pts, 12-10 07:47 → 12-10 12:35; prev close 3.1 |

Batch quote: AAPL $344.42 -7.85 `Market Open` Dec 10, 2026 12:37 PM ET; NVDA $126.795 -6.025 `Market Open` Dec 10, 2026 12:37 PM ET; TSLA $350.9399 +1.9199 `Market Open` Dec 10, 2026 12:37 PM ET; RIVN $11.11 +0.30 `Market Open` Dec 10, 2026 12:37 PM ET; KRUS $19.89 -0.47 `Market Open` Dec 10, 2026 12:37 PM ET; ALTO $3.045 -0.055 `Market Open` Dec 10, 2026 12:37 PM ET; SPY $709.24 -15.51 `Market Open` Dec 10, 2026 12:37 PM ET; QQQ $639.17 -14.52 `Market Open` Dec 10, 2026 12:37 PM ET.


### 20:30 Thu (pause)

`market-info`: marketIndicator: `Market Closed`, uiMarketIndicator: `Market Closed`, pmOpenRaw: `2026-12-09T21:00:00`, openRaw: `2026-12-10T09:30:00`, previousTradeDate: `Dec 9, 2026`, nextTradeDate: `Dec 11, 2026`, isBusinessDay: `True`

| Name | `marketStatus` | `primaryData` | `secondaryData` | `post` table | `rs` read |
| --- | --- | --- | --- | --- | --- |
| AAPL | Closed | $341.39 -10.88 · Dec 10, 2026 | — | row empty; first trade 19:59:56 $341.2 | 1332 pts, 12-09 21:00 → 12-10 19:59; night 167+205; prev close 352.27 |
| NVDA | Closed | $125.51 -7.31 · Dec 10, 2026 | — | row empty; first trade 19:59:59 $125.15 | 1380 pts, 12-09 21:00 → 12-10 19:59; night 180+240; prev close 132.82 |
| TSLA | Closed | $347.80 -1.22 · Dec 10, 2026 | — | row empty; first trade 19:59:59 $346.37 | 1380 pts, 12-09 21:00 → 12-10 19:59; night 180+240; prev close 349.02 |
| RIVN | Closed | $11.015 +0.205 · Dec 10, 2026 | — | row empty; first trade 19:59:54 $10.9397 | 1160 pts, 12-09 21:00 → 12-10 19:59; night 147+133; prev close 10.81 |
| SPY | Closed | $703.43 -21.32 · Dec 10, 2026 | — | row empty; first trade 19:59:58 $702.82 | 1354 pts, 12-09 21:00 → 12-10 19:59; night 175+223; prev close 724.75 |
| QQQ | Closed | $632.42 -21.27 · Dec 10, 2026 | — | row empty; first trade 19:59:55 $630.14 | 1376 pts, 12-09 21:00 → 12-10 19:59; night 180+236; prev close 653.69 |
| KRUS | Closed | $19.41 -0.95 · Dec 10, 2026 | — | row $19.38 -0.98 (-4.81%); first trade 19:30:02 $19.38 | 199 pts, 12-10 09:30 → 12-10 19:30; night 0+0; prev close 20.36 |
| ALTO | Closed | $2.935 -0.165 · Dec 10, 2026 | — | row $2.94 -0.16 (-5.16%); first trade 19:30:02 $2.94 | 258 pts, 12-10 07:47 → 12-10 19:30; night 0+0; prev close 3.1 |

Batch quote: AAPL $341.39 -10.88 `Market Closed` Dec 10, 2026; NVDA $125.51 -7.31 `Market Closed` Dec 10, 2026; TSLA $347.80 -1.22 `Market Closed` Dec 10, 2026; RIVN $11.015 +0.205 `Market Closed` Dec 10, 2026; KRUS $19.41 -0.95 `Market Closed` Dec 10, 2026; ALTO $2.935 -0.165 `Market Closed` Dec 10, 2026; SPY $703.43 -21.32 `Market Closed` Dec 10, 2026; QQQ $632.42 -21.27 `Market Closed` Dec 10, 2026.


### 21:40 Thu (Night Session)

`market-info`: marketIndicator: `PRE_MID_GT`, uiMarketIndicator: `Global Trading Session`, pmOpenRaw: `2026-12-10T21:00:00`, openRaw: `2026-12-11T09:30:00`, previousTradeDate: `Dec 10, 2026`, nextTradeDate: `Dec 14, 2026`, isBusinessDay: `True`

| Name | `marketStatus` | `primaryData` | `secondaryData` | `post` table | `rs` read |
| --- | --- | --- | --- | --- | --- |
| AAPL | Global Trading Session | $340.53 -0.90 · Dec 10, 2026 9:40 PM ET · real-time | $341.39 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:56 $341.2 | 21 pts, 12-10 21:00 → 12-10 21:20; night 21+0; prev close 341.43 |
| NVDA | Global Trading Session | $124.39 -1.18 · Dec 10, 2026 9:40 PM ET · real-time | $125.51 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:59 $125.15 | 21 pts, 12-10 21:00 → 12-10 21:20; night 21+0; prev close 125.57 |
| TSLA | Global Trading Session | $342.90 -4.97 · Dec 10, 2026 9:40 PM ET · real-time | $347.80 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:59 $346.37 | 22 pts, 12-10 21:00 → 12-10 21:21; night 22+0; prev close 347.87 |
| RIVN | Global Trading Session | $10.91 -0.10 · Dec 10, 2026 9:39 PM ET · real-time | $11.015 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:54 $10.9397 | 11 pts, 12-10 21:00 → 12-10 21:21; night 11+0; prev close 11.01 |
| SPY | Global Trading Session | $700.73 -2.77 · Dec 10, 2026 9:41 PM ET · real-time | $703.43 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:58 $702.82 | 22 pts, 12-10 21:00 → 12-10 21:21; night 22+0; prev close 703.5 |
| QQQ | Global Trading Session | $626.83 -5.77 · Dec 10, 2026 9:41 PM ET · real-time | $632.42 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:55 $630.14 | 21 pts, 12-10 21:00 → 12-10 21:20; night 21+0; prev close 632.6 |
| KRUS | Global Trading Session | $19.38 -0.98 · Dec 10, 2026 7:30 PM ET · real-time | $19.41 · Closed at Dec 10, 2026 4:00 PM ET | row $19.38; first trade 19:30:02 $19.38 | no chart (null) |
| ALTO | Global Trading Session | $2.94 -0.16 · Dec 10, 2026 7:30 PM ET · real-time | $2.935 · Closed at Dec 10, 2026 4:00 PM ET | row $2.94; first trade 19:30:02 $2.94 | no chart (null) |

Batch quote: AAPL $340.55 -0.88 `PRE_MID_GT` Dec 10, 2026 9:42 PM ET; NVDA $124.17 -1.40 `PRE_MID_GT` Dec 10, 2026 9:42 PM ET; TSLA $342.60 -5.27 `PRE_MID_GT` Dec 10, 2026 9:42 PM ET; RIVN $10.91 -0.10 `PRE_MID_GT` Dec 10, 2026 9:42 PM ET; KRUS $19.38 -0.98 `PRE_MID_GT` Dec 10, 2026 7:30 PM ET; ALTO $2.94 -0.16 `PRE_MID_GT` Dec 10, 2026 7:30 PM ET; SPY $700.74 -2.76 `PRE_MID_GT` Dec 10, 2026 9:42 PM ET; QQQ $626.70 -5.90 `PRE_MID_GT` Dec 10, 2026 9:42 PM ET.


### 01:30 Fri (Night Session)

`market-info`: marketIndicator: `POST_MID_GT`, uiMarketIndicator: `Global Trading Session`, pmOpenRaw: `2026-12-10T21:00:00`, openRaw: `2026-12-11T09:30:00`, previousTradeDate: `Dec 10, 2026`, nextTradeDate: `Dec 14, 2026`, isBusinessDay: `True`

| Name | `marketStatus` | `primaryData` | `secondaryData` | `post` table | `rs` read |
| --- | --- | --- | --- | --- | --- |
| AAPL | Global Trading Session | $341.81 +0.38 · Dec 11, 2026 1:29 AM ET · real-time | $341.39 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:56 $341.2 | 256 pts, 12-10 21:00 → 12-11 01:30; night 173+83; prev close 341.43 |
| NVDA | Global Trading Session | $124.30 -1.27 · Dec 11, 2026 1:30 AM ET · real-time | $125.51 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:59 $125.15 | 271 pts, 12-10 21:00 → 12-11 01:30; night 180+91; prev close 125.57 |
| TSLA | Global Trading Session | $343.89 -3.98 · Dec 11, 2026 1:30 AM ET · real-time | $347.80 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:59 $346.37 | 270 pts, 12-10 21:00 → 12-11 01:29; night 180+90; prev close 347.87 |
| RIVN | Global Trading Session | $10.88 -0.13 · Dec 11, 2026 1:29 AM ET · real-time | $11.015 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:54 $10.9397 | 105 pts, 12-10 21:00 → 12-11 01:29; night 71+34; prev close 11.01 |
| SPY | Global Trading Session | $700.63 -2.87 · Dec 11, 2026 1:31 AM ET · real-time | $703.43 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:58 $702.82 | 266 pts, 12-10 21:00 → 12-11 01:29; night 177+89; prev close 703.5 |
| QQQ | Global Trading Session | $627.6239 -4.9761 · Dec 11, 2026 1:31 AM ET · real-time | $632.42 · Closed at Dec 10, 2026 4:00 PM ET | row empty; first trade 19:59:55 $630.14 | 271 pts, 12-10 21:00 → 12-11 01:30; night 180+91; prev close 632.6 |
| KRUS | Global Trading Session | $19.38 -0.98 · Dec 10, 2026 7:30 PM ET · real-time | $19.41 · Closed at Dec 10, 2026 4:00 PM ET | row $19.38; first trade 19:30:02 $19.38 | no chart (null) |
| ALTO | Global Trading Session | $2.94 -0.16 · Dec 10, 2026 7:30 PM ET · real-time | $2.935 · Closed at Dec 10, 2026 4:00 PM ET | row $2.94; first trade 19:30:02 $2.94 | no chart (null) |

Batch quote: AAPL $341.93 +0.50 `POST_MID_GT` Dec 11, 2026 1:32 AM ET; NVDA $124.33 -1.24 `POST_MID_GT` Dec 11, 2026 1:32 AM ET; TSLA $344.18 -3.69 `POST_MID_GT` Dec 11, 2026 1:32 AM ET; RIVN $10.88 -0.13 `POST_MID_GT` Dec 11, 2026 1:29 AM ET; KRUS $19.38 -0.98 `POST_MID_GT` Dec 10, 2026 7:30 PM ET; ALTO $2.94 -0.16 `POST_MID_GT` Dec 10, 2026 7:30 PM ET; SPY $700.73 -2.77 `POST_MID_GT` Dec 11, 2026 1:32 AM ET; QQQ $627.80 -4.80 `POST_MID_GT` Dec 11, 2026 1:32 AM ET.

