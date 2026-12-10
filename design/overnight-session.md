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
