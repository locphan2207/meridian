# Overnight: the Night Session and what Meridian shows

Status: **proposal, for the owner's approval.** Nothing here is built.
Probed 10–11 December 2026. Raw answers are in the appendix.

## 1. The question

The owner (10 December 2026): "the market is now 23 hour per day. I wonder if
our system handles that? We should have after hour price most of the time."

Since Sunday 6 December 2026 Nasdaq and NYSE Arca trade US equities 23 hours a
day, five days a week: a **Day Session 04:00–20:00 ET**, a pause 20:00–21:00,
and a **Night Session 21:00–04:00 ET**. The week opens Sunday 21:00 ET.

Short answer: **no, it does not.** Every layer of Meridian treats 20:00–04:00 as
a time when nothing trades. Nasdaq's public API does publish the Night Session
(section 3), so we throw away prices we already download.

## 2. Audit: where Meridian assumes nothing trades from 20:00 to 04:00

What each one does tonight, before any change. "Night" means 21:00–04:00 ET;
"pause" means 20:00–21:00.

### The extended print (the header's second line)

| Where | What it assumes | What happens at night |
| --- | --- | --- |
| `server/sources/nasdaq.ts:1170` `currentSession` | 04:00–09:30 is `pre`, every other hour outside the day is `post` | From 20:00 to 04:00 it asks for `markettype=post`, the evening's after-hours table. Nasdaq accepts no other value (section 3). |
| `server/sources/nasdaq.ts:1217` `extendedHours` | the table's trades are `pre` or `post` | Reads the post table all night, once a minute per open name. |
| `domain/extendedBasis.ts:154` `tableTradeTime` | a `post` trade's time belongs to the date of the close it follows | A 01:30 trade would be dated the previous evening, 22 hours early. |
| `domain/extendedPrint.ts:40–43, 89` `inExtendedSession` | `post` ends at 20:00 (`POST_CLOSE`), `pre` starts at 04:00 (`PRE_OPEN`) | Any trade from 20:00 to 04:00 is "outside its session" and dropped, from both the table and the chart read. |
| `server/sources/nasdaq.ts:906` `lastExtendedPoint` | extended points are 04:00–20:00 | Night points are skipped, so the chart read cannot supply the print either. |
| `domain/extendedPrint.ts:113` `extendedSessionDate` | no pre-market on a weekend | Sunday 21:00 onward is dated to Friday's close and every Sunday-night trade fails the date check. |
| `domain/extendedBasis.ts:84` `followsPrint` | from 16:00 to midnight a `post` print follows today's close | Correct for a Night Session trade before midnight. After midnight the close must be dated before today: also correct. The move's basis survives; only the print is lost. |
| `server/market.ts:271` `extendedHours` | the newer of table and chart, inside 04:00–20:00 | At night the header shows the 19:59 after-hours print until the chart read rolls to the next day, then nothing (section 3). |
| `domain/priceStamp.ts:222` `extendedStamp`, `terminal/QuoteHeader.svelte:136` | two sessions: a moon for after hours, a sunrise for pre-market | No word or icon exists for a Night Session print. |

### The 1D chart's grey line

| Where | What it assumes | What happens at night |
| --- | --- | --- |
| `server/sources/nasdaq.ts:822–836` `sessionAt` | a minute outside 04:00–20:00 is in no session | `intradayBars` drops every Night Session point. The `rs` read carries them: 372 for AAPL on the 10th, 21:00 on the 9th to 03:59 on the 10th. |
| `domain/chart.ts:56–59, 312` `intradayDay` | the day's axis runs 04:00–20:00 at most | No room for 21:00–04:00, before or after the day. |
| `domain/chart.ts:239` `withExtendedPrint` | a print is folded only inside 04:00–09:30 or the close–20:00 | A night print would not be folded. |
| `routes/(app)/terminal/[[symbol]]/+page.svelte:196` | re-read the grey line each minute while the print is `pre` or `post` | `currentSession` says `post` all night, so the page re-reads a line that never grows. |

### Session words, cadence and caching

