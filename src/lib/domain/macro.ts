import { MINUS, NONE, monthDay, num, readerClock } from './format';
import { easternInstant, easternOf } from './intraday';

/**
 * The macro view's pure logic — the schedule, the sessions, the tiering.
 *
 * Everything here is a plain function over plain data, callable from a test or
 * a REPL, and it is where the two judgements this feature rests on live:
 *
 * **Which upstream is the authority for what.** The Federal Reserve publishes
 * its own meeting calendar years ahead; Nasdaq's release feed carries figures
 * for roughly a six-week window either side of today. They overlap on the
 * decision itself, so the schedule is only ever built from the Fed's own
 * dates and the feed is only ever read for numbers. The feed's `date=D`
 * answers for the day before D on a UTC−5 clock; `feedStamp` puts every row
 * on New York's day and time at the read, and the table beside it is the
 * evidence.
 *
 * **Which releases are worth drawing.** A day of the feed is fifty-odd rows and
 * most of them are bill auctions and weekly stock reports. Tiering is a real
 * editorial decision, so it is a named function with a test rather than a
 * filter buried in a component.
 *
 * Note what is *not* here: anything resembling a market-implied probability of
 * a cut. No free source publishes fed funds futures, and the plausible
 * substitutes — a curve-implied path, a spread rescaled to look like odds —
 * would be an invented number wearing a real one's clothes. The panel states
 * the gap instead. See `design/README.md` rule 2.
 */

/* ---- Dates ---------------------------------------------------------------
 *
 * All arithmetic runs on `YYYY-MM-DD` through UTC, never through a local
 * `Date`. A meeting on the 16th is on the 16th in Frankfurt too, and
 * `new Date('2026-09-16')` parsed as local midnight renders as the 15th
 * anywhere west of UTC — which is exactly the off-by-one this module exists to
 * keep out of the schedule.
 * ---------------------------------------------------------------------- */

/** `2026-09-16` -> epoch ms at UTC midnight. `NaN` for anything malformed. */
export function dayValue(iso: string): number {
	return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(`${iso}T00:00:00Z`) : NaN;
}

const DAY_MS = 86_400_000;

/** Epoch ms -> `YYYY-MM-DD`, in UTC. */
export function dayString(ms: number): string {
	return new Date(ms).toISOString().slice(0, 10);
}

/** 0 Sunday … 6 Saturday, in UTC. */
function weekday(iso: string): number {
	return new Date(dayValue(iso)).getUTCDay();
}

function iso(year: number, month: number, day: number): string {
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The `n`th `weekday` of a month — `nthWeekday(2026, 1, 1, 3)` is MLK Day. */
function nthWeekday(year: number, month: number, dow: number, n: number): string {
	const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
	const day = 1 + ((dow - first + 7) % 7) + (n - 1) * 7;
	return iso(year, month, day);
}

/** The last `weekday` of a month — Memorial Day is the last Monday of May. */
function lastWeekday(year: number, month: number, dow: number): string {
	const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const lastDow = new Date(Date.UTC(year, month - 1, last)).getUTCDay();
	return iso(year, month, last - ((lastDow - dow + 7) % 7));
}

/** Gregorian Easter Sunday. Good Friday is two days before it. */
function easter(year: number): string {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31);
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return iso(year, month, day);
}

/**
 * A fixed-date holiday moved off a weekend the way the exchange moves it.
 *
 * Sunday shifts forward to Monday; Saturday shifts *back* to Friday — except
 * for New Year's Day, where the NYSE simply trades on 31 December and takes no
 * holiday at all. That exception is why this returns `undefined` rather than a
 * date for one case.
 */
function observed(date: string, newYear = false): string | undefined {
	const dow = weekday(date);
	if (dow === 0) return dayString(dayValue(date) + DAY_MS);
	if (dow === 6) return newYear ? undefined : dayString(dayValue(date) - DAY_MS);
	return date;
}

/**
 * The days the US equity market is shut, for one calendar year.
 *
 * Ten holidays, and the list is stable — it has not changed since Juneteenth
 * was added in 2022. Half-days (the day after Thanksgiving, Christmas Eve) are
 * deliberately not here: the market is open, so they are sessions, and a
 * countdown that skipped them would be counting something other than sessions.
 */
