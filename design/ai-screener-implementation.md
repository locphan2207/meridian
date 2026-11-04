# Screener AI search: implementation companion

This is the implementation companion to [`ai-screener.md`](ai-screener.md), the system design.
It predates the Google Cloud design of 4 November 2026: it still describes
Claude Haiku 5.5 over Anthropic's API, an API key in VM metadata and that
model's cost. Where the two differ (the model, authentication and cost above
all), `ai-screener.md` wins.

Status: **proposed** (4 November 2026), for issue #125. Not built. The
product design is the canvas linked from the issue (four boards: Ask,
Results, Partly readable, Phone at 390px), which was read in full for this
document. Where this design differs from a board, the difference is called
out where it comes up and collected in section 15. Every claim about current
code cites the file it was read from. Figures marked **measured** were taken
on 4 November 2026 between 04:40 and 05:00 UTC (late Tuesday evening in New
York, market closed), against this repository's own dev server and the live
upstreams. Figures marked **estimate** say how they were reached.

## In plain language

A reader types what they want ("stocks bigger than $20B that are up a lot
today"). The server sends that sentence, and nothing else, to a small Claude
model. The model returns structured filters, not prose: `market cap > $20B`,
`move ≥ "big"`, `when: today`. Our own code then checks every part of that
answer, turns vague words into the thresholds we chose ("a lot" means 3%),
works out from the market's own status which session "today" is, and sends
the filters back. The browser runs them over the screener's rows exactly as
it runs the chips today. The reader sees the filters before the table and can
edit or remove any of them. Anything in the sentence that cannot become a
filter is shown as unread, with a reason. Nothing is dropped silently.

The model never sees a price, a date or a row. It cannot decide the
calendar, invent a column or write a sentence that appears on screen. Every
word on screen comes from tables in `lib/domain/`.

Recommended model: **Claude Haiku 5.5** (`claude-haiku-5-5`). It is
estimated at **$0.0002–0.0006 a search** and **$4–13 a month at 1,000
searches a day**, behind a per-address throttle, a daily spend ceiling, a
280-character cap and a cache of identical sentences. With no API key
configured the screener still works: the chips and the filter editor build
the same filters by hand, and the page says sentences are not read on this
server.

Two things the design takes for granted are not true of the screener today,
and both need fixing first (section 6):

1. **The screener's population is the 250 largest listings, and the smallest
   was $70.5B (measured).** "Over $20B" matches every row; "under $10B"
   matches none. The design's size examples do not discriminate in this
   population.
2. **Dividend yield is missing for NYSE listings.** In a measured batch of 40
   rows, 8 had a yield, and every one of the 8 is Nasdaq-listed. None of the
   NYSE dividend payers in the batch had one: MS, CAT, IBM, MCD, ABT, GS, WFC
   and others. A filter like "yield above 3%" would quietly mean "Nasdaq-listed
   and yield above 3%".

---

## 1. What changes and what does not

**The table does not change.** It keeps the same twelve columns in the same
order (`ScreenerTable.svelte`), the same rows from `/api/universe`, the same
per-symbol columns from `/api/rows`, the same watchlist `+` and the same
click-through to the terminal. Phone and tablet widths keep dropping the same
columns (`ScreenerTable.svelte`, the `max-width` blocks at 1099, 1023 and
767), with one exception at 390px (section 12).

**The filters become general.** Today a filter is one of four fixed groups,
each a single-select enum (`Filters` in `domain/screenerQuery.ts`:
`sector`, `move: MoveFilter`, `size: SizeFilter`, `signal: SignalFilter`).
After this change a filter is a comparison on any column, or a set
membership on the three columns that are words: sector, consensus and
signal. Section 3 has the details.

**The chips become phrase suggestions.** Today `FilterBar.svelte` sets
`screener.move` and the other groups directly. On the Ask board a chip writes
a phrase into the prompt box ("up more than 3% today"), and six "Start from a
screen" cards fill the whole box. Chips no longer set filters. The `+ Filter`
control on the Results board is the direct way to build or edit a filter,
and it does not use the model.

**The filters run, not the sentence.** This is the design's own rule, and
the architecture is built around it:

- The server answers with filters, not with rows. The browser applies them
  through the same pure function the chips use (`screen()` in
  `domain/screenerQuery.ts`).
- The URL carries the filters, not the sentence (section 3.4). Opening a
  shared screen, going back, or reloading runs the filters again and costs
  no model call.
- Editing a pill changes the filter that runs. The sentence stays in the box
  as a record of what was typed, and the pill keeps the phrase it came from.

**No chat.** One prompt makes one screen. There is no follow-up turn and no
conversation state, and the model is called with exactly one user message
(section 4).

---

## 2. The pipeline

```
Ask box ──POST /api/screen/parse { prompt }──▶ routes/api/screen/parse/+server.ts
                                                 validate length · throttle · budget
                                                    │
                                     lib/server/screenParse.ts (composition)
                                       normalise ─▶ parse cache (prompt only) ─miss─▶ sources/anthropic.ts
                                                    │                                   (gate: api.anthropic.com)
                                                    ▼
                                    domain/screenRead.ts  readScreen(raw, prompt)
                                       untrusted JSON ─▶ ScreenRead | problems
                                                    │
                                    domain/screenRead.ts  resolveScreen(read, facts)
                                       facts = tape.overview(): session, lastSession, today (ET)
                                       notions ─▶ thresholds · when ─▶ session or unread
                                                    │
                                  200 ApiScreenParse { filters, sort, unread, asOf }
                                                    │
Results ◀── screener.apply(filters) ◀── screen(rows, filters, sort, dir)   (client, pure)
```

### Why this name and this shape

`POST /api/screen/parse`. The `screen` segment matches `lib/server/screen.ts`
and the screener's own vocabulary. The word "read" would be closer to the
design's "Read as", but it is already the product's name for Signal Read
(`/api/read`, `domain/signalRead.ts`), and two different "reads" one segment
apart would be confusing. "Parse" says exactly what the endpoint does: it
turns text into structure and fetches no market data.

It is a `POST` with a JSON body, not a `GET` with `?q=`, for three reasons.
First, the prompt is free text that a reader may consider private, and a
query string ends up in access logs and in the CDN's cache key. Second, the
answer depends on the session (section 5), so an edge cache keyed on the
text alone would serve Friday's "today" on Monday. Third, a miss costs money,
and a `GET` invites prefetchers and crawlers. The response is
`Cache-Control: no-store`. Caching happens in the server (section 7), where
the key can be chosen deliberately.

`GET /api/screen/parse` answers `{ available: boolean }`. The Ask board calls
it once on mount to decide between the prompt box and the manual editor
(section 4.4). It is `public, max-age=300`, because it changes only when the
server's environment does.

### 2.1 The wire, as it would sit in `src/lib/data/api.ts`

These types are additive. `api.ts` imports nothing, so the field and verdict
names are spelled out here, as `TapeSession` already is.

```ts
/* ---- Screener: a sentence read into filters ------------------------------ */

/** The columns a filter may compare. Keys of `ScreenerName`, units as stored. */
export type ScreenNumberField =
	| 'px'   // Last, USD
	| 'pct'  // Chg %, percentage points (+3 is up 3%)
	| 'cap'  // Mkt cap, whole USD (20e9 is $20B) — not billions
	| 'pe'   // P/E, trailing twelve months, a ratio
	| 'dy'   // Yield, percent
	| 'rsi'  // RSI(14), 0–100
	| 'ivr'; // IV rank against realised vol, 0–100

export type ScreenOp = '>' | '>=' | '<' | '<=';

/** Consensus words grouped as `CONSENSUS_RANK` in `domain/screenerQuery.ts` ranks them. */
export type ConsensusBand = 'buy' | 'overweight' | 'hold' | 'sell';

export type ScreenVerdict = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

/**
 * One filter, as the client runs it. Every number is in the unit the row
 * holds, already resolved: no vague word and no relative date reaches here.
 */
export type ApiScreenFilter =
	| {
			kind: 'compare';
			field: ScreenNumberField;
			op: ScreenOp;
			value: number;
			/** Compare |value| — "moving 5% either way". Only on `pct`. */
			abs?: true;
			/**
			 * On `pct` only: the `YYYY-MM-DD` session the move must belong to.
			 * The client refuses to run the filter against rows measured in
			 * another session (section 5).
			 */
			session?: string;
	  }
	| { kind: 'sector'; sectors: string[] }
	| { kind: 'consensus'; bands: ConsensusBand[] }
	| { kind: 'signal'; verdicts: ScreenVerdict[] };

/** Where a filter came from, for the pill's title and the explanation. */
export interface ApiScreenProvenance {
	/** The exact span of the prompt it was read from. Always a substring of `prompt`. */
	from: string;
	/**
	 * Set when the span was a vague word that our table turned into a number.
	 * The explanation sentence is written from this id, never by the model.
	 */
	notion?: ScreenNotion;
	/** Set when the span named a time ("today", "last Friday"), as resolved. */
	when?: { said: string; session: string };
}

export type ScreenNotion =
	| 'move-big'       // "a lot", "sharply", "hard"            → |pct| ≥ 3
	| 'size-mega'      // "mega caps"                           → cap ≥ $500B
	| 'size-large'     // "large caps", "big companies"         → cap ≥ $200B *
	| 'pe-cheap'       // "cheap", "low P/E"                    → pe < 15
	| 'yield-high'     // "high yield", "income"                → dy ≥ 4
	| 'rsi-oversold'   // "oversold"                            → rsi < 30
	| 'rsi-overbought' // "overbought"                          → rsi > 70
	| 'ivr-high';      // "options pricing a storm", "high IV"  → ivr ≥ 80
// * The thresholds are section 3.2's table and owner decision 3.

export interface ApiScreenSort {
	field: ScreenNumberField | 'sym' | 'sector' | 'cons' | 'verdict';
	dir: 'asc' | 'desc';
	/** Absent when the sort was not asked for and was derived (section 3.3). */
	from?: string;
}

export type ScreenUnreadReason =
	| 'multi-session'   // "this week", "over the past month"
	| 'past-session'    // a day that is not the session the screener holds
	| 'extended-hours'  // "pre-market", "after hours"
	| 'fundamentals'    // revenue, growth, margins, earnings beats
	| 'insiders'        // insider buying or selling
	| 'ownership'       // institutions, 13F, congress
	| 'opinion'         // "good management", "strong moat"
	| 'not-a-column'    // a figure the screener does not hold: volume, beta, float
	| 'not-a-screen';   // not a request for stocks at all

export interface ApiUnreadClause {
	/** The exact span, a substring of `prompt`. */
	text: string;
	reason: ScreenUnreadReason;
	/** For `past-session`: the session the words named, as we resolved them. */
	session?: string;
}

/** `POST /api/screen/parse` — 200. */
export interface ApiScreenParse {
	/** The prompt as received, trimmed. Every `from` and `text` is a substring of it. */
	prompt: string;
	filters: { filter: ApiScreenFilter; provenance: ApiScreenProvenance }[];
	sort?: ApiScreenSort;
	/** Clauses that are not filters. Non-empty means "partly readable". */
	unread: ApiUnreadClause[];
	/** The facts the dates were resolved against. Printed in the explanation. */
	asOf: {
		/** The tape's session at the moment of resolution. */
		session: TapeSession;
		/** `YYYY-MM-DD`: the session `pct` describes (today's when regular). */
		moveSession: string;
	};
	/** Provenance, per rule 2 of `design/README.md`: which reader read it. */
	reader: { model: string; cached: boolean };
}

/** `POST /api/screen/parse` — 422 when nothing in the prompt can become a filter. */
export interface ApiScreenUnreadable extends ApiError {
	code: 'unreadable';
	unread: ApiUnreadClause[];
}

/** `GET /api/screen/parse`. */
export interface ApiScreenParseStatus {
	available: boolean;
}
```

The explanation sentence ("'Today' is Friday 30 Oct, and the market is
closed, so the move is the last session's. 'A lot' was read as 3% or more.")
is **not** on the wire. It is `explainScreen(parse)` in `domain/screenRead.ts`,
written from `notion` and `when`, so it cannot disagree with the filters it
describes. The design's headline, "24 names match: over $20B, up 3% or more
on the last session.", is derived the same way on the client from the
filters and the count, exactly as the current header is derived
(`+page.svelte`, `sentence`).

### 2.2 What the model returns, and why it is not the wire

The model fills a narrower, symbolic schema. The server validates it and
resolves it into the wire above. The model answers in terms of *notions* and
*time references*, never thresholds or dates:

```ts
/** What the model is constrained to produce (`output_config.format`). Untrusted. */
interface RawScreenRead {
	filters: {
		field: 'px' | 'pct' | 'cap' | 'pe' | 'dy' | 'rsi' | 'ivr' | 'sector' | 'consensus' | 'signal';
		from: string;
		// exactly one of:
		compare?: { op: '>' | '>=' | '<' | '<='; value: number; unit: 'usd' | 'percent' | 'ratio' | 'points' };
		notion?: ScreenNotion;
		direction?: 'up' | 'down' | 'either'; // for move-big
		oneOf?: string[];                     // sectors, consensus bands, verdicts
		when?: RawWhen;                       // only on pct
	}[];
	sort?: { field: string; dir: 'asc' | 'desc'; from: string };
	unread: { text: string; reason: ScreenUnreadReason }[];
}

type RawWhen =
	| { ref: 'current' }                          // "today", "now", no time word at all
	| { ref: 'previous' }                         // "yesterday", "the session before"
	| { ref: 'weekday'; day: 1 | 2 | 3 | 4 | 5 }  // "last Friday", "on Friday"
	| { ref: 'date'; month: number; day: number; year?: number }
	| { ref: 'span'; unit: 'week' | 'month' | 'year'; n: number };
```

This split is the main safety property of the design, so the reasons are
listed here:

- **The model's answer depends only on the sentence.** It is given no date,
  no session and no prices, so its output for "up a lot today" is the same on
  any day. That makes the model call cacheable on the prompt alone
  (section 7). It also means a dated or market-state mistake cannot come from
  the model, because the model is never told the date or the market state.
- **Thresholds are ours.** "A lot" becomes 3% because `NOTIONS` in
  `domain/screenRead.ts` says so, and that table is tested and owned by the
  product. A model choosing 2.5% one day and 4% the next would put a
  different number under the same words, which is the failure "reject, don't
  default" exists to prevent.
- **Units are stated, then converted by us.** `value: 20, unit: 'usd'` is a
  validation failure, because no listing has a $20 market cap. The prompt
  asks for whole units (`20000000000`). `domain/screenRead.ts` checks each
  field's plausible range (cap 1e6–1e14, pct −100 to 1000, rsi and ivr 0–100,
  pe 0–10,000, dy 0–100, px 0–1e6) because JSON Schema in structured outputs
  cannot carry `minimum` or `maximum`. The SDKs strip those constraints and
  check them client-side, and we do not use an SDK (section 4.2). Market cap
  is the bug the current code already warns about: "a factor of a billion,
  and silently wrong if missed" (`screenerQuery.ts`, above `MEGA`).
- **No prose on screen comes from the model.** Unread clauses carry a reason
  id. The sentence under the Partly readable board ("Insider trades are read
  one name at a time, on the Ownership tab — not across the market.") is
  `UNREAD_COPY.insiders` in the domain, so the wording is reviewed text, not
  sampled text.

`readScreen(raw, prompt)` treats the model's JSON as untrusted input:

1. Parse it, then check the shape with a hand-written guard in the style of
   `unpackSession` in `domain/intraday.ts`, which returns `null` on anything
   unexpected. Structured outputs guarantee the shape, but we check anyway
   because the guarantee belongs to another system and the check is cheap.
2. Each `from` and `text` must be a substring of the normalised prompt (case-
   and whitespace-insensitive). A span the reader did not type is invented
   provenance, so the filter is rejected.
3. `sector` values must be in the live universe's sector list (`sectorsOf`,
   eleven names measured, Nasdaq's: `Finance`, not "Financials";
   `Telecommunications`, not "Communication Services"). The list is in the
   system prompt, and the check uses the list as it stands at validation.
4. Numbers must be finite and in range, with a unit that matches the field.
5. A filter that fails any check **becomes an unread clause** with its `from`
   span, if that span passed check 2, and the reason `not-a-column`. The rest
   of the answer stands, so one bad filter does not discard the reader's
   whole sentence. If no `from` survives, or the top-level shape is wrong,
   the whole answer is invalid (section 9).

---

## 3. `domain/screenerQuery.ts`: from four enums to any column

The module stays pure and keeps its docblock's argument. The universe and the
per-symbol columns arrive separately, and "absent means not-yet-known" holds
on every row (`toRow`, `HYDRATED_SORTS`, `loadedCount`).

### 3.1 The filter type

`Filters` (four groups) is replaced by `ScreenFilter[]`, the client-side twin
of `ApiScreenFilter` plus provenance and an origin:

```ts
export interface ScreenFilter {
	filter: ApiScreenFilter;
	provenance?: ApiScreenProvenance; // absent for one built by hand
	origin: 'sentence' | 'edited' | 'manual';
}

export function matches(row: ScreenerName, filters: readonly ScreenFilter[]): boolean;
export function screen(rows, filters, sort, dir): ScreenerName[]; // same sort rules as today
```

The rules `matches` follows:

- **AND across filters**, as today ("Filters are single-select per group and
  combine with AND"). Two filters on one field are allowed ("P/E above 10 and
  under 20"), and that is how a range is written.
- **A row with no value fails a comparison on that value.** A fund with no
  P/E is not a stock with a P/E under 15. Treating absent as passing would
  list it as cheap, and treating it as zero would do the same. This follows
  the existing sort's reasoning about absent values ("Treating absent as zero
  would rank every un-hydrated row as the cheapest stock on the screen").
- **Exclusions are counted.** A new `withheld(rows, filters)` returns, per
  field, how many rows were excluded because the value was absent rather
  than because it failed the test. Section 6 explains how the page states
  this. It is the comparison counterpart of `loadedCount`, which does the
  same job for sorts today.
- `consensus` matches on `consensusRank` (the existing `CONSENSUS_RANK`
  table: 0 buy, 1 overweight, 2 hold, 3 sell). `signal` matches `verdict`, the
  screener's own column. That column is not Signal Read (section 6.3).
- A `pct` filter with `session` set checks it against the rows' move session
  (section 5). On a mismatch, `screen` runs nothing and returns a reason
  instead: `stale-session`, "this screen was for Fri 30 Oct; the screener now
  holds Mon 2 Nov". The page offers to run it on the current session. This
  only arises from a saved or shared link (section 3.4).

`activeFilters` and `blockingFilter` stay and generalise from "drop this
group" to "drop filter *i*". The no-matches state keeps its rule: "name the
filter doing the damage and offer to drop that single filter — never just
'no results'".

### 3.2 Vague words: one table

```ts
export const NOTIONS: Record<ScreenNotion, { filter: (dir?: 'up' | 'down' | 'either') => ApiScreenFilter; reads: string }> = {
	'move-big':       { filter: (d) => moveAtLeast(3, d), reads: '3% or more' },
	'size-mega':      { filter: () => cmp('cap', '>=', 500e9), reads: '$500B or more' },
	'size-large':     { filter: () => cmp('cap', '>=', 200e9), reads: '$200B or more' },
	'pe-cheap':       { filter: () => cmp('pe', '<', 15), reads: 'a P/E under 15' },
	'yield-high':     { filter: () => cmp('dy', '>=', 4), reads: 'a yield of 4% or more' },
	'rsi-oversold':   { filter: () => cmp('rsi', '<', 30), reads: 'an RSI under 30' },
	'rsi-overbought': { filter: () => cmp('rsi', '>', 70), reads: 'an RSI over 70' },
	'ivr-high':       { filter: () => cmp('ivr', '>=', 80), reads: 'an IV rank of 80 or more' }
};
```

Where these numbers come from:

- 3% is the design's own reading of "a lot" (the Results board).
- $500B is the current `MEGA` constant and the design's "mega caps over
  $500B" chip.
- 70 is the threshold `toRow` already treats as overbought.
- 30, 15, 4% and 80 are the values in the design's cards and chips ("RSI
  under 30", "P/E under 15", "yielding over 4%", "IV rank above 80").

"Large" is the one I chose myself. In a population whose smallest name is
$70.5B, the usual $10B line for a large cap matches everything, and the
current `LARGE` constant of $120B is a band, not a floor. Owner decision 3.

Under this change `MoveFilter`, `SizeFilter` and `SignalFilter` disappear, and
`MEGA` and `LARGE` move into `NOTIONS`. The old chip groups were each one
notion or one membership filter, so nothing they could express is lost.

### 3.3 Sort

The model may return a sort only when the reader asked for one ("largest
first", "sorted by yield"). Otherwise `defaultSort(filters)` in the domain
picks it:

1. The first comparison filter's field, descending for `>`/`>=` and ascending
   for `<`/`<=`, with `abs` sorting on |pct|.
2. If there is no comparison filter, market cap descending, which is today's
   default (`sort = $state<SortKey>('cap')`).

So "up a lot today" sorts by Chg % largest first, as the Results board
shows, and "P/E under 15" sorts cheapest first. A derived sort carries no
`from`, and the Sort pill shows no "from" title. Sorting on a hydrated
column keeps today's disclosure (`partialSort`), which is now complete
once section 6's change lands.

### 3.4 State and the URL

`ScreenerState` (`state/screener.svelte.ts`) changes from four `$state`
groups to:

```ts
prompt = $state('');                      // the box; never what runs
filters = $state<ScreenFilter[]>([]);     // what runs
sort = $state<SortKey>('cap'); dir = $state<1 | -1>(-1);
parse = $state<Resource<ApiScreenParse>>(idle);  // the last answer, for the explanation
rows = $derived(screen(this.all, this.filters, this.sort, this.dir));
```

`apply(parse)` copies the answer's filters and sort into state. Editing a pill
replaces one element and marks it `edited`, which keeps its `from`.
`$derived` everywhere else, as now.

**The URL carries the screen.** Today nothing about a screen is in the URL
(`+page.svelte` reads no `searchParams`), so a screen cannot be shared or
returned to. After this change:

```
/screener?f=cap>=2e11~pct>=3.abs@2026-10-30~sector:Technology|Energy&s=pct.desc&q=<prompt>
```

- `encodeScreen` and `decodeScreen` are pure functions in
  `domain/screenUrl.ts`. Decoding rejects an unknown field, operator or
  sector with a reason rather than dropping the token ("reject, don't
  default"). The page then shows the Ask board with "This link's filters
  could not be read" and the prompt if there was one.
- The page syncs the URL into state on load, as the terminal route does with
  `selection` (CLAUDE.md, "Selection is not derived from the URL"). An
  `$effect` writes state back with `replaceState`, which is effect job 1:
  synchronising an outside system.
- `q` is display only. A shared link fills the box with the sentence and
  runs the filters, and no model call is made.

---

## 4. The model call

### 4.1 Provider and model: Claude Haiku 5.5

**Claude, because it is the project default** and the structured output
feature (`output_config.format`, a JSON schema the response must match) is
what this design leans on. **Haiku 5.5, because this is a short
classification task where latency is visible.** The output is a few hundred
tokens of JSON, the vocabulary is closed (ten fields, eight notions, nine
reasons), and the prompt is one sentence. A larger model is not needed for
correctness, and it would cost speed and money:

| | Haiku 5.5 | Sonnet 5.5 | Opus 5.5 |
| --- | --- | --- | --- |
| input / output, $ per MTok | 0.10 / 0.50 | 2.00 / 10.00 | 4.00 / 20.00 |
| est. cost a search (section 7) | $0.0002–0.0006 | $0.003–0.012 | ~2× Sonnet |
| fit | closed-vocabulary extraction | headroom if Haiku misreads | no reason here |

Settings: `effort: 'low'` with adaptive thinking left on. Haiku 5.5 thinks by
default, and the `medium` default spends latency on a task that does not need
it. If p95 misses the target in section 8, the next experiment is
`thinking: { type: 'disabled' }`, which Haiku 5.5 accepts at effort `high` or
below. Use `max_tokens: 1024` (estimated output is about 250 tokens). Use no
tools: the answer is constrained by `output_config.format`, not by a forced
tool call, which Sonnet 5.5 and Opus 5.5 reject with a 400. That keeps a
Sonnet fallback a one-line change.

The model id is a constant in `sources/anthropic.ts` and is reported on the
wire (`reader.model`). **It is chosen by measurement, not by this table.**
The recorded fixtures of section 10 double as an evaluation set: 40 prompts
with expected filters, scored on both models before launch. Haiku ships if it
gets every one of them right after validation. Owner decision 1.

### 4.2 How it is called: no SDK, through `http.ts`

`lib/server/sources/anthropic.ts` makes one `POST` to
`https://api.anthropic.com/v1/messages` with `x-api-key`,
`anthropic-version: 2026-10-21` and `content-type: application/json`. This
follows the precedent of `accounts/identity-gcp.ts` and
`billing/payments-stripe.ts`, which both call their provider's REST API by
hand ("everything this app needs is four form-encoded `POST`s and one HMAC,
and a dependency that ships a retry policy, a telemetry client and a pinned
HTTP stack is a large thing to take on for that").

There is a stronger reason here than in those two files: **the SDK would go
around the gate.** Every upstream request in this app goes through
`upstreamTagged` in `http.ts`, which uses the host's gate, the one-retry
policy (`RETRYABLE`), the per-call timeout and `UpstreamError`, which `failed()`
turns into `{ error, source, status }`. The SDK brings its own fetch, two
retries and a default ten-minute timeout. None of those would be counted or
bounded by our machinery.

Changes to `http.ts`:

- A `json` body option beside the existing `form` option (which sends a
  form `POST` for Wikidata). It sets `Content-Type: application/json`.
- A gate for `api.anthropic.com` in `GATES`: `{ concurrency: 4,
  ratePerSecond: 4, burst: 4, refusals: [429] }`. A 429 from Anthropic is a
  rate limit on our key, which is what a cool-down is for. A 529 (overloaded)
  is not a refusal, and it is neither retried nor cooled down (section 9). The
  cap of 4 in flight is also a spend-rate bound: a flood cannot have more
  than four paid calls open at once.
- `source: 'anthropic'`, `timeoutMs: 8000`, `maxBytes: 64 KiB`.

The layering in CLAUDE.md:

```
routes/api/screen/parse/+server.ts     validate · throttle · budget · respond
  lib/server/screenParse.ts            normalise · parse cache · resolve against the tape
    lib/server/sources/anthropic.ts    the one POST; the system prompt; the schema
      lib/server/{http,gate,cache}.ts
        lib/domain/screenRead.ts       readScreen · resolveScreen · explainScreen · NOTIONS · UNREAD_COPY
        lib/domain/screenerQuery.ts    matches · screen · withheld (client and tests)
```

The system prompt and the JSON schema live in `sources/anthropic.ts`, because
they are the vendor's request shape. Everything they refer to (field names,
notion ids, reason ids) is imported from `domain/screenRead.ts`, so a renamed
notion is a compile error in the prompt, not a silent mismatch.

The prompt is a fixed text, laid out stable part first for prompt caching:

1. The role.
2. The field table with units.
3. The notion list with example phrases.
4. The time-reference rules ("never compute a date; return the reference").
5. The unread reasons with examples taken from the issue's list.
6. The live sector list.
7. About eight worked examples.

The prefix carries `cache_control: { type: 'ephemeral' }`, and the reader's
sentence is the only user message, after the breakpoint. The sector list is
the one part that can change, and it changes only when Nasdaq renames a
sector.

### 4.3 Where the key lives

`ANTHROPIC_API_KEY` is set like every other variable, as its own VM metadata
key, `env-ANTHROPIC_API_KEY`, written by `release.sh` (`deploy/README.md`,
"Environment variables"):

```bash
ANTHROPIC_API_KEY=sk-ant-... ./deploy/release.sh
```

It is a spending credential, so it is the second key of the kind
`bootstrap.sh` already discusses for `STRIPE_SECRET_KEY`: carried in metadata,
"defensible at this size", and "the first thing to move once Secret Manager
is enabled here". It should move along with Stripe's. In the Anthropic
Console, the key should belong to a workspace dedicated to this deployment,
with a monthly spend limit set there. That limit is the outer bound, behind
the daily ceiling of section 7.

It is read through a `screenParseConfig()` in the style of `billingConfig()`
and `accountsConfig()`, in `lib/server/screenParse.ts`, on the server only.
The browser never sees the key or the model's raw answer.

### 4.4 With no key: the screener works, sentences are not read

Of the existing stances, the **history stance** fits: the memory driver is
"allowed in production", announces itself, and the panel says what it does
not have. The **accounts stance** (refuse to start under
`NODE_ENV=production`) does not fit, because nothing a reader owns is lost
without a key. The **billing stance** fits in part: it is right that with no
key the route answers 404, as `/api/billing/*` does.

So with no key:

- Startup logs one line: `screen parse: no ANTHROPIC_API_KEY — sentences are
  not read; the screener's filters still work`.
- `GET /api/screen/parse` answers `{ available: false }`.
  `POST` answers 404 `{ error: 'This server does not read sentences', code:
  'parse_off' }`.
- The Ask board replaces the prompt box with the filter editor (the Results
  board's `+ Filter`, opened). The chips set filters directly, as they do
  today, and a caption says "This server does not read sentences; build the
  screen from the filters." A fresh clone and `npm test` need no key, which
  is the rule SETUP.md opens with ("There is nothing you have to set up").

The screener must not become "a feature that stopped working on `git clone`"
(CLAUDE.md, Billing). The filters are the screener, and the sentence is a
faster way to write them.

### 4.5 What the first keyed upstream changes

Every market upstream today is keyless (SETUP.md's table: "Account: no, Key:
no" on every data row). This one is different in four ways, and each needs a
line in the docs:

1. **It costs money per request**, so the cache, the throttle and the ceiling
   are a budget, not politeness toward a free host.
2. **It can be revoked or exhausted**, so its failures need wording that does
   not blame Nasdaq or raise the stale banner (section 9).
3. **It sends the reader's text to a third party.** The page needs one line
   of disclosure under the box ("Your sentence is sent to Anthropic to be
   read into filters; nothing else is"). Log the prompt's length and hash,
   never its text. Owner decision 6.
4. **SETUP.md gains a row**: "Anthropic: reads screener sentences | yes |
   yes | per request | optional". `check:api` gains an opt-in check
   (section 10).

---

## 5. Facts the model cannot know: dates and sessions

**The model never decides the calendar.** It returns a `RawWhen` reference
and `resolveScreen` in `domain/screenRead.ts` turns that into a session or an
unread clause. The function is pure and takes facts as arguments:

```ts
interface ScreenFacts {
	session: TapeSession;    // the tape's session now
	lastSession?: string;    // YYYY-MM-DD of the last completed session
	today: string;           // YYYY-MM-DD on the exchange's calendar (America/New_York)
	weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
}
```

These facts come from reads the app already makes:

- `session` and `lastSession` are `tape.overview()`'s (`lib/server/tape.ts`,
  `sp500()`). The session is the prevailing session of the map's quotes, and
  `lastSession` is dated from a quote page's "Closed at" stamp. Both are on
  the wire as `MarketOverview.session` and `.lastSession` (`api.ts`). Measured
  just now: `session: "closed"`, `lastSession: "2026-11-03"`.
- `today` and `weekday` come from `easternOf(Date.now())` in
  `domain/intraday.ts`, which reads the exchange's calendar through `Intl`.
- `overview()` is cached and warmed every minute in market hours
  (`deploy/warm.sh`), so resolving costs no extra upstream read in practice.

**Which session the screener's `Chg %` describes.** It is the batch quote's
move (`parseWatchlist` in `sources/nasdaq.ts`), and `moveBasis` in
`domain/session.ts` already states what that is at each hour:

| Tape session | `pct` on a screener row | What "today" resolves to |
| --- | --- | --- |
| `regular` | today's move so far | today's session |
| `closed` (after 20:00 ET, weekends, holidays) | the last session's move | `lastSession` |
| `pre`, `post` | the move since the last close, flat where nothing has traded | `lastSession`, through `sessionPct` (below) |

The `closed` row was **measured**. At 04:46 UTC on 4 November, all 183
screener names that are also in the S&P 500 had exactly the same move as the
map's last-session join (the other 67 are not in the index). In `pre` and
`post` the batch quote's move is not the session's: `domain/lastSession.ts`
documents NVDA at +2.25% after hours on a day it closed −0.29%. So **the
pre- and post-market rows need a new field before the design's "today means
Friday's session" can be true at those hours.** `ApiUniverseRow` gains:

```ts
/**
 * Outside the regular session, the last completed session's move — the map's
 * join (`lastSessionMove`), applied to the screener's names. Absent during the
 * session, and absent where the join cannot establish it.
 */
sessionPct?: number;
```

It is computed in `tape.screenerUniverse()` from the same two reads and the
same dating the map uses (`nasdaq.screenerRows()`, `dating()`). Those reads
already cover every listing, not only the index, and are already cached, so
there is one join and one authority, not a second way of answering the same
question. A `pct` filter resolved to `lastSession` during `pre` or `post`
reads `sessionPct`. A row without one is withheld and counted (section 6).

**The resolution rules:**

| The words | `ref` | Resolves to |
| --- | --- | --- |
| "today", "now", no time word | `current` | `regular`: today. Otherwise: `lastSession`, and the explanation says so ("'Today' is Friday 30 Oct — the market is closed, so the move is the last session's.") |
| "yesterday", "last session" | `previous` | `regular`: the previous session, which the screener does not hold, so it is **unread** (`past-session`). Otherwise: `lastSession` if it is the ET calendar's previous weekday, else unread |
| "last Friday", "on Friday" | `weekday` | the most recent such weekday strictly before today (or today, if the session is closed and today is that day). Runs if it equals the session the move describes, else **unread** with that date |
| "October 30" | `date` | the same comparison, with the year inferred as the most recent past occurrence |
| "this week", "past month" | `span` | always **unread** (`multi-session`) |
| "pre-market", "after hours" | (no `when`; an unread clause) | **unread** (`extended-hours`): the screener holds a session's move, not an extended-hours one |

A holiday is handled without a calendar. "Last Friday" when Friday was
closed resolves to a date that is not `lastSession`, so the clause is unread
and its copy names the session the screener does hold: "The screener holds
Thursday 26 Nov's session only." The text does not guess the reason.

### 5.1 The Dates question: refuse other past dates, in v1

**Recommendation: refuse any date that is not the session the move column
describes, as an unread clause with the resolved date, as above.** "Last
Friday" works exactly when Friday is that session, which is the case the
design draws.

Does per-day history exist? Two stores were checked:

- **The 5D intraday store does not cover it** (`domain/intraday.ts`). It
  keeps fifteen-minute closes for about six to eight sessions
  (`INTRADAY_RETENTION_DAYS = 10`). Its population is the S&P 500 plus index
  funds and recent names (`planPopulation`), not the screener's 250, and 67 of
  the 250 are outside the index. Its last bucket is the last print before the
  close, not the official close. `5D` itself ends each session on the daily
  bar's close for that reason (`domain/fiveDay.ts`). It also records gaps
  rather than values. A daily move computed from it would be a different
  number from the one the map and the header show for the same session.
- **Daily closes do exist, per name.** `screenRow` in `lib/server/screen.ts`
  already reads `nasdaq.bars(sym, 400)` for every row it hydrates, and those
  are Nasdaq's daily closes. If section 6's recommendation lands (every
  universe row's columns kept warm), every name's daily closes are in
  `cache.ts` every hour. Moves for any past session and over several sessions
  ("down 10% this month") then become derived columns, with no new source.
  That is the cheap v2 path. It is out of scope for v1 because the issue puts
  multi-day history out of scope. Owner decision 5.

---

## 6. Per-symbol columns: P/E, yield, RSI, IV rank, consensus

### 6.1 How they load today, and what the whole universe costs

- The universe is `GET /api/universe` with no limit, so it serves
  `UNIVERSE_SIZE = 250` (`api.ts`; the route's default). **Measured:** 250
  rows, 50.6 KB, 1.3 s cold, all priced from the batch quote.
- The per-symbol columns are `GET /api/rows?symbols=`, at most 40 a request
  (`MAX_SYMBOLS`), for the top `HYDRATE = 40` rows of the current result
  (`state/screener.svelte.ts`).
- `screenRow` reads, per name: `nasdaq.assetClass` (1 request, cached 24 h),
  `summary` (1, 6 h), `valuation` (3: eps, forecast, dividends; 6 h),
  `targets` (2: target price, ratings; 6 h) and `bars` (1, 30 min). All of
  those are `api.nasdaq.com`. It also reads `cboe.quote` (1, different host).
  That is **8 Nasdaq requests per name** cold, plus the SPY benchmark once a
  batch. The whole row is cached an hour (`TTL_MS`), or two minutes if a read
  failed. SETUP.md's "5 reads per symbol" counts functions, not requests.

Against the Nasdaq gate (`NASDAQ` in `http.ts`: 8 in flight, 10 a second
after a burst of 10):

| | Nasdaq requests | at 10/s |
| --- | --- | --- |
| one cold batch of 40 rows | 320 | **measured 31.6 s** (rows 41–80); 7.6 KB; 6 ms warm |
| whole universe, cold | 8 × 250 = 2,000 | ~200 s (31.6 s × 250/40 ≈ 198 s) |
| whole universe, steady state, per hour | ~510 (estimate, below) | ~51 s of gate time an hour, 1.4% of its rate |

The steady-state estimate: each row refreshes hourly, which brings one bars
read (its 30-minute TTL has lapsed by then), so 250 an hour. The six 6-hour
reads come back once in six hours, which averages 250 an hour. The 24-hour
class read adds about 10. So 250 + 250 + 10 ≈ 510 Nasdaq requests an hour,
plus 250 to Cboe. This is cheap.

**The cold start is the problem, not the steady state.** The gate serves all
of `api.nasdaq.com` first in, first out. A reader whose screen needs P/E
across 250 names would put 2,000 requests ahead of every terminal quote and
company read on the server for over three minutes. The cache is in-process,
so every release starts cold.

### 6.2 Recommendation: keep the universe's columns warm, filter on what is loaded, and say so

**Server: one hourly warmer for the 250 rows' columns.** Add
`POST /api/ingest/columns`, with the same `INGEST_TOKEN` and the same shape
as the four collectors. It calls `screenRows` over the universe two rows at a
time rather than `CONCURRENCY = 5`, so at most about 16 Nasdaq requests are
queued ahead of a reader's request, about 1.6 s at the gate's pace. Add a
scheduler job, `deploy/warm-columns.sh`, hourly around the clock at minute
:07, and run it once from `release.sh` after a release. It stores nothing.
It is a warmer that needs a token only because it is not one cheap public
read. The cold run is about 200 s once an hour after a restart, and minutes
of mostly cache hits after that.

Why not have the browser load all 250 on demand? On a cold server that is
the three-minute queue in front of everyone else's quotes. With the warmer
it is free: 250 rows is seven cached `/api/rows` responses, about 48 KB
(7.6 KB × 250/40).

**Client: a filter or sort on a hydrated column hydrates every row that
passes the other filters**, not just the top 40. `screener.load()` requests
`rows.filter(passesUnhydrated).map(sym)`, at most 250, through the existing
`universe.request` queue, which batches 40 at a time on a microtask. Pages
without such a filter keep `HYDRATE = 40`.

**How the page says it**, following "absent means absent" and "degrade
honestly":

- **While columns are still landing**, which happens only on a cold server,
  the headline counts what is known. For example: "9 names match so far: P/E
  under 15 among the 120 of 250 with a P/E loaded." It updates as batches
  land. The count is never described as final while `universe.detailPending`
  holds. There is no animation. The figure is simply replaced, as polled
  figures are.
- **Once settled, rows without a value are withheld and counted**, using
  `withheld()` from section 3.1. For example: "18 names match. 19 of the 250
  have no P/E (funds and companies with losses) and are not included." The
  rows are not listed. A list of names that may or may not pass would be a
  guess, and the count is the disclosure.
- **The footnote's clause** "P/E, yield, RSI, IV and consensus load for the
  rows on screen" (`+page.svelte`) becomes "…load for every name a filter
  asks about".

### 6.3 Two gaps the AI search exposes, both to fix or disclose before launch

- **Yield is missing for NYSE listings.** In the measured batch, `dividendYield`
  was present for 8 of 40 rows: LRCX, TXN, AMGN, LIN, GILD, ADI, KLAC and PEP,
  all Nasdaq-listed. It was absent for MS, CAT, RTX, GS, WFC, IBM, MCD, ABT and
  other NYSE dividend payers. The likely cause is that Nasdaq's summary
  document carries the field only for its own listings. That is not
  confirmed. `valuation()` already reads `/quote/{sym}/dividends` for every
  row, which may answer for both exchanges. A yield filter that quietly means
  "Nasdaq-listed" is the kind of drift the `peTTM` fallback in `screen.ts` was
  written to remove. **Implementation step 3 investigates and fixes the
  source, or the yield filter ships with the withheld count, which would then
  read "the 207 with no yield".**
- **The Signal column is not Signal Read.** The issue says "the Signal Read
  verdict". The screener's `verdict` is `toRow`'s three-input rule (the day's
  move, RSI over 70, consensus), not `readFor`'s eleven checks
  (`domain/signalRead.ts`). Reading Signal Read for 250 names is
  `/api/read`'s five compositions per name, and that is not on the table for
  v1. So the model is told that "signal read" means the Signal column, the
  pill is labelled "Signal" (as the column header is), and the screen does
  not claim to be Signal Read. Owner decision 4.

### 6.4 The population floor

**Measured:** the screener's 250 run from $4.94T (AAPL) down to **$70.5B**,
median $125B. "Over $20B" (the issue's own example, and the Results board's
first pill) matches all 250. The design's "under $10B" chip matches none,
and so does "Stocks over $5B with IV rank above 80" as far as its size clause
goes.

**Recommendation: keep 250 for v1 and state the floor.**

- The Ask box's hint changes from "Reads price, move, size…" to also say
  "the 250 largest US listings, $70B and up".
- A size filter that every row passes gets an explanation clause ("every name
  the screener holds is over $20B").
- One that no row passes reaches the no-matches state, which names it.
- The size chips change to ones that split this population: "over $500B",
  "$100–200B", "under $100B".

Raising the population is the route's `limit` (up to 1,000). The costs: the
batch quote is 20 names a request (`BATCH_SIZE`), so 50 requests a minute for
1,000 names during market hours instead of 13; the columns warmer becomes
8,000 Nasdaq requests cold (about 13 minutes) and about 2,000 an hour; and
the payload grows fourfold. That is a product decision with a cost attached.
Owner decision 2.

---

## 7. Cost and abuse

The endpoint needs no sign-in, because nothing else in the screener does.
Four controls follow, in the order a request meets them.

1. **Length cap: 280 characters**, after trimming and collapsing whitespace.
   The longest prompt on the boards is 66 characters ("Stocks that dropped a
   lot last Friday and that insiders are buying"). A longer one is a 422
   (`code: 'prompt_too_long'`), before anything else, and an empty one is a 422
   `prompt_empty`. The textarea carries `maxlength` too. At about 4
   characters a token, 280 characters is about 70 input tokens (estimate).
2. **The parse cache.** The key is
   `parse:v{SCHEMA_VERSION}:{model}:{normalised prompt}`, where normalising
   means lowercasing, collapsing whitespace and stripping trailing
   punctuation. **The key does not include the session date**, because the
   model is never told it (section 2.2). "Today" is resolved after the cache,
   on every request, against the current facts. The cached model answer is
   valid for any day, and a cached "up a lot today" serves correctly on
   Monday. The TTL is seven days, and the cache is single-flight, so
   simultaneous identical prompts from the chips and cards make one call.

   **It needs its own store.** `cache.ts` is one module-level `Map` with
   `MAX_ENTRIES = 2000` and oldest-first eviction. A flood of unique prompts
   would evict quotes and company records, and turn an attack on a paid
   endpoint into extra load on Nasdaq. `cache.ts` therefore grows a small
   factory (`createCache({ maxEntries })`), and the module's default instance
   stays exactly as it is. The parse store is capped at 1,000 entries. Entries
   are about 1 KB, so about 1 MB. Version bumps and model changes miss the
   cache by construction.
3. **The throttle, counting misses only.** A cache hit costs nothing and is
   not counted. `throttle.ts` is generic but lives in
   `lib/server/accounts/`, which is meant to be the only code near
   credentials and private data. Code outside it should not import from it,
   so it moves to `lib/server/throttle.ts` unchanged, and accounts imports it
   from there. Each miss spends two buckets keyed on the client address that
   `accounts/index.ts` already resolves through `getClientAddress()`:
   `PARSE_PER_IP = { limit: 20, windowMs: 10 min }` and
   `PARSE_PER_IP_DAY = { limit: 150, windowMs: 24 h }`. The answer when either
   runs out is 429 `{ code: 'rate_limited' }` with `Retry-After`, as sign-in
   does. The throttle's own docblock applies: it is per process, which on one
   VM is the whole fleet.
4. **A daily spend ceiling.** After each call, `usage.input_tokens`,
   `cache_read_input_tokens`, `cache_creation_input_tokens` and
   `output_tokens` are priced with a table in `sources/anthropic.ts` and added
   to a counter for the UTC day. Once `SCREEN_PARSE_DAILY_USD` (default $2) is
   spent, misses answer 503 `{ code: 'parse_paused' }` with `Retry-After` to
   midnight UTC. Cache hits and the filter editor keep working, and the page
   says "Sentences are not being read until 00:00 UTC; the filters still
   work." The counter is per process and resets on restart. Behind it is the
   Console workspace's monthly limit (section 4.3), which does not reset.

**Tokens per call (estimate, from the prompt as specified in section 4.2):**

| part | tokens | how |
| --- | --- | --- |
| system prompt and schema | ~2,800 | ~300 for the role and rules, ~600 for fields and notions, ~400 for reasons, ~100 for sectors, ~1,000 for eight worked examples, ~300 for the schema |
| the sentence | ≤ 70 | 280 characters at ~4 per token |
| output: JSON | 120–250 | two to four filters with spans, one unread clause |
| output: thinking at `low` | 0–350 | assumed; to be measured by the live check |

**Per call on Haiku 5.5** ($0.10 input, $0.50 output per MTok; cache reads at
0.1× input; writes at 1.25×. The 2,800-token prefix clears the 512-token
caching minimum):

- Cached prefix: 2,800 × $0.01/M + 70 × $0.10/M ≈ **$0.000035** input.
- Output: 120–600 × $0.50/M = **$0.00006–0.0003**.
- **≈ $0.0001–0.00034 a call** with the prefix cached. Up to about $0.0006 on
  a cold prefix (2,870 × $0.10/M + 600 × $0.50/M). Rounded:
  **$0.0002–0.0006**.

On Sonnet 5.5 ($2 / $10 per MTok), the same shape is $0.003–0.012, roughly
15–20× more.

**A month at stated traffic.** These are assumptions, because the repository
holds no traffic figures. Assume 30% of searches are cache hits: chips,
cards and recent screens all produce repeated sentences. That leaves 70%
reaching the model, over 30 days:

| searches a day | model calls a month | Haiku 5.5 | Sonnet 5.5 |
| --- | --- | --- | --- |
| 100 | 2,100 | $0.4–1.3 | $6–25 |
| 1,000 | 21,000 | **$4–13** | $63–252 |
| 10,000 | 210,000 | $42–126 | $630–2,520 |

The arithmetic for the bold cell is 1,000 × 0.7 × 30 = 21,000 calls, and
21,000 × $0.0002–0.0006 = $4.2–12.6. The $2 daily ceiling allows at least
3,300 calls a day at the worst-case per-call price ($2 / $0.0006). That is
more than four times the 1,000-a-day assumption, and the most a runaway day
can cost is $2. Owner decision 7 sets the figure.

**Prompt injection** has nothing to steer. The model has no tools, sees no
data, and its only output is a schema-constrained object that `readScreen`
validates. Every span in that object must be a substring of the reader's own
sentence. The worst a crafted sentence can do is produce a strange screen for
the person who typed it.

---

## 8. Latency

**Target, from pressing Screen to filters shown:**

- **Cache hit: p50 under 100 ms.** The cost is resolution and a round trip.
- **Miss: p50 at most 1.5 s, p95 at most 3 s.** The hard timeout is 8 s
  (section 9).

These are targets, not measurements. Haiku-class latency for about 250 output
tokens, plus one round trip from a VM in `us-central1`, is the basis. The
first request with a new schema also pays a one-time compilation, which is
then cached for 24 hours. The live check in section 10 records real
p50 and p95 before launch, and the fallback in section 4.1 (thinking
disabled) is the first lever if the target is missed.

**Hide the wait by doing the market reads first.** The Ask board calls
`screener.load()` on mount, as the current page does, so by the time a
sentence is submitted the universe is usually in the browser, and applying
the filters is synchronous. A miss's 1.5 s is spent only on reading, never
on reading and then loading.

**The loading state**, consistent with `design/README.md`'s States table
("Skeletons, never spinners") and its Motion section (nothing new moves):

- The Screen button is disabled and reads "Reading…". There is no spinner,
  and the label is simply replaced.
- The Read-as row shows two or three `Skeleton` pills at pill size. That is
  the existing pending state with the existing shimmer, which reduced motion
  already turns off. It is not a new animation.
- The explanation line reads "Reading your sentence into filters…" in the
  caption style.
- The table below keeps the previous screen's rows until the new filters
  arrive, then is replaced in one go, with no row animation (the design
  forbids animating rows on sort, and replacing a result is the same act).
  On a first screen, with no previous rows, it shows the existing skeleton
  rows.

---

## 9. Failure states and their statuses

The status rules in CLAUDE.md ("A failure keeps its status") mean that 404 is
"no such thing" and does not alarm, and 502 is "the feed is down" and raises
the stale banner. A 502 from the parse route must **not** raise the
market-data stale banner, because the prices are fine. So the screener page
handles its parse failures locally, as a panel-scoped notice under the box,
in the route's words. That follows CLAUDE.md's "Errors are panel-scoped".

| Case | Status · body | What the page does |
| --- | --- | --- |
| No key on this server | 404 `{ code: 'parse_off' }` | The filter editor replaces the box (section 4.4) |
| Empty, or over 280 characters | 422 `prompt_empty` / `prompt_too_long` | Inline under the box, naming the limit |
| Throttled | 429 `rate_limited` + `Retry-After` | "Too many sentences from this address; try again in N minutes. The filters still work." |
| Daily ceiling spent | 503 `parse_paused` + `Retry-After` | As above, naming 00:00 UTC |
| Model refused or overloaded (5xx, 529), connection failed | 502 `{ error, source: 'anthropic', status }` in Anthropic's words | "The sentence reader is unavailable (Anthropic: Overloaded). The filters still work." The prompt stays in the box, and Try again resends it |
| Timeout (8 s) | 502, body status 504, as `http.ts` reports an aborted request | The same notice, "did not answer in 8 s" |
| Anthropic answered 429 (our key's rate limit) | 502, body status 429; the gate cools down 30 s and doubles to 5 min | The same notice. Requests during the cool-down fail at once, as Nasdaq's do |
| Output fails validation entirely (shape wrong, or no span is the reader's) | 502 `{ error: "The reader's answer did not validate: <first problem>", source: 'anthropic', status: 502 }` | The same notice. The failed answer is **not cached**, because "a failed read is never cached as an absent one", and a retry calls again |
| Some filters fail validation | 200. Each failed filter becomes an unread clause (section 2.2) | Partly readable |
| Nothing readable (every clause unread, or a refusal) | 422 `ApiScreenUnreadable` with the clauses | The Partly readable board without Run without it: "None of that can be screened", the clauses and their reasons, and Rephrase |
| Partly readable | 200, `unread` non-empty | The Partly readable board: the Read-as pills, the dashed unread pill, Rephrase or Run without it. **The table does not run until one of them is chosen** |

Two choices in this table need defending:

- **Partly readable is a 200, not a 4xx.** Part of the answer is a valid
  screen. The page withholds the table until the reader chooses Run without
  it, which is the design's rule ("nothing is dropped silently"), enforced in
  the UI that renders the choice.
- **Nothing readable is a 422, not a 404.** A 404 means "no such thing", but
  the sentence exists and was understood well enough to say why it cannot be
  screened. 422 is what `api/auth/reset/confirm` already answers for input
  that is well formed but cannot be acted on.

**Validation is tested at both levels** (section 10), and the client
re-checks too. `decodeScreen` and `apply()` run the same field and range
checks on what they receive, because the client also accepts filters from
the URL, which anyone can write.

---

## 10. Tests

**Vitest, no live model calls in CI**, in the style of the existing fixtures
(`src/lib/domain/fixtures/`, `src/lib/server/fixtures/`):

- **`src/lib/domain/fixtures/screen/*.json`**: about 40 recorded cases. Each
  holds `{ prompt, raw, expected }`, where `raw` is the model's recorded
  JSON and `expected` is the `ApiScreenParse` after validation, for a fixed
  `ScreenFacts`. The set covers:
  - every example in the issue and on the boards;
  - every chip and card;
  - each unread reason;
  - each notion, in both directions;
  - each time reference, on a weekday, a weekend, pre-market, post-market
    and a holiday;
  - adversarial cases: a span not in the prompt, a cap in billions, an
    unknown sector, an empty answer.
- **`domain/screenRead.test.ts`** checks, for each fixture, that
  `readScreen` + `resolveScreen` produce `expected` exactly. It also tests
  `explainScreen`'s sentences, the notion table, and date resolution in a
  table of (`when`, facts) → session or unread, including the week the clocks
  change (as `intraday.test.ts` does).
- **`domain/screenerQuery.test.ts`** extends the current suite: comparisons
  on each field, absent values withheld and counted, `abs`, sector, consensus
  and signal sets, AND, the derived sort, and `blockingFilter` over a list.
- **`domain/screenUrl.test.ts`**: round trips, and rejection of each bad
  token.
- **`server/screenParse.test.ts`** checks the route's behaviour against a
  fake `sources/anthropic.ts` in the style of the in-memory drivers:
  - the length cap answers before the throttle;
  - a cache hit spends no throttle bucket;
  - single-flight makes one call for two identical prompts;
  - the ceiling's 503;
  - an invalid answer is not cached;
  - the 404 with no key.
- **`server/sources/anthropic.test.ts`**: the request body (model, effort,
  `output_config.format`, `cache_control` on the prefix), and the pricing
  arithmetic from a recorded `usage` block.

**Recording** is a manual script, never part of `npm test`.
`scripts/record-screen.mjs` runs each fixture's prompt against the live model
with the real system prompt. It rewrites `raw` and prints a diff of
`expected`. A human accepts each change, which is how a prompt edit or model
change is reviewed. Run against Haiku and Sonnet, the same script is the
evaluation set behind section 4.1's choice. A full run is 40 calls,
about $0.02 on Haiku (estimate).

**`npm run check:api`: yes, opt in.** It already spends about 200 real
requests and never runs in CI (`scripts/README.md`). It gains a `screen`
group that runs only when `ANTHROPIC_API_KEY` is set and is skipped with a
line saying so otherwise. It posts five fixed prompts to `/api/screen/parse`
and checks three things: each validates, the filters match the fixture's
`expected`, and the timings, printed as p50 and p95. This is the check that
catches model drift between recordings, at about $0.003 a run.

**`npm run check:ui`** gains states from fixture responses: the Ask board,
Results, Partly readable, nothing readable, `parse_off`, and the pending
state. The `phone` suite covers 390px, and it fails on any unmarked
sideways scroll (section 12).

---

## 11. Recent screens

**Recommendation: mirror the watchlist.** Signed out, use `localStorage`.
Signed in, use the account store, with the first sign-in merging the local
list in rather than overwriting it. The watchlist does exactly this
(`state/watchlist.svelte.ts`: "debounces a whole-array `PUT` … when signed
in, or writes `localStorage` when not", and `mergeLocal`). Recent prompts are
one person's private data, and "`lib/server/accounts/` is the only code that
can read private data" is the rule that decides where they go. A prompt
history in any other store would break that rule.

- **What is kept:** the last 8 prompts, newest first, as text only
  (`MAX_RECENT_SCREENS` in `domain/account.ts`, beside `MAX_WATCHLIST`).
  Neither filters nor results are kept. A recent screen fills the box, as
  the board's `use: set(p)` does, and runs through the cache. "Today" then
  means today, which is what someone re-running "up a lot today" wants.
  A screen with edited pills is kept as its URL, which is a link. Named,
  saved screens are not in scope.
- **The store:** `StoredAccount` gains `screens: string[]` (`ports.ts`), both
  drivers write it, and `deleteAll` already erases the whole record.
  `PUT /api/me/screens` takes the whole array, as the watchlist list route
  does, for the same reason: order is part of the value, and a whole-array
  write is idempotent. A failed write is allowed to fail quietly, as
  preferences do, because a lost recent prompt costs nothing to retype.
- **Dedupe** on the normalised prompt, so running the same sentence twice
  moves it to the top.

The alternative is `localStorage` only, even when signed in. It is simpler,
and it means no prompt text is ever on our server. It is the right call if
the owner considers prompts too personal to keep. Owner decision 6.

---

## 12. Phone at 390px

The Phone board, checked against the rules in CLAUDE.md and
`design/README.md`, "What a dense row does":

- **The Read-as row wraps.** It is not marked `data-sideways`, and pills
  flow onto as many lines as they need (`flex-wrap`, as the board draws).
  This is right, because these pills are the screen itself, and a reader who
  cannot see the third filter has not been told what ran. The sort pill wraps
  with them. On the board each pill is 36px tall with a 32px remove button.
  The remove button's hit area should grow to 44px with negative margins, so
  the pill can keep its drawn height.
- **Provenance on touch:** there is no hover, so a tap on a pill opens its
  editor (a bottom sheet below 768, as the design's other sheets are). The
  first line of the sheet is "From 'up a lot today'". The title attribute
  stays for desktop.
- **The explanation** is one caption line under the headline, and wraps.
- **The table keeps four columns**: the name, Last, one figure column, and
  `+` (`ScreenerTable.svelte`'s `max-width: 767px` block keeps the name, the
  last, the move and the `+`). **One change: the figure column is the
  screen's sort field when that is not Chg %.** "P/E under 15" on a phone
  shows P/E in that slot, with the header changed in the same breath. This
  is answer 1, "drop the columns that are not the question", applied to the
  question the reader just asked. Showing Chg % beside a list filtered by
  P/E would hide the figure the list was chosen by. When the sort is Chg %,
  as on the board, nothing changes.
- **The Partly readable notice** stacks: its text, then the two buttons on
  one line, each at least 44px tall (the board draws 36px).
- **Suggestion chips** on the Ask board wrap within their group, as drawn.
  The five groups stack, and each group's label sits above its chips rather
  than beside them below 480px. It is not a sideways scroller, because each
  chip writes a phrase and none is a pick-one list.

The `phone` suite in `check:ui` covers the four states from fixtures. A
missing `data-sideways` or an overflowing pill row fails it.

---

## 13. Implementation plan

Each step is one PR, ships alone and leaves `main` working. The dependency
column says what must merge first. Steps with no dependency between them can
run in parallel sessions.

| # | Step | Files | Ships alone as | After |
| --- | --- | --- | --- | --- |
| 1 | **The general filter model.** `ScreenFilter[]`, `matches`, `screen`, `withheld`, `NOTIONS`, derived sort, `blockingFilter` over a list; `FilterBar` chips map to the new filters (no visible change) | `domain/screenerQuery.ts` (+ test), `state/screener.svelte.ts`, `screener/FilterBar.svelte`, `NoMatches.svelte` | the same screener on the new model | — |
| 2 | **`sessionPct`**: the last session's move on universe rows outside the session, through the map's join | `server/tape.ts`, `data/api.ts`, `domain/lastSession.ts` tests | a correct pre- and post-market caption and column option | — |
| 3 | **Yield for NYSE listings**: find whether `/quote/{sym}/dividends` answers it; fix the source or document the gap | `server/sources/nasdaq.ts` (+ test), `server/screen.ts` | a correct Yield column | — |
| 4 | **Throttle and cache plumbing**: `throttle.ts` moves to `lib/server/`; `createCache({ maxEntries })`; `http.ts` gets a `json` body and the `api.anthropic.com` gate | `server/throttle.ts`, `server/accounts/*`, `server/cache.ts` (+ test), `server/http.ts` (+ test) | nothing visible; accounts' tests unchanged | — |
| 5 | **Columns warmer and whole-result hydration**: `POST /api/ingest/columns`, `deploy/warm-columns.sh`, the `release.sh` call, and the client hydrating every passing row with the progressive sentence | `routes/api/ingest/columns/`, `deploy/*`, `state/screener.svelte.ts`, `state/universe.svelte.ts`, `(app)/screener/+page.svelte`, SETUP.md | full P/E, yield, RSI, IV and consensus sorts on today's screener | 1 |
| 6 | **The URL**: `encodeScreen`/`decodeScreen`, the load sync and the `replaceState` effect | `domain/screenUrl.ts` (+ test), `(app)/screener/+page.svelte` | shareable screens built from chips | 1 |
| 7 | **The reader's domain**: `RawScreenRead`, `readScreen`, `resolveScreen`, `explainScreen`, `UNREAD_COPY`, the 40 fixtures | `domain/screenRead.ts` (+ test), `domain/fixtures/screen/`, `data/api.ts` | tests only | 1 |
| 8 | **The route**: `sources/anthropic.ts` (prompt, schema, pricing), `server/screenParse.ts`, `routes/api/screen/parse/+server.ts`, config, ceiling, `record-screen.mjs`, the `check:api` group | those files (+ tests), `scripts/*`, `deploy/README.md`, SETUP.md, `.env.example` | a working endpoint, unused by the UI | 4, 7 (2 for `pre`/`post` resolution) |
| 9 | **The UI**: the Ask board (box, chips as phrases, cards, `parse_off` mode), Results (Read-as row, pill editor, explanation, sort pill), Partly readable, the phone layout, `check:ui` states | `screener/*` (new `AskPanel`, `ReadAs`, `FilterPill`, `UnreadNotice`), `(app)/screener/+page.svelte`, `state/screener.svelte.ts` | the feature | 1, 6, 8 (can start against 7's fixtures) |
| 10 | **Recent screens**: `localStorage`, `StoredAccount.screens`, `PUT /api/me/screens`, the merge on sign-in | `domain/account.ts`, `server/accounts/*`, `routes/api/me/screens/`, new `state/recentScreens.svelte.ts`, `AskPanel` | the board's "Your recent screens" | 9 for the UI; the server half in parallel |
| 11 | **Docs**: CLAUDE.md (a layering block, the first keyed upstream, the no-key stance), `design/README.md` History, README's known gaps | docs | — | 9 |

**Parallel lanes:** steps **1, 2, 3 and 4** can start at once. After 1,
steps **5, 6 and 7** can run in parallel. **8** needs 4 and 7. **9** needs
1, 6 and 8, though its components can be built against 7's fixtures while 8
is in review. **10's** server half can run beside 8 or 9.

A rough size: 1, 7, 8 and 9 are the large PRs. 2, 4, 5 and 6 are medium.
3, 10 and 11 are small, unless 3 finds that the yield needs a new read.

---

## 14. The issue's eight questions, answered

1. **Model and API.** Claude Haiku 5.5, through structured output, called
   over REST by hand through `http.ts` and its own gate, as Stripe and
   Identity Platform are. The key is `ANTHROPIC_API_KEY` in VM metadata
   beside Stripe's, in a dedicated Console workspace with a monthly limit.
   With no key, the filters work and sentences are not read.
2. **Endpoint shape.** `POST /api/screen/parse { prompt }` →
   `ApiScreenParse`: resolved filters with provenance, a sort, unread clauses
   with reasons, and the `asOf` facts. The model fills a symbolic schema
   (notions and time references). `readScreen` and `resolveScreen` in
   `lib/domain/` validate it and turn it into numbers and sessions. The client
   applies the filters through `screenerQuery.ts`, which becomes comparisons
   on any column.
3. **Per-symbol columns.** Keep all 250 rows' columns warm with an hourly
   tokened warmer: 2,000 Nasdaq requests cold, about 510 an hour after that.
   A hydrated-column filter loads every passing row, filters on the rows that
   have the value, and counts the ones withheld for lack of one.
4. **Cost and abuse.** A 280-character cap; a prompt-only cache in a separate
   store, with no date in the key because the model never sees a date; a
   throttle of 20 per 10 minutes and 150 a day per address, counting misses
   only; and a $2 daily ceiling. The estimate is $0.0002–0.0006 a search and
   $4–13 a month at 1,000 searches a day.
5. **Latency.** Cache hit p50 under 100 ms. Miss p50 at most 1.5 s, p95 at
   most 3 s, timeout 8 s. While reading, the button says "Reading…" and the
   Read-as row shows skeleton pills; no new motion.
6. **Dates.** The model returns references, never dates. The tape's session
   and `lastSession` resolve them. In v1, any day other than the session the
   move column describes is unread, with that date named. Per-day history
   does not exist in the 5D store, but the daily bars already read per row
   make it a cheap v2.
7. **Tests.** About 40 recorded model answers as Vitest fixtures, run through
   the real validator and resolver; the filter model, URL and route tested
   with no network; a manual recording script that doubles as the model
   evaluation; and an opt-in `check:api` group that runs only with a key.
8. **Saved screens.** Recent prompts only, the last 8: `localStorage` signed
   out and the account store signed in, merged on first sign-in, as the
   watchlist is.

---

## 15. Decisions for the owner

Each has a recommendation, and the rest of this document assumes it.

1. **The model: Haiku 5.5**, to be confirmed by the 40-prompt evaluation.
   Sonnet 5.5 if Haiku misreads, at about 15–20× the cost.
2. **The population: keep the 250 largest ($70.5B and up) for v1**, state
   the floor on the Ask board and change the size chips to ones that split
   it. The alternative is 1,000 names, at about four times the batch-quote
   traffic and a 13-minute cold columns warm.
3. **The thresholds behind vague words**: "a lot" 3%, mega $500B, large
   **$200B**, cheap P/E under 15, high yield 4%, oversold under 30,
   overbought over 70, high IV rank 80. Every one except "large" comes from
   the boards or the current code.
4. **Signal is the screener's column, not Signal Read**, and is labelled
   "Signal". Computing Signal Read for the whole population is not proposed.
5. **Dates: refuse in v1**, with the resolved date named. Past sessions and
   multi-session moves from the daily bars already read are a separate,
   cheap follow-up, if wanted.
6. **The reader's text**: send it to Anthropic with a one-line disclosure
   under the box. Log length and hash, never text. Keep the last 8 prompts in
   the account store when signed in, or, if prompts should never rest on our
   server, `localStorage` only.
7. **Spend: a $2 daily ceiling** in the server and a monthly limit in the
   Console workspace. Also choose who holds the Console account the key
   belongs to.
8. **The design boards change in four places**: the phone's figure column
   follows the sort; the size chips and the "over $20B" example change to
   discriminate in this population; the Partly readable buttons and pill
   remove targets reach 44px; and the Ask hint names the population.

## 16. Out of scope for v1

From the issue, unchanged:

- **New data sources**: revenue, multi-day history, insider activity across
  the market.
- **Any chat or follow-up conversation.** It is one prompt, one screen.

Also out, as decided above:

- **Signal Read across the population** (section 6.3).
- **Named, saved screens.** Only recent prompts are kept (section 11).
- **Moves from the 5D intraday store**, which is the wrong close for this
  purpose (section 5.1).