| Where | What it assumes | What happens at night |
| --- | --- | --- |
| `domain/session.ts` `sessionOf`, `sessionAt` | Nasdaq's four words, and the calendar's 04:00 pre-market open | The top bar says "Closed" from 20:00 to 04:00 (section 3 has what Nasdaq itself says). |
| `state/company.svelte.ts:55` | the print is live only while `pre` or `post` | Polls the record every 20 s all night because the session says `post`, for a print that cannot change. |
| `server/sources/nasdaq.ts:65, 277` `CLOSED_TTL_MS` | a quote that says "closed" cannot move overnight | Quotes are held five minutes. Correct for the headline, which is the regular close. |
| `domain/priceStore.ts:525, 549` `isLive`, `nextDue` | the tiers capture the close once and rest | No change needed: the headline is the regular close at every hour. |
| `domain/dayMove.ts:82` `clockSession` | regular 09:30–16:00 on weekdays only | Fallback only; unaffected. |

### Already regular-session only, and staying so

`server/intraday.ts` and `domain/fiveDay.ts` store and draw the regular session
(`intradaySession` keeps only unmarked bars). The map, the screener, breadth and the
rail's movers read the price store's regular-session basis. None of them should
take a night price. One trap for the build: `intradaySession` keeps every bar
that is *not marked*, so Night bars must be marked (section 4), never left unmarked.

### What production shows tonight

Read from meridianstock.app at 21:45 ET on Thursday 10 December, for AAPL:

- The headline is correct: $341.43, the close, −3.08%, `basis: "close"`.
- `/api/extended/AAPL` answers `{ session: "post" }` with no price. There is no night print, though Nasdaq has one.
- **`/api/bars/AAPL?range=1D` answers `[]`, and so does `/extended`. The 1D chart is
  empty from 21:00 until the pre-market.** At 21:00 the `rs` read rolls to the next trade date, which holds only
  Night Session minutes, and `intradayBars` drops every one of them. This
  regression was caused by the 23-hour schedule itself, before any feature work.
- The top bar says "Closed". `/api/overview` carries `status: "Global Trading Session"`, `sessionNow: "closed"`.

## 3. What Nasdaq publishes overnight

Probed at 12:35 (the Day Session), 20:30 (the pause), 21:40 and 01:30 (the
Night Session), for AAPL, NVDA, TSLA, RIVN, SPY, QQQ and two thin names, KRUS
and ALTO. About forty requests a probe, one a second.

| Read | Day Session | Pause, 20:00–21:00 | Night Session |
| --- | --- | --- | --- |
| `market-info` indicator | "Market Open" | "Market Closed" | **"PRE_MID_GT"**, shown as "Global Trading Session" |
| `market-info` calendar | today's day; `pmOpenRaw` is **21:00 the evening before** | unchanged | rolls to the next trade date at 21:00 |
| `quote/info` `marketStatus` | "U.S. Trading Session" | "Closed" | **"Global Trading Session"** |
| `quote/info` `primaryData` | the live price | the close, a bare date | **the night print**, `isRealTime: true`, stamped to the minute ("Dec 10, 2026 9:40 PM ET") |
| `quote/info` `secondaryData` | none | none | the regular close, "Closed at Dec 10, 2026 4:00 PM ET" |
| batch quote `marketStatus` | "Market Open" | "Market Closed" | **"PRE_MID_GT"**, a word `sessionOf` does not know |
| batch quote price | live | the close | **the night print**, with its time |
| `extended-trading` `pre` / `post` | as before | as before | **no night trades.** `post` still ends at 19:59; `pre` is the morning's |
| `extended-trading` other values | `overnight`, `night`, `globex`, `ah`: **400** "Bad or No parameter" | | |
| chart `rs` | the whole trade date: **21:00 the evening before** → now | the whole day, 21:00 → 19:59 | the new trade date: **night minutes only**, about **20 minutes behind** |

The findings that decide the design:

1. **The night print exists, keyless, from the same reads we already make.** The
   quote page and the batch quote carry it with a minute stamp, and the `rs` chart carries the
   minutes. Nothing new needs to be fetched, and no new source is needed.
2. **It is not in the extended-trading table**, the source the header's print comes from today.
   Nasdaq accepts no third `markettype`.
3. **Nasdaq dates the Night Session to the *next* trade date.** The calendar's
   pre-market opens at 21:00 the evening before, and the `rs` read rolls at 21:00.