export function marketHolidays(year: number): Set<string> {
	const out = new Set<string>();
	const add = (d: string | undefined) => {
		if (d) out.add(d);
	};

	add(observed(iso(year, 1, 1), true));
	add(nthWeekday(year, 1, 1, 3)); // Martin Luther King Jr. Day
	add(nthWeekday(year, 2, 1, 3)); // Washington's Birthday
	add(dayString(dayValue(easter(year)) - 2 * DAY_MS)); // Good Friday
	add(lastWeekday(year, 5, 1)); // Memorial Day
	add(observed(iso(year, 6, 19))); // Juneteenth
	add(observed(iso(year, 7, 4))); // Independence Day
	add(nthWeekday(year, 9, 1, 1)); // Labor Day
	add(nthWeekday(year, 11, 4, 4)); // Thanksgiving
	add(observed(iso(year, 12, 25))); // Christmas

	return out;
}

/** Whether the US equity market trades on this date. */
export function isSession(date: string): boolean {
	const dow = weekday(date);
	if (dow === 0 || dow === 6) return false;
	return !marketHolidays(Number(date.slice(0, 4))).has(date);
}

/* ---- The release feed's calendar -----------------------------------------
 *
 * Nasdaq's `/calendar/economicevents?date=D` does not answer for D. It answers
 * for **the day before**, on a clock fixed at **UTC−5 all year** — measured
 * 11 November 2026 against the agencies' own schedules:
 *
 * | Asked | Row | Published |
 * | --- | --- | --- |
 * | `2026-11-11` | Core CPI `08:30` | BLS, Tue 10 Nov, 08:30 EST |
 * | `2026-11-12` | MBA Mortgage Applications `07:00` | MBA, Wed 11 Nov, 07:00 EST |
 * | `2026-11-07` (a Saturday) | Nonfarm Payrolls `08:30` | BLS, Fri 6 Nov, 08:30 EST |
 * | `2026-10-30` | GDP `07:30` | BEA, Thu 29 Oct, 08:30 EDT |
 * | `2026-10-29` | Fed Interest Rate Decision `13:00` | Board, Wed 28 Oct, 14:00 EDT |
 * | `2026-09-17` | Fed Interest Rate Decision `13:00` | Board, Wed 16 Sep, 14:00 EDT |
 * | `2026-11-09` (a Monday) | no US row | Sunday |
 *
 * Every row a day is asked for sits inside one UTC−5 day, the day before:
 * `2026-11-10` runs from South Africa's reserves at `01:00` (08:00 SAST, Mon)
 * to Japan's JGB auction at `22:35` (12:35 JST, Tue). The column is labelled
 * `gmt` and is neither GMT nor New York: it reads New York's clock in winter
 * only because Eastern is UTC−5 then, and an hour early through the summer.
 * So both are corrected once, at the read, and every row leaves the source on
 * New York's date and wall clock — the day the agency names. The disagreement
 * with the Board this module used to describe (the September 2026 decision
 * "on the 17th") was this offset, not a second opinion about when the
 * Committee met; the Board stays the authority for the schedule all the same.
 * ---------------------------------------------------------------------- */

/** The feed's clock: UTC−5, with no daylight saving. */
const FEED_OFFSET_MS = 5 * 3_600_000;

/** The `date=` that answers for a day's releases: the day after it. */
export function feedDateFor(day: string): string {
	return dayString(dayValue(day) + DAY_MS);
}

/** A release as the feed dates it, moved onto New York's calendar and clock. */
export interface FeedStamp {
	/** `YYYY-MM-DD`, New York. */
	date: string;
	/** `HH:MM` on New York's clock, or the feed's own words when it gave no `HH:MM`; `''` for none. */
	time: string;
}

/**
 * Where a row the feed answered for `asked` actually lands, in New York.
 *
 * `stamp` is the feed's `gmt` cell. An `HH:MM` is read on the UTC−5 clock of
 * the day before `asked` and returned as New York's date and time — the same
 * reading in winter, an hour later in summer, and the next day for a summer
 * row past 23:00. Anything else (`24H`, `All Day`, nothing) keeps the day
 * before `asked`, which is the day the feed meant, and its words as given.
 */
