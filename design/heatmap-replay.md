# Market map replay

Status: **approved** (owner, 6 November 2026), with all eight decisions in
section 7 as recommended. Design only;
no product code. Figures marked **measured** were taken on 6 November 2026
between 03:00 and 03:40 ET from a dev server on the memory driver, in a cloud
container (not production's address), reading Thursday 5 November's session
while Nasdaq's chart feed still served it. **Calculated** figures follow from
the code's constants; **estimates** say how they were reached.

## In plain language

The map shows one moment: today's move, or the last session's close. The owner
asked for the day as a film — the S&P 500 from the open to the close, tile
colours changing as the session went.

The data for that already exists for every finished session. Since October the
app has stored each session after the close, at fifteen-minute closes, for the
`5D` chart, and its population starts with every S&P 500 member. Thursday's
session, read by hand for this proposal, held all 503 members with all 26
fifteen-minute prices each.

So the recommendation is:

- **Phase 1 — replay a finished session.** Pick one of the last six sessions,
  press play, and the map steps from 09:45 to the close in 26 frames, colours
  easing, no tile moving. No new upstream, no new database write; one small
  field added to the document the 16:20 run already writes.
- **Phase 2 — replay today, so far** (optional). The price store samples its
  own S&P 500 prices every fifteen minutes in memory. No requests, ~0.1 MB,
  lost on a restart and said so.

## 1. The problem, and three ways to solve it

A frame is "every member's move at time *t*". Replaying a session needs
roughly 500 names × the frames, and Nasdaq's chart feed answers one name and
**one session** a request: the current or the last, never an earlier one
(`domain/intraday.ts`). The upstream cannot be asked for last Tuesday at all.

| | Owner's 1: read Nasdaq per name when a reader opens replay | Owner's 2: the price refresher saves the map's prices every hour | **Recommended: replay the stored intraday sessions** (+ phase 2 in-memory today) |
| --- | --- | --- | --- |
| Sessions it can show | **Only the one the feed is serving** — today, or the last session until 04:00 next day | From the day it ships, as long as kept | The newest six stored (calculated: `READ_SESSIONS` = 6); phase 2 adds today |
| Frames a session | 26 (any resolution) | **7** (10:00 … 16:00 on the hour) | 26 (14 on an early close) |
| Nasdaq requests | **503 a replay** (measured population); ~101 s for 518 names at the collection's pace (measured), longer at the readers' half of the gate | 0 (reads the price store) | **0** |
| Gate risk | Half the Nasdaq gate for ~100 s per reader; two readers starve the terminal; a burst is what earns the 403 cool-down | None | None |
| Database writes a day | 0 | 7 new documents (est. ~6 KB each), a new collection and TTL | **0 new** — one field on the existing daily write, est. +9 KB on a 97 KB document |
| Database reads a replay | 0 | 1 | 0 marginal: the newest six sessions are already held in `cache.ts` for 10 min for `5D` (≤ 864 document reads a day worst case, shared with `5D`) |
| Server memory | 503 chart reads × up to 942 minute points each in `cache.ts` (measured: BRK.B's read carried 942) — tens of MB, and it evicts the 2,000-entry cache | ~6 KB × 7 | 0 new (packs already cached); ~80 KB per derived replay; phase 2 ~105 KB (calculated: 503 × 26 × 8 bytes) |
| Latency to first frame | ~100 s | One document read | Memory when `5D` has warmed the cache; one six-document query cold (est. under a second) |
| Second copy of a session | — | **Yes**: a session stored twice, once from the batch quote and once from the chart feed, which differ by a few hundredths of a point (measured below) | No |

**Option 1 cannot replay any day but today**, and costs a full collection run
per reader. **Option 2 is close to right** — it reads the price store and makes
no request — but at seven frames the film is seven slides, and it stores a
second, coarser copy of each session that the intraday collection already
stores at four times the resolution. Its in-session idea survives as phase 2,
at fifteen minutes and in memory, for the one session nothing else holds yet:
today's.

## 2. Data

### Where each frame comes from

`intradaySessions/{YYYY-MM-DD}` is one packed document per session, written by
`POST /api/ingest/intraday` at 16:20 ET and topped up at 20:20
(`server/intraday.ts`). Each row is a name's 26 fifteen-minute closes, `-` for a
bucket with no print. Bucket *i* starts at 09:30 + 15*i* and holds the **last
print before it ends** (`downsample`), so it is the price **as of 09:45 + 15*i***.

A frame is stamped at its bucket's end: 09:45, 10:00 … 15:45, and the last
frame is the close.

**Measured, 5 November:** the run read 518 names (15 funds, all 503 members,
0 recent) in 101 s, stored 518, recorded 0 gaps, and wrote 96,811 bytes.
All 503 members had 26 of 26 buckets.

### The basis: move since the previous close

**Recommended: each frame is the move from the previous session's official
close**, the same basis as the live map, the terminal headline and every other
"day move" on screen. Three reasons:

1. The last frame then *is* the map after the close — same price store, same
   figure — so replay ends where the map already is.
2. "Since the open" cannot be computed from the store: bucket 0 is the price at
   09:45, not the opening print, and nothing stores the open.
3. A reader recognises it. The gap at the open is part of the day's story:
   on 5 November AMD was already 10.6% down and TSLA 8.0% by 09:45 (measured),
   and a since-open map would start both near flat.

### How the previous close is found — the one change to storage

The stored document has no previous close. The tempting substitute is the
previous stored session's last bucket, and it is wrong twice: the oldest stored
session has no predecessor, and the last bucket is the last print before 16:00,
not the closing auction.

**Measured**, last bucket against the official close, for 502 members on 5
November (one, BF.B, had no dated close in the store): median difference in the
day's move 0.022 points, 90th percentile 0.084, max 0.556 (ABNB); seven names
over 0.25 points, which is nearly two steps of the heat scale (one step is
0.15 points). A replay built that way ends on a frame that disagrees with the
map beside it.

So **the 16:20 run stamps each row with the price store's previous close and
official close** for that session, when the store holds them dated to it
(`closeDate` = the session). Zero requests: the store already holds both for
every member (measured: 502 of 503 dated the next morning; `prevClose` is on
the snapshot today). Stored as a separate field, not a 27th and 28th column,
because `unpackSession` drops any row whose width is not the session's, and an
old reader must keep reading new documents:

```
bases: ["AAPL 349.51 344.17", "BRK.B 579.09 572.33", …]   // symbol, previous close, close
```

Estimated +9 KB a session (~18 bytes × 518). The 20:20 run fills bases the 16:20
run could not, without a request. A row with no base is drawn uncoloured in
every frame — absent, never measured from a guess. To confirm in
implementation: that the store's capture is dated by 16:20 (the 20:20 run is
the backstop either way).

Frames 1…25 are `bucket / previous − 1`; **the last frame is the official close's
move**, so it equals the map.

### Missing prices, early closes and holidays

- **A bucket with no print** (measured: none among 503 members on 5 November) is
  drawn with the last print before it — the price *as of* that frame is the last
  trade, which is also what the live map shows for a name that has not traded
  for a minute. Never carried across sessions, never before the session's first
  print (uncoloured until then). Storage keeps its `null`; this is a display
  rule (decision 6).
- **A name whose read failed** is in the document's `gaps` and drawn uncoloured
  in every frame, counted in the caption.
- **A session stored without the index.** If State Street fails at ingest, the
  run stores funds and recent names only, and the members are **not** listed in
  `gaps` (they were never in the population). So "missing" is computed against
  the membership, never trusted from `gaps`. Rare: membership is served stale
  for a week.
- **Early close.** `closeMinute` 780: 14 frames, 09:45 … 13:00. The scrubber
  spans that session's own frames and the readout says "Early close".
- **Holidays.** No document, so no entry in the picker. No calendar needed.

### Membership, weights and share classes

- **Today's membership and weights for every replayed session** (recommended).
  The layout is today's map, tile for tile, so switching from live to replay
  moves nothing. A name added since the session was not collected for it and is
  uncoloured; a name dropped since is not drawn. Across six sessions that is a
  handful of names at a rebalance. The caption says so plainly: "today's
  members and weights; colours from the Nov 5 session" (decision 5).
- **Share classes are separate members, separate rows.** Measured: GOOG/GOOGL,
  FOX/FOXA and NWS/NWSA are each two members with two weights; BRK.B and BF.B
  keep State Street's spelling, and Nasdaq's chart feed answers to it (both
  read with 26 buckets). No translation is needed.
- **Sector averages and breadth per frame** are the same weighted reduction as
  the live map. Today that reduction is in `server/tape.ts`; it moves to
  `domain/heat.ts` so both modes call one function.

## 3. Wire

Two routes, beside the existing `/api/bars/[symbol]/sessions`:

```ts
// GET /api/map/sessions — which sessions can be replayed
export interface ApiMapSessions {
  /** false: this build keeps no sessions (memory driver), as on ApiIntradayHistory. */
  durable: boolean;
  /** Newest first. Only sessions with bases. */
  sessions: { date: string; closeAt: string; frames: number }[];
}

// GET /api/map/sessions/2026-11-05 — one session as frames
export interface ApiMapReplay {
  /** `YYYY-MM-DD`, the exchange's calendar. Never shifted for the reader. */
  date: string;
  durable: boolean;
  /** 'stored' for a finished session; 'live' for phase 2's today. */
  origin: 'stored' | 'live';
  /** Minutes between frames. 15. */
  interval: number;
  /** Each frame's instant with the exchange's offset; the last is the close. */
  frames: string[];  // ["2026-11-05T09:45:00-05:00", …, "2026-11-05T16:00:00-05:00"]
  /**
   * Each current member's move from the previous close at each frame, in
   * percent to two places. null before the name's first print. A member with
   * no row has no moves at all: see `missing`.
   */
  moves: Record<string, (number | null)[]>;
  /** Current members with no row: not collected, failed, or no base. */
  missing: string[];
  /** When the run that wrote the session finished. */
  collectedAt: number;
}
```

- **Numbers, not strings**: moves are numbers; frames are ISO instants with
  their offset, as `ApiIntradayPoint.at` is.
- **Reject, don't default**: a date that is not `YYYY-MM-DD` is a 404; a
  well-formed date with no stored session (a holiday, expired, never collected)
  is a 404 in our words ("no stored session for 2026-11-07"). A store that does
  not answer is a 502 in its own words, never an empty replay.
- **Weights, sectors and names are not on this wire.** The page already has them
  from `/api/overview`; replay only overlays moves on the same rows.
- **Cost a replay:** two requests (list, then one session), zero upstream
  requests. **Measured** body for 5 November: 79,136 bytes of JSON, 26,150
  gzipped.
- **Caching:** the server derives a session's replay from the packs `latest()`
  already holds (10 min, keyed by `readVersion`, so an ingest is seen at once)
  and caches the derived body on the same key. The edge holds it 5 minutes
  (`max-age=300, swr=600`), shorter than the server, as the sessions route does.
  Phase 2's live body: `max-age=60`.

## 4. The UI at the map

A **Replay** button sits beside the legend in the map's header. It opens a
transport row under the header; **Live** closes it. The URL carries the state —
`/map?session=2026-11-05&at=1045` — so a link opens on the frame.

```
 Market map · S&P 500 · Replay · Thu, Nov 5
 (sentence for the frame shown — figures in this sketch are illustrative)
 ┌──────────────────────────────────────────────────────────────────────┐
 │ [Nov 5] [Nov 4] [Nov 3] [Nov 2] [Oct 30] [Oct 29]              Live ✕ │
 │  ▶  ‹ ›  ●━━━━━━━━━○──────────────────────────────  10:45 AM PST       │
 │          6:30 AM                                     1:00 PM            │
 └──────────────────────────────────────────────────────────────────────┘
 [ the treemap, today's layout, this frame's colours ]
```

- **Session picker:** a chip per stored session, newest first, the exchange's
  date ("Thu, Nov 5"), never shifted. Phase 2 adds "Today" first.
- **Transport:** play/pause, step back/forward, a scrubber with one stop per
  frame, and the frame's time. Keys: Space plays, ← → step, Home/End jump.
  Opening replay lands **on the last frame, paused** — the map the reader just
  left — and Play starts from the first frame. Nothing plays on its own.
- **Frame interval: 15 minutes**, every stored frame. Playback is one frame per
  600 ms, a session in about sixteen seconds; no speed control in v1.
- **The time** is the reader's clock (`readerClock`), its zone named: "10:45 AM
  PST". The session's date is the exchange's. When a frame's instant is another
  day for the reader, the time takes their date ("6:00 AM GMT+9, Fri, Nov 6")
  while the chip still says Thu, Nov 5. The scrubber's ends are labelled on the
  reader's clock too. The last frame reads "Close · 1:00 PM PST".
- **The eyebrow** says what the colours are: "Market map · S&P 500 · Replay ·
  Thu, Nov 5". The caption: "colour by the move from the Nov 4 close at each
  frame · today's members and weights · 2 without a move".
- **The sentence** is `mapSentence` over the frame shown, when paused or
  scrubbed. While playing it holds the line "Replaying Thu, Nov 5, open to
  close" rather than rewriting itself 26 times in 16 seconds (decision 8).
- **Tiles** keep their keys (sector name, symbol) and their rectangles; a frame
  changes only `pct`. The tile's % label changes with the frame and never
  animates.

### Phone, 390 px

The map already scrolls a 980 px canvas. The session chips go in the header,
which scrolls away (a pick-one list marked `data-sideways`). The transport is
**one slim strip pinned to the bottom of the view**, above the bottom bar: play
(44 px), the scrubber, and the time. It is the control of what is being
scrolled through, which is the "one slim strip that earns it" the phone rule
allows; nothing else is pinned.

```
 ┌──────────── 390 ────────────┐
 │ Market map · Replay · Nov 5 │
 │ [Nov 5][Nov 4][Nov 3][Oc→   │  ← scrolls sideways, then away
 │ ┌─────────┬──────┬────┐     │
 │ │  NVDA   │ MSFT │AAPL│     │
 │ │ −2.10%  │−0.8% │+.3%│     │
 │ ...  980 px canvas ...      │
 ├─────────────────────────────┤
 │ ▶ ●━━━━━○────────  10:45 AM │  ← pinned strip, 44 px
 ├─────────────────────────────┤
 │  bottom bar                 │
 └─────────────────────────────┘
```

### Motion, and what it is allowed to be

Replay is the one view whose content *is* change over time, so it has to say
which rule it moves under.

**It is rule 1, a change the reader chose.** A frame changes only because the
reader pressed play, dragged the scrubber, pressed a key or picked a session —
never on a poll. Replay bodies are static: the tape's 20-second refresh does
not touch them. Against the standing bar ("earn it against the route change"),
playback is more like a view change than a tab: each frame replaces the whole
map's reading, and the reader asked to watch exactly that.

What moves, and how:

- **Colour only.** In replay mode a tile's background eases between frames over
  `--dur-tick` (380 ms) on `--ease`, shorter than the 600 ms frame so each
  frame is held still before the next. The live map keeps snapping.
- **Position never.** Layout is from weights, which do not change between
  frames. No tile, sector block or label moves.
- **Digits never animate.** The % label snaps per frame.
- **The sector blocks' arrival fade does not replay.** Blocks and tiles are the
  same keyed elements in live and replay mode, so entering replay updates them
  rather than remounting them.
- **Reduced motion:** colours snap; play still steps frames, because the frame
  sequence is the content the reader asked for, not decoration. The scrubber's
  thumb does not glide.

**Turned down:** autoplay on opening; looping; tiles resized by intraday market
cap (positions would move); sectors re-ordered by the frame's leaders; count-up
digits; a flash on a tile that crossed zero; per-tile trails or sparklines; a
speed slider; sound.

## 5. Degrading honestly

| Situation | What the reader sees |
| --- | --- |
| Fewer than six sessions stored (fresh deployment, or bases not yet stamped) | Only the sessions there are. The first is replayable after the first 16:20 run once phase 1 ships; sessions stored before it have no bases and are not offered |
| No session at all, `durable: true` | Replay button present; the transport says "No session stored yet — the first is kept after today's close" |
| `durable: false` (memory driver) | No Replay button: this build keeps no sessions. In dev, a hand-run ingest makes one replayable until restart |
| Store did not answer (502) | `ErrorPanel` in the transport row, in the store's words; the live map is untouched |
| A name not collected, failed, or without a base | Uncoloured with an em dash, as an unpriced tile is today, counted in the caption |
| A name with no print yet at a frame | Uncoloured until its first print |
| Phase 2, server restarted mid-session | Frames before the restart are absent: the scrubber starts at the first frame held and the readout says "from 11:30 AM — earlier frames were lost in a restart" |

## 6. Phase 2: today, so far

Until 16:20, today's session is in no document. The price store already sweeps
every member every 20 s in the session. At each fifteen-minute boundary it keeps
each member's move from the fast tier's last answer at or before the boundary:
up to ~20 s old, and from the batch quote rather than the chart feed.

- **Cost:** 0 requests, 0 writes, ~105 KB (calculated; 503 × 26 doubles).
- **Gaps stay gaps:** a restart loses the frames before it; a failed batch leaves
  its names' frames empty, never repeated.
- **Never stitched:** today is all-sampled until the 16:20 run stores the
  session, then all-stored. The two differ by hundredths of a point (the
  measured gap between feeds above is the same order), so a reader replaying
  today at 16:25 may see a tile one step different from 16:15. `origin` on the
  wire says which.

## 7. Decisions (owner approved each as recommended, 6 November 2026)

1. **Basis.** Move from the previous close (recommended) or from the open
   (needs an opening price stored; hides the gap).
2. **How far back.** The newest six sessions, already cached (recommended), or
   lengthen retention to ~30 days for ~21 sessions (est. +1.5 MB stored: ~14 more documents of ~106 KB, still
   one write a day, one more document read per older session).
3. **Frame interval.** 15 minutes, all 26 frames (recommended), or 30.
4. **Speed.** 600 ms a frame, about 16 s a session, no control (recommended).
5. **Membership.** Today's membership and weights for every session
   (recommended), or store each session's weights in its document.
6. **A bucket with no print.** The last print carried forward within the
   session for display (recommended), or uncoloured for that frame.
7. **Phase 2.** Build the in-memory today replay after phase 1 ships
   (recommended), or wait for the 16:20 run.
8. **The sentence while playing.** Hold a fixed line and describe the frame when
   paused (recommended), or rewrite every frame.

## 8. Plan

**Phase 1** — replay finished sessions.

| # | Task | Where |
| --- | --- | --- |
| A | Frames from a pack and its bases: instants, moves, carry within the session, early close, missing against membership. Lift the sector average and breadth reduction out of `tape.ts`. Tests | `domain/mapReplay.ts`, `domain/heat.ts` |
| B | Stamp `bases` at ingest from the price store; 20:20 fills missing bases; additive pack/unpack; tests; measure a real document | `domain/intraday.ts`, `server/intraday.ts` |
| C | `ApiMapSessions`, `ApiMapReplay`; the two routes; derived-body cache | `data/api.ts`, `server/mapReplay.ts`, `routes/api/map/sessions/` |
| D | Replay state, the transport, the map page in replay mode, the 390 px strip, colour easing under `data-replay`; `check:ui` phone pass; design README Motion entry; CLAUDE.md | `state/replay.svelte.ts`, `map/ReplayBar.svelte`, `(app)/map/+page.svelte` |

B ships first and alone: it starts stamping bases a day or more before anything
reads them, so the picker has sessions on the day D lands. A, C and D follow
in parallel.

**Phase 2** — today, so far.

| # | Task | Where |
| --- | --- | --- |
| E | The fifteen-minute sampler over fast sweeps, pure frame rules and tests; the store's hook | `domain/sessionFrames.ts`, `server/prices.ts` |
| F | The route answers today with `origin: 'live'`; the "Today" chip; restart notice | `server/mapReplay.ts`, `map/ReplayBar.svelte` |

## Where this proposal disagrees with the brief

- **"No new storage"** is not quite reachable: without the previous close stored
  with each session, every frame is measured from the wrong base and the last
  frame disagrees with the map (median 0.022, max 0.556 points, measured). The
  fix is one field on the existing write, no new document or request.
- **The run takes ~101 s**, not ~85 (measured, 518 names); `server/intraday.ts`
  says ~105, CLAUDE.md says ~85.
- **Six sessions, not six to eight.** Storage keeps six to eight; the read path
  caches the newest six, and replay should offer those.
- **Option 2 does not add a second price source** — it reads the price store —
  but it stores a second, coarser copy of each session from a different feed.
- **Option 1 cannot show a past session at all**; the feed serves one.
- **`gaps` does not list members when State Street failed at ingest**; replay
  counts missing names against the membership instead.