4. **Nasdaq measures the night move from the official close** (`chartPrevClose`,
   $341.43 for AAPL), not the last sale (`secondaryData`, $341.39). Meridian's headline close
   is already $341.43, so a move computed from it agrees with Nasdaq's.
5. **A thin name with no night trade keeps its last trade, at that trade's time.**
   KRUS read $19.38 at "7:30 PM" at 21:40. The stamp is the trade's time, not the time of
   asking, so a print can be placed and labelled by its own time.

## 4. Proposal

What does not change: the headline stays the last regular close and its move at
every hour, and so do the map, the screener, breadth, the rail's movers and 5D.
The night price is an extended print. It sits on the header's own line with its own trade time and
is measured from the regular close the headline shows.

### 4.1 The session model: a third extended session, `night`

`ExtendedSession` becomes `'pre' | 'post' | 'night'`. The Eastern clock, on
the Monday-to-Friday week that opens Sunday 21:00:

| ET | Session | The header's second line |
| --- | --- | --- |
| 04:00–09:30 | `pre` | the pre-market print (as now) |
| 09:30–16:00 | regular | nothing (as now) |
| 16:00–20:00 | `post` | the after-hours print (as now) |
| 20:00–21:00 | pause | the after-hours print, still labelled after hours, at its 19:59 time |
| 21:00–04:00, Sun 21:00 onward | `night` | the night print; before the first night trade, the after-hours print stays |
| Fri 20:00 – Sun 21:00 | none | Friday's after-hours print, as on a weekend today |

**A third session, not a longer `post` or an earlier `pre`.** Each extended
session has its own source, its own basis date and its own words, and the reader
should be able to tell an evening trade from a 2 a.m. one. Stretching `post` to 04:00 would
also stretch `tableTradeTime`'s dating, which is already wrong after midnight.

**Measured from the last regular close, the headline's own.** Before
midnight that is today's close. After midnight, and on Sunday night, it is the last
close before today (Friday's on Sunday night). This is `followsPrint`'s rule
for `post`, which already holds. Nasdaq's own change is not used, as for
after hours. The official close is the basis, the same $341.43 Nasdaq
measures from.

**Where the print comes from.** In order:

1. `quote/info` `primaryData`, when `marketStatus` names the Night Session and the
   stamp's time falls inside it. `secondaryData` must also carry "Closed at", so
   the close it follows is dated. The stamp carries its own date and minute,
   Eastern ("Dec 10, 2026 9:40 PM ET"), so the print is placed exactly. This read is already
   made for every open name and held 30 seconds.
2. The `rs` chart's newest night minute, about 20 minutes behind. It counts only
   when the quote read fails or answers no night print, and never when it is
   older than (1).

CLAUDE.md records that `primaryData` after hours once held the regular close
under the current minute (TSLA, 5 November 2026). That is why after hours reads the
trades table. Overnight there is no table, so the guard is the cross-check:
`primaryData` is taken only when its stamp has a time inside the night window
*and* is not newer than the time of asking. Where the chart has a night minute,
the two must lie within that minute's band. A price that fails any check is absent,
never shown undated (`extendedPrint`'s rule).

### 4.2 The header's as-of line and icon

`extendedStamp` gains the night label: "Last overnight trade 1:28 AM EST, from
Nasdaq's quote", and the same "· refreshes every …" tail. The icon is the
owner's choice (section 5). The proposal is **stars**, the night sky, beside the
moon (after hours) and the sunrise (pre-market), drawn in the same muted ink.
The print itself keeps the body ink and its move's colour, per the owner's
10 November rule. At 390px the line is the same length as the after-hours one, so
nothing reflows.

### 4.3 The 1D chart

The regression comes first. From 21:00 the `rs` read is the next trade date,
and the chart must say so rather than go blank.

- `sources/nasdaq.ts` `sessionAt` marks 21:00–24:00 (on the previous calendar
  date) and 00:00–04:00 as `night`. `intradayBars` keeps them and
  `intradaySession` still drops every marked bar, so 5D and the
  collection are untouched.
- `domain/chart.ts` `intradayDay` treats `night` like `pre`: drawn only
  **before the regular session has a bar**, as one grey line through
  night and pre-market. The axis then runs **21:00 → 16:00**, the way a pre-market
  morning runs 04:00 → 16:00 today. The previous close is the dashed baseline. Once the
  session opens, the night and pre-market fall away and the day draws exactly as
  now. A day with no night trade (KRUS, ALTO) draws as now.
- 20:00–21:00: the day stays drawn, as the read still serves it.
- From 21:00 until the first night minute (the chart runs about 20 minutes
  behind), or all night for a name nothing traded in, the read is empty. The chart says "No trades since the
  close", over the previous close's line. That is truthful, where a blank chart looks broken.

The cost is that from 21:00 a reader no longer sees that day's session on 1D,
because Nasdaq no longer serves it. 5D still holds it for the names the intraday store covers.
Section 5 gives the alternative.

### 4.4 The top bar

`sessionOf` learns "PRE_MID_GT" and "Global Trading Session" as `night` (the
quote page's word from 21:00. In the day session it says "U.S. Trading
Session", so the pair is unambiguous; until now "Global" was deliberately left
unknown). `sessionAt` reads the calendar's `pmOpenRaw` (21:00 the evening
before) as the night's open. `sessionWord` prints **"Overnight"**, one word
like "After-Hours", which fits the 390px bar. The pause stays "Closed".

### 4.5 Refresh cadence

- The night print: the quote read's 30-second hold. `quote()` already holds 30 s
  for any status `sessionOf` does not read as `closed`. The page polls its 20 s, and the as-of line
  states the slower of the two, as today.
- The grey line: re-read once a minute while the print is `night`, the existing
  timer with its condition widened. The read is 20 minutes behind, so every five minutes
  would lose nothing. A one-line choice, left at a minute to reuse the timer.
- `currentSession()` stops answering `post` from 20:00 to 04:00, so the page
  stops polling a print that cannot change during the pause.

### 4.6 Sunday night

The week opens Sunday 21:00 ET. `extendedSessionDate` and `tableTradeTime`
treat Saturday and Sunday as having no session; they learn that Sunday from 21:00 is
`night`, measured from Friday's close (the last close before today, which
`followsPrint` already requires). Friday after 20:00 has no Night Session.
Not probed: Sunday evening and a holiday's eve. Both need a live check on the
first Sunday after the build; section 6 lists it.