export function feedStamp(asked: string, stamp: string): FeedStamp {
	const day = dayString(dayValue(asked) - DAY_MS);
	const raw = (stamp ?? '').trim();
	const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
	if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { date: day, time: raw };
	const e = easternOf(dayValue(day) + (Number(m[1]) * 60 + Number(m[2])) * 60_000 + FEED_OFFSET_MS);
	const pad = (n: number) => String(n).padStart(2, '0');
	return { date: e.date, time: `${pad(Math.floor(e.minutes / 60))}:${pad(e.minutes % 60)}` };
}

/** A release's time of day on the reader's clock, and their date when it is not the release's. */
export interface ReleaseTime {
	/** `HH:MM` on the reader's clock, or the feed's own words when it gave no `HH:MM`. */
	time: string;
	/** The reader's `YYYY-MM-DD`, only when it differs from the release's date. */
	date?: string;
}

/**
 * When a release lands, on the reader's clock.
 *
 * `date` and `stamp` are New York's — `feedStamp` has already moved the
 * feed's day-late UTC−5 reading onto them at the source — and the instant is
 * shown in the reader's zone (owner, 6 November 2026). The release's
 * date is the agency's and the row stays under it; where the reader's clock is
 * already on another day (CPI at 08:30 is 22:30 the same day in Tokyo, a
 * 10:00 print is midnight the next), that day is returned beside the time so
 * the pair names the right instant. Absent stays absent: an empty stamp is
 * `undefined`, and anything that is not `HH:MM` is passed through as worded.
 * `timeZone` is for tests.
 */
export function releaseTime(date: string, stamp: string, timeZone?: string): ReleaseTime | undefined {
	const raw = (stamp ?? '').trim();
	if (!raw) return undefined;
	const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
	if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { time: raw };
	const c = readerClock(easternInstant(date, Number(m[1]) * 60 + Number(m[2])), timeZone);
	return c.date === date ? { time: c.time } : { time: c.time, date: c.date };
}

/**
 * Sessions from `from` to `to`, counting `to` and not counting `from`.
 *
 * "Twelve sessions to the September decision" means twelve more opens before
 * it, the last of them being the decision day itself — which is the sense a
 * reader takes from a countdown. A past or same-day `to` is `0` rather than a
 * negative: the panel says "today" or "reported", never "−3 sessions".
 */
export function sessionsUntil(from: string, to: string): number {
	const start = dayValue(from);
	const end = dayValue(to);
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;

	// A year of days is the most this is ever asked for and the schedule only
	// runs two years out, so the loop is bounded rather than clever.
	let count = 0;
	for (let t = start + DAY_MS; t <= end; t += DAY_MS) {
		if (isSession(dayString(t))) count++;
	}
	return count;
}

/* ---- The schedule ------------------------------------------------------- */

export type MeetingStatus = 'past' | 'next' | 'scheduled';

/** One FOMC meeting, as the Federal Reserve publishes it. */
export interface FomcMeeting {
	/** First day, `YYYY-MM-DD`. */
	start: string;
	/** Last day — the day the decision lands. Equal to `start` for a one-day meeting. */
	end: string;
	/**
	 * Whether this meeting carries a Summary of Economic Projections and a press
	 * conference. The Fed marks these with an asterisk, and it is the difference
	 * between a meeting that can move the projected path and one that cannot.
	 */
	projections: boolean;
	/** The Fed's own parenthetical, e.g. `notation vote`. Absent on a normal meeting. */
	note?: string;
	/**
	 * When this meeting's minutes were released, `YYYY-MM-DD`.
	 *
	 * Absent for a meeting that has not happened and for one whose minutes are
	 * still inside their three-week embargo — two different points in the cycle,
	 * and the panel draws them the same way it draws any other absence.
	 */
	minutes?: string;
}

/**
 * Where a meeting sits relative to today.
 *
 * `next` is the first meeting whose decision day has not passed — so a meeting
 * in progress is still `next` on its own decision day, which is the day it
 * matters most.
 */
