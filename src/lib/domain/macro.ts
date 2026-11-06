import { readerClock } from './format';
import { easternInstant } from './intraday';

/**
 * The macro view's pure logic — the schedule, the sessions, the tiering.
 *
 * Everything here is a plain function over plain data, callable from a test or
 * a REPL, and it is where the two judgements this feature rests on live:
 *
 * **Which upstream is the authority for what.** The Federal Reserve publishes
 * its own meeting calendar years ahead; Nasdaq's release feed carries figures
 * for roughly a six-week window either side of today. They overlap on the
 * decision itself and *they disagree* — the Fed's calendar puts the September
 * 2026 meeting on the 15th–16th, and the release feed lists a "Fed Interest
 * Rate Decision" on the 17th. So the schedule is only ever built from the Fed's
 * own dates, and the feed is only ever read for numbers. `mergeDecision` is the
 * one place the two meet, and it matches on the meeting rather than on the day.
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
 * Nasdaq's calendar labels its column `gmt` but stamps it on New York's wall
 * clock — the ADP report at `08:15`, the trade balance at `08:30`, read on
 * 5 November 2026 — so the stamp is read as New York time on the release's
 * date, and shown in the reader's zone (owner, 6 November 2026). The release's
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