### 4.7 The price store and the rail stay as they are, with one guard

The store holds the regular session's price, and the rail and every reduction
read it. **They do not carry the night price** (section 5 has the alternative). One fix is needed anyway:
the batch quote's night word "PRE_MID_GT" must read as a non-regular session.
Read as unknown, a night sweep (a restart, or a 15-minute resettle) records no
captured close, so `nextDue` sweeps at full cadence all night. The rows would then carry
no `lastClose`, and a headline could go to a dash. With the word mapped to
`night`, `parseWatchlist` treats the rows as outside the session: the close is the
price less its change (Nasdaq's official close, as the headline uses). `closeDateOf`
must date that close by the session it follows, not by the stamp's calendar date, which
after midnight is the next day.

### 4.8 What is deliberately not proposed

- No source other than Nasdaq's public reads. Nothing is spoofed and no key is used.
- No night move in the map, screener, breadth, movers or Signal Read.
- No night bars in 5D or the intraday store.
- Nothing synthesised for 21:00 to the first trade: absent is absent.

## 5. Decisions for the owner

1. **Show the night print at all?** Recommended: yes, as above. The alternative is "show
   nothing overnight and say so": fix only the empty 1D chart and the session
   word, and the as-of line reads "Overnight trading isn't shown".
2. **Its label and icon.** "Overnight" with stars (recommended), or Nasdaq's own
   "Night Session", or "Global Trading Session" (too long for the bar).
3. **1D overnight.** (a) Follow Nasdaq's trade date: from 21:00, the night
   line, and an honest empty state until it trades (recommended; no new storage).
   (b) Keep the day's regular session on 1D until 04:00, from the intraday store
   for the ~620 names it holds, at 15-minute resolution and with no grey line, while
   other names read (a). Mixed resolution, two paths.
4. **The rail.** Recommended: unchanged, the close only. The alternative is a
   small night move under each fast-tier row, which needs the store to sweep the fast tier
   all night, about 1 request a second to Nasdaq, all night.
5. **Measured from the official close or the last sale?** Recommended: the official close the
   headline already shows ($341.43), which is Nasdaq's own basis too.