export function statusOf(
	meeting: FomcMeeting,
	today: string,
	meetings: FomcMeeting[]
): MeetingStatus {
	if (dayValue(meeting.end) < dayValue(today)) return 'past';
	return nextMeeting(meetings, today)?.end === meeting.end
		? 'next'
		: 'scheduled';
}

/** The first meeting whose decision day is today or later. */
export function nextMeeting(meetings: FomcMeeting[], today: string): FomcMeeting | undefined {
	const now = dayValue(today);
	return meetings
		.filter((m) => dayValue(m.end) >= now)
		.sort((a, b) => dayValue(a.end) - dayValue(b.end))[0];
}

/**
 * The last meeting that published projections and has already decided.
 *
 * Only every other meeting carries a Summary of Economic Projections, so the
 * next meeting is often one that cannot move the median path — October's, when
 * September's round is the one in force. The path a reader sees between rounds
 * is this meeting's, and it stays current until the next marked one decides.
 * Absent before the first marked meeting the schedule carries.
 */
export function latestRound(meetings: FomcMeeting[], today: string): FomcMeeting | undefined {
	const now = dayValue(today);
	return meetings
		.filter((m) => m.projections && dayValue(m.end) < now)
		.sort((a, b) => dayValue(b.end) - dayValue(a.end))[0];
}

/** The years the schedule covers, ascending. What the year chips render. */
export function scheduleYears(meetings: FomcMeeting[]): number[] {
	return [...new Set(meetings.map((m) => Number(m.start.slice(0, 4))))].sort(
		(a, b) => a - b,
	);
}

/**
 * The year the schedule opens on: the one the next meeting is in.
 *
 * Not today's year. After the year's last decision — 9 December 2026, with
 * January 2027's the next — today's year holds nothing but past rows, and the
 * one row the view is opened for sat behind a chip nobody had pressed. The
 * year a meeting is filed under is the year it starts, as the list filters
 * it, so a meeting spanning December into January opens on December's.
 *
 * With no meeting ahead it is the latest year published, the most recent
 * decisions; absent only for an empty calendar.
 */
export function openingYear(meetings: FomcMeeting[], today: string): number | undefined {
	const next = nextMeeting(meetings, today);
	if (next) return Number(next.start.slice(0, 4));
	const years = scheduleYears(meetings);
	return years[years.length - 1];
}

/**
 * The year chips offered: today's year and any the Board has published
 * ahead, plus the opening year should it be earlier (a meeting started in
 * December and deciding in January). In December after the last decision
 * that is this year and next — the next decision one tap from the year just
 * finished, which keeps its own chip.
 */
export function offeredYears(meetings: FomcMeeting[], today: string): number[] {
	const from = Math.min(Number(today.slice(0, 4)), openingYear(meetings, today) ?? Infinity);
	return scheduleYears(meetings).filter((y) => y >= from);
}

/* ---- Releases ------------------------------------------------------------ */

/**
 * How much a release is worth drawing.
 *
 * `fed` and `headline` are what the panel shows by default; the rest is behind
 * the "All" chip. The split is editorial and therefore explicit: a day of the
 * feed is fifty-odd rows, of which a dozen are bill auctions, and a calendar
 * that draws all of them is a calendar nobody reads.
 */
export type ReleaseTier = 'fed' | 'headline' | 'secondary' | 'routine';

/**
 * Anything the Committee itself says or does. Kept separate from `headline`
 * rather than folded into it, because a scheduled speech and a CPI print move
 * the tape for different reasons and the panel marks them differently.
 */
const FED = [
	/\bfomc\b/i,
	/fed(eral)?\s+(interest\s+)?rate\s+decision/i,
	/interest\s+rate\s+projection/i,
	/\bfed\b.*\bspeaks\b/i,
	/\b(chair|governor|vice chair|president)\b.*\bspeaks\b/i,
	/fomc\s+(minutes|statement|press conference)/i,
];

/** The prints a desk clears its morning for. */
const HEADLINE = [
	/^core\s+(cpi|pce|ppi)/i,
	/^(cpi|pce|ppi)\b/i,
	/nonfarm\s+payrolls/i,
	/unemployment\s+rate/i,
	/average\s+hourly\s+earnings/i,
	/^retail\s+sales/i,
	/^gdp\b/i,
	/ism\s+(manufacturing|non-manufacturing|services)\s+pmi/i,
	/jolts/i,
	/initial\s+jobless\s+claims/i,
	/consumer\s+confidence/i,
	/michigan\s+consumer\s+sentiment/i,
	/durable\s+goods/i,
];

/**
 * Scheduled plumbing. Real, published, and not why anyone opens a terminal —
 * auctions settle on a timetable and weekly stock reports move one commodity.
 */
const ROUTINE = [
	/\b(bill|note|bond)\s+auction/i,
	/\bauction\b/i,
	/redbook/i,
	/^mba\b/i,
	/mortgage\s+(market|refinance|applications)/i,
	/\bapi\s+weekly/i,
	/crude\s+oil\s+(stock|inventories|imports)/i,
	/natural\s+gas\s+storage/i,
	/baker\s+hughes/i,
	/(iea|opec)\s+monthly\s+report/i,
	/\btic\b|net\s+(long-term\s+)?transactions|capital\s+flow/i,
	/foreign\s+buying/i,
	/\bindex,?\s+(n\.?s\.?a|s\.?a)\b/i,
	/gdpnow/i,
];

/** Which tier a release falls in, matched on the upstream's own event name. */
export function tierOf(eventName: string): ReleaseTier {
	const name = eventName.trim();
	if (!name) return 'routine';
	if (FED.some((r) => r.test(name))) return 'fed';
	if (ROUTINE.some((r) => r.test(name))) return 'routine';
	if (HEADLINE.some((r) => r.test(name))) return 'headline';
	return 'secondary';
}

/** True for the tiers the panel draws before anyone asks for "All". */
export function isMarketMoving(tier: ReleaseTier): boolean {
	return tier === 'fed' || tier === 'headline';
}

/**
 * How a release row is marked (#241): by what it publishes, not by colour of
 * its name.
 *
 * - `figures` — a market-moving release that prints a number: the headline
 *   prints, and the Committee's decision and projections. A filled ink dot.
 * - `speech` — the Committee speaking rather than printing: a speech, a press
 *   conference, the minutes, the statement, testimony. A hollow grey dot and
 *   the secondary ink, because there is no figure on the row to read.
 * - `quiet` — the secondary and routine rows behind "All": figures, but not
 *   the ones the default view is for. A filled grey dot.
 *
 * The speech rows used to be set in the accent text colour, which reads as a
 * link; they are not links (nothing on the row can be pressed), so the accent
 * left them.
 */
export type ReleaseMark = 'figures' | 'speech' | 'quiet';

const SPEECH = [
	/\bspeaks\b/i,
	/\bspeech\b/i,
	/\bremarks\b/i,
	/\btestif(y|ies)\b|\btestimony\b/i,
	/press\s+conference/i,
	/\bminutes\b/i,
	/\bstatement\b/i
];

export function releaseMark(eventName: string): ReleaseMark {
	const tier = tierOf(eventName);
	if (tier === 'fed') return SPEECH.some((r) => r.test(eventName)) ? 'speech' : 'figures';
	return tier === 'headline' ? 'figures' : 'quiet';
}

/* ---- Provenance ---------------------------------------------------------- */

/** One of the view's four upstreams, as the header's line under the sentence names it. */
export interface MacroSource {
	/** The `partial` key the server reports when this read failed. */
	key: string;
	words: string;
	ok: boolean;
}

const SOURCES: { key: string; what: string; from: string }[] = [
	{ key: 'fed/fomc-calendar', what: 'schedule', from: 'federalreserve.gov' },
	{ key: 'nyfed/rates', what: 'rates', from: 'the New York Fed' },
	{ key: 'nasdaq/economic', what: 'releases', from: 'Nasdaq' },
	{ key: 'treasury/yield-curve', what: 'curve', from: 'the Treasury' }
];

/**
 * The four sources as one line: "Schedule from federalreserve.gov · rates from
 * the New York Fed · releases from Nasdaq · curve from the Treasury" (#241).
 *
 * A source that failed is named rather than hidden — "rates unavailable (the
 * New York Fed)" — because which upstream answered is the difference between
 * a figure that is stale and one that is missing. Only the first part is
 * capitalised; the parts are joined with a middle dot by the caller.
 */
export function macroSources(partial: readonly string[]): MacroSource[] {
	return SOURCES.map((s, i) => {
		const ok = !partial.includes(s.key);
		const text = ok ? `${s.what} from ${s.from}` : `${s.what} unavailable (${s.from})`;
		return { key: s.key, ok, words: i === 0 ? text[0].toUpperCase() + text.slice(1) : text };
	});
}

/** One reading of a release: the three figures of one row the feed listed. */
export interface ReleaseReading {
	actual?: string;
	consensus?: string;
	previous?: string;
}

/** A release as the calendar draws it: one name at one time, with every reading the feed listed under it. */
export interface ReleaseGroup {
	date: string;
	time: string;
	eventName: string;
	/** In the feed's order. More than one only where the feed listed the name twice at one time. */
	readings: ReleaseReading[];
}

/**
 * The feed's rows, one per release a reader can tell apart.
 *
 * **The feed lists some series twice under one name** — PPI, Core PPI,
 * Retail Sales, Industrial Production, the import and export price indexes —
 * at the same minute, one row for each period it covers, and nothing in the
 * row says which is which. Measured 14 November 2026 (issue #192): the rows
 * carry `gmt`, `country`, `eventName`, `actual`, `consensus`, `previous` and
 * an undeclared `description`, and the pair's descriptions are the same text
 * (Retail Sales and Import Price Index differ in line breaks alone; Export
 * Price Index's says "from either the previous month or year"). No row has an
 * id that a detail read could take.
 *
 * Drawn as two rows they were two different numbers under one label. Labelling
 * them `m/m` and `y/y` would be a guess from the size of the number, which
 * the product does not make. So rows with the same date, time and name are one
 * release, its readings kept in the feed's order and the panel saying that the
 * feed does not name the period. Every row's reading is kept, identical ones
 * included: two series can print the same figures (Core PPI's y/y was
 * 5.0/5.0/5.0, and its m/m could match it some month), and one reading where
 * the feed published two would leave the footnote explaining nothing.
 *
 * The group sits where its first row did, so the order is otherwise the feed's.
 */
export function groupReleases<T extends ReleaseReading & { date: string; time: string; eventName: string }>(
	rows: T[]
): ReleaseGroup[] {
	const out: ReleaseGroup[] = [];
	const at = new Map<string, ReleaseGroup>();
	for (const r of rows) {
		const reading: ReleaseReading = { actual: r.actual, consensus: r.consensus, previous: r.previous };
		const key = `${r.date}\u0000${r.time}\u0000${r.eventName}`;
		const group = at.get(key);
		if (group) {
			group.readings.push(reading);
		} else {
			const created = { date: r.date, time: r.time, eventName: r.eventName, readings: [reading] };
			at.set(key, created);
			out.push(created);
		}
	}
	return out;
}

/* ---- Release surprises --------------------------------------------------- */

export type SurpriseKind = 'above' | 'below' | 'inline';

/**
 * The difference between what a macro release printed and what was forecast.
 *
 * `kind` names only arithmetic direction (`above` / `below` / `inline`) — never
 * market sentiment. A hotter CPI or stronger payrolls print is neither inherently
 * "up" nor "down" for equities, so the UI renders surprises in neutral ink.
 */
export interface ReleaseSurprise {
	/** Formatted signed delta (`+13K`, `−0.1pp`, `+$0.05B`, `+0.6`) or `In line`. */
	label: string;
	/** Exact difference (`actual − forecast`) in the figure's own unit. */
	delta: number;
	kind: SurpriseKind;
}

interface ParsedFigure {
	value: number;
	currency: '' | '$';
	unit: '' | '%' | 'K' | 'M' | 'B' | 'T';
	decimals: number;
}

const FIGURE_RE =
	/^([+\-\u2212])?\s*(\$)?\s*([+\-\u2212])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(%|[KMBT])?$/i;

function parseReleaseFigure(raw: string | undefined): ParsedFigure | undefined {
	if (typeof raw !== 'string') return undefined;
	const trimmed = raw.trim();
	if (!trimmed) return undefined;

	const m = FIGURE_RE.exec(trimmed);
	if (!m) return undefined;

	const [, signBefore, currencyRaw, signAfter, intPart, fracPart, unitRaw] = m;
	// Two signs (e.g. `+$ -5` or `--5`) is malformed.
	if (signBefore && signAfter) return undefined;

	const currency = currencyRaw === '$' ? '$' : '';
	const unit = (unitRaw ? unitRaw.toUpperCase() : '') as ParsedFigure['unit'];
	// Currency paired with percent (e.g. `$3.1%`) is malformed.
	if (currency && unit === '%') return undefined;

	const sign = signBefore || signAfter;
	const negative = sign === '-' || sign === MINUS;
	const digits = intPart.replace(/,/g, '') + (fracPart ? `.${fracPart}` : '');
	const magnitude = Number(digits);
	if (!Number.isFinite(magnitude)) return undefined;

	return {
		value: negative ? -magnitude : magnitude,
		currency,
		unit,
		decimals: fracPart ? fracPart.length : 0
	};
}

/**
 * Actual minus forecast for one macro release reading, or `undefined` when
 * either figure is absent, unparseable, or carries a different unit.
 *
 * Percentages are reported in percentage points (`pp`) so a 0.1 percentage-point
 * gap is never mistaken for a 0.1% relative change. Negative deltas use a real
 * minus sign (`\u2212`) to align with tabular digits. Absent means absent:
 * mismatched units (`%` vs `K`) or missing prints return `undefined`, never `0`.
 */
export function releaseSurprise(
	actual?: string,
	forecast?: string
): ReleaseSurprise | undefined {
	const a = parseReleaseFigure(actual);
	const f = parseReleaseFigure(forecast);
	if (!a || !f) return undefined;
	if (a.currency !== f.currency || a.unit !== f.unit) return undefined;

	const decimals = Math.max(a.decimals, f.decimals);
	const scale = 10 ** decimals;
	const diffScaled = Math.round((a.value - f.value) * scale);
	if (!Number.isFinite(diffScaled)) return undefined;

	if (diffScaled === 0) {
		return { label: 'In line', delta: 0, kind: 'inline' };
	}

	const delta = diffScaled / scale;
	const kind: SurpriseKind = diffScaled > 0 ? 'above' : 'below';
	const sign = diffScaled > 0 ? '+' : MINUS;
	const absVal = Math.abs(delta);
	const mag = absVal >= 1000 ? num(absVal, decimals) : absVal.toFixed(decimals);
	const suffix = a.unit === '%' ? 'pp' : a.unit;

	return {
		label: `${sign}${a.currency}${mag}${suffix}`,
		delta,
		kind
	};
}

/* ---- The curve ----------------------------------------------------------- */

/** One point on the Treasury par yield curve. */
export interface CurvePoint {
	/** The Treasury's own label, e.g. `2 Yr`, normalised to `2Y`. */
	tenor: string;
	/** Months to maturity — what orders the curve, since `1M` sorts after `1Y` as text. */
	months: number;
	/** Par yield in percent, as published: `4.34` is 4.34%. */
	yield: number;
}

/**
 * A spread between two tenors, in basis points.
 *
 * `undefined` when either leg is missing rather than zero — a curve the
 * Treasury published without a 20-year leg (they did not issue one between 1987
 * and 2020) has no 2s20s, and drawing that as flat would be a lie about the
 * shape.
 */
export function curveSpread(points: CurvePoint[], from: string, to: string): number | undefined {
	const a = points.find((p) => p.tenor === from)?.yield;
	const b = points.find((p) => p.tenor === to)?.yield;
	if (a === undefined || b === undefined) return undefined;
	return Math.round((b - a) * 100);
}

/* ---- The sentence -------------------------------------------------------- */

export interface MacroReadInput {
	/** Lower bound of the target range, in percent. */
	targetLow?: number;
	/** Upper bound of the target range, in percent. */
	targetHigh?: number;
	next?: FomcMeeting;
	/** Sessions until `next`'s decision day. */
	sessions?: number;
	today: string;
}

const MONTHS = [
	'January', 'February', 'March', 'April', 'May', 'June',
	'July', 'August', 'September', 'October', 'November', 'December'
];

/** `2026-04-09` -> `Apr`; `''` when malformed. */
export function macroMonthShort(iso: string): string {
	const label = monthDay(iso);
	return label === NONE ? '' : label.slice(0, 3);
}

/** The day numbers of a meeting, `5–6` or `9` for one day; `''` when malformed. */
export function macroDayNumbers(start: string, end: string): string {
	const s = monthDay(start).slice(4);
	const e = monthDay(end).slice(4);
	if (!s || !e || monthDay(start) === NONE || monthDay(end) === NONE) return '';
	return s === e ? s : `${s}–${e}`;
}

/**
 * A meeting's span, month once on the first day: `Sep 15–16`; a span over a
 * month end carries both, `Apr 30–May 1`; one day is just `Sep 15`. Days are
 * never zero-padded (`monthDay`).
 */
export function macroRange(start: string, end: string): string {
	const first = monthDay(start);
	if (first === NONE) return '';
	if (!end || end === start) return first;
	const last = monthDay(end);
	if (last === NONE) return first;
	return start.slice(5, 7) === end.slice(5, 7) ? `${first}–${last.slice(4)}` : `${first}–${last}`;
}

/**
 * Row detail text for an FOMC meeting in the schedule table.
 *
 * Uses a single "Rate decision" phrase for the next upcoming meeting rather than
 * repeating "Decision … · decision only", while keeping month labels consistent
 * in their own column.
 */
export function meetingDetail(meeting: FomcMeeting, status: MeetingStatus): string {
	if (meeting.note) return meeting.note;
	if (status === 'next') {
		const day = monthDay(meeting.end);
		const lead = day === NONE ? 'Rate decision' : `Rate decision ${day}`;
		return meeting.projections ? `${lead} · projections and press conference` : lead;
	}
	return meeting.projections ? 'Projections' : '';
}

function monthOf(date: string): string {
	return MONTHS[Number(date.slice(5, 7)) - 1] ?? '';
}

/**
 * One sentence over the policy stance, in the shape `ViewHeader` renders.
 *
 * It states only what an upstream actually answered for. With no rates read
 * there is no band to name, with no schedule there is no meeting to count to,
 * and in both cases the sentence says less rather than reaching for a
 * plausible-sounding clause — the same rule `theRead.ts` follows when its
 * checks come back absent.
 */
export function macroSentence(input: MacroReadInput): string {
	const { targetLow, targetHigh, next, sessions, today } = input;

	const band =
		targetLow !== undefined && targetHigh !== undefined
			? `The Committee holds at ${targetLow.toFixed(2)}–${targetHigh.toFixed(2)}%`
			: 'The Committee’s target range is unavailable';

	if (!next) return `${band}, and no further meeting is on the published calendar.`;

	const month = monthOf(next.end);
	const carries = next.projections
		? ', the next one that carries projections'
		: '';

	if (dayValue(next.end) === dayValue(today)) {
		return `${band} — the ${month} decision lands today${carries}.`;
	}

	if (sessions === undefined || sessions <= 0) {
		return `${band} — the ${month} decision is next${carries}.`;
	}

	const plural = sessions === 1 ? 'session' : 'sessions';
	return `${band} — ${spell(sessions)} ${plural} to the ${month} decision${carries}.`;
}

/**
 * Small counts as words, the rest as digits.
 *
 * The sentence is Newsreader and reads as prose, where a numeral in the middle
 * of a clause reads as a data point. Past twelve the word is longer than the
 * figure and the effect reverses, so it stops there.
 */
const WORDS = [
	'zero', 'one', 'two', 'three', 'four', 'five', 'six',
	'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'
];

function spell(n: number): string {
	return WORDS[n] ?? String(n);
}
