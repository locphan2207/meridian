/**
 * Which extended-hours print the header shows (owner, 9 November 2026).
 *
 * Nasdaq answers an after-hours or pre-market price in two places, and they
 * run on different delays:
 *
 * - the **extended-trading table** (`sources/nasdaq.ts` `extendedHours`): the
 *   consolidated last trade and the session's last hundred trades, each with
 *   its own time. It is about **fifteen minutes behind** — read at 18:38 ET on
 *   10 November 2026, RIVN's newest row was 18:22:34 and TTWO's 18:23:14.
 * - the **chart read** (`charttype=rs`, the `1D` chart's grey line): minute
 *   points, about **one minute behind** — the same read ran to 18:37 for both.
 *
 * The header used to read the table alone, so on TTWO on 9 November it said
 * 16:04 while the grey line under it already ran to 16:15. Both are Nasdaq's
 * own after-hours tape; neither is a substitute for the other, so the newer
 * wins: the table's print when its trade is at least as new as the chart's
 * last extended point (the table carries the second, the chart the minute, so
 * a trade inside the chart's last minute is the table's), else the chart's
 * last point at its minute, else nothing.
 *
 * **A trade outside its session is never the extended print.** Right after the
 * close the delayed table can still answer the regular session's last trade —
 * RIVN at 16:02 ET on 9 November showed a 14:53 trade as "after hours", measured
 * from the 16:00 close as a −2.86% move that never happened after hours. So
 * either candidate counts only when its time is inside its session on the
 * session's own date: `post` from the regular close (16:00, or the early
 * close) to 20:00, `pre` from 04:00 to 09:30. A price that cannot be tied to a
 * time inside the session is absent, never shown undated: the table's first
 * row is its consolidated print for every name checked (ten of ten on
 * 5 November, two of two on 10 November), so a print it cannot date is one
 * whose trade we cannot place, and an undated price is exactly what showed a
 * 14:53 trade as after hours.
 *
 * **The night print** (`night`, 21:00–04:00 ET, Nasdaq's Night Session from
 * 6 December 2026; owner, 11 December 2026) has no table: the extended-trading
 * page carries no night trades and no `markettype` asks for them
 * (`design/overnight-session.md`, B2). It is read from two other places,
 * `pickNightPrint` below: the quote page's `primaryData`, under its own dated
 * stamp, and else the chart read's newest night minute. The same rule holds —
 * a price that cannot be tied to a time inside the night, on the night's own
 * dates and not after the moment of asking, is absent — and one more guard
 * stands in for the table the night lacks: where the chart has the stamp's
 * minute, the quote's price must be within that minute's range, because
 * `primaryData` once held the regular close under the current minute (TSLA,
 * 5 November 2026). Until a night trade exists, the after-hours print stays.
 *
 * Pure: the clock is an argument.
 */

import { easternDate, nightDateOf, type ExtendedSession } from './extendedBasis';

const PRE_OPEN = 4 * 60;
const SESSION_OPEN = 9 * 60 + 30;
const SESSION_CLOSE = 16 * 60;
const POST_CLOSE = 20 * 60;

/** A candidate print: its price and when it traded, epoch ms. */
export interface PrintCandidate {
	px?: number;
	tradedAt?: number;
}

export interface PickInput {
	session: ExtendedSession;
	/** The extended-trading table's print, dated by its trades table. */
	table?: PrintCandidate;
	/** The chart read's last point outside the regular session. */
	chart?: PrintCandidate & { session?: ExtendedSession };
	/**
	 * The Eastern date the session trades on, `YYYY-MM-DD`: for `post` the date
	 * of the close it follows, for `pre` today's, for `night` the trade date the
	 * night opens (`nightDateOf`). Absent, nothing is in session.
	 */
	sessionDate?: string;
	/** The regular session's close, minutes past midnight ET: 960, or 780 on a half-day. */
	closeMinute?: number;
	now: Date;
}

export interface PickedPrint {
	px: number;
	tradedAt: number;
	from: 'table' | 'chart';
}

function easternMinutes(at: number): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).formatToParts(new Date(at));
	const num = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
	return (num('hour') % 24) * 60 + num('minute');
}

/**
 * Whether `at` is inside `session` on `sessionDate`, and not in the future.
 * An early close (`closeMinute` 780) moves the start of `post`; a value
 * outside 09:30–16:00 is not a close and is taken as 16:00. A `night` time is
 * in session when it falls in the night of `sessionDate`, the trade date:
 * 21:00–24:00 the calendar day before, or 00:00–04:00 that day.
 */
export function inExtendedSession(
	session: ExtendedSession,
	at: number | undefined,
	sessionDate: string | undefined,
	closeMinute: number | undefined,
	now: Date
): boolean {
	if (at === undefined || !Number.isFinite(at) || !sessionDate) return false;
	if (at > now.getTime() + 60_000) return false;
	if (session === 'night') return nightDateOf(new Date(at)) === sessionDate;
	if (easternDate(new Date(at)) !== sessionDate) return false;

	const m = easternMinutes(at);
	if (session === 'pre') return m >= PRE_OPEN && m < SESSION_OPEN;
	const close =
		closeMinute !== undefined && closeMinute > SESSION_OPEN && closeMinute <= SESSION_CLOSE ? closeMinute : SESSION_CLOSE;
	return m >= close && m < POST_CLOSE;
}

/**
 * The Eastern date an extended session trades on: for `post`, the date of the
 * regular close it follows (today's in the evening, yesterday's after
 * midnight, Friday's on a weekend), so no close is no date; for `pre`, today's
 * on a weekday, and none on a weekend, which has no pre-market; for `night`,
 * the trade date of the night `now` is in, by the clock alone and weekends
 * included — Sunday 21:30 is Monday's night. Whether a night trades at all is
 * the calendar's to say (`sessionAt`), and the caller asks it first.
 */
export function extendedSessionDate(
	session: ExtendedSession,
	closeDate: string | undefined,
	now: Date
): string | undefined {
	if (session === 'post') return closeDate && /^\d{4}-\d{2}-\d{2}$/.test(closeDate) ? closeDate : undefined;
	if (session === 'night') return nightDateOf(now);
	const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(now);
	return day === 'Sat' || day === 'Sun' ? undefined : easternDate(now);
}

const usable = (c: PrintCandidate | undefined): c is { px: number; tradedAt: number } =>
	c !== undefined && c.px !== undefined && Number.isFinite(c.px) && c.px > 0 && c.tradedAt !== undefined;

/**
 * The print to show, newest first: the table's when it is in session and at
 * least as new as the chart's in-session point; else the chart's; else none.
 */
export function pickExtendedPrint(input: PickInput): PickedPrint | undefined {
	const { session, sessionDate, closeMinute, now } = input;
	const ok = (c: PrintCandidate | undefined) =>
		usable(c) && inExtendedSession(session, c.tradedAt, sessionDate, closeMinute, now);

	const table = ok(input.table) ? (input.table as { px: number; tradedAt: number }) : undefined;
	const chart =
		ok(input.chart) && (input.chart?.session === undefined || input.chart.session === session)
			? (input.chart as { px: number; tradedAt: number })
			: undefined;

	if (table && (!chart || table.tradedAt >= chart.tradedAt)) {
		return { px: table.px, tradedAt: table.tradedAt, from: 'table' };
	}
	if (chart) return { px: chart.px, tradedAt: chart.tradedAt, from: 'chart' };
	return undefined;
}

/* ---- The night print ----------------------------------------------------- */

/** The quote page's `primaryData` in the Night Session, as `sources/nasdaq.ts` `quote` reads it. */
export interface NightQuote {
	/** The page's `marketStatus`: "Global Trading Session" in the Night Session. */
	status?: string;
	px?: number;
	/** `primaryData.lastTradeTimestamp`: `"Dec 10, 2026 9:40 PM ET"`. */
	stamp?: string;
}

/** One of the chart read's minute points: its minute, epoch ms, and price. */
export interface MinutePoint {
	at: number;
	px: number;
}

export interface NightInput {
	quote?: NightQuote;
	/**
	 * The chart read's night minutes, newest last — at least the last few, so
	 * the quote's minute can be found among them (`sources/nasdaq.ts`
	 * `nightMinutes`).
	 */
	chart?: readonly MinutePoint[];
	now: Date;
}

export interface NightPrint {
	px: number;
	tradedAt: number;
	from: 'quote' | 'chart';
}

const MONTHS: Record<string, number> = {
	Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12
};

/**
 * A quote stamp with a time, `"Dec 11, 2026 1:29 AM ET"`, as an instant —
 * the minute it names on New York's clock. Nothing for a bare date
 * (`"Dec 10, 2026"`), "Closed at …", or anything else.
 */
export function stampInstant(stamp: string | undefined): number | undefined {
	const m = /^\s*([A-Z][a-z]{2}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}) ([AP]M)\b/.exec(stamp ?? '');
	const month = m && MONTHS[m[1]];
	if (!m || !month) return undefined;
	const hour12 = Number(m[4]);
	const minute = Number(m[5]);
	if (hour12 < 1 || hour12 > 12 || minute > 59) return undefined;
	const hour = (hour12 % 12) + (m[6] === 'PM' ? 12 : 0);
	const date = `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
	return easternAt(date, hour * 60 + minute);
}

/** `date` at `minutes` past midnight on New York's clock, epoch ms. */
function easternAt(date: string, minutes: number): number {
	const [y, mo, d] = date.split('-').map(Number);
	const wall = Date.UTC(y, mo - 1, d, 0, minutes);
	for (const hours of [4, 5]) {
		const at = wall + hours * 3_600_000;
		if (easternDate(new Date(at)) === date && easternMinutes(at) === minutes) return at;
	}
	return wall + 5 * 3_600_000;
}

/** The quote page's word for the Night Session, or the batch quote's. */
const NIGHT_STATUS = /^\s*(global trading session|(pre|post)_mid_gt)\s*$/i;

/**
 * How far outside the chart's own prices around its minute the quote's may
 * sit, as a fraction: 0.25%. The case it refuses is TSLA's of 5 November 2026,
 * the regular close ($344.125) under the current minute beside trades at
 * $342.12, 0.58% away; AAPL's night print at 01:30 on 11 December, $341.81 at
 * 1:29 AM, was the chart's 1:30 point to the cent.
 */
export const NIGHT_RANGE_SLACK = 0.0025;
const MINUTE = 60_000;

/**
 * Whether a quote print stamped `at` agrees with the chart's minutes around
 * it — the points labelled within a minute either side of the stamp's, since
 * the two can name one trade a minute apart (AAPL's 1:29 AM print was the
 * chart's 1:30 point). With none of those minutes in the chart, there is
 * nothing to check against.
 */
function withinChart(px: number, at: number, chart: readonly MinutePoint[] | undefined): boolean {
	const near = (chart ?? []).filter((p) => p.at >= at - MINUTE && p.at <= at + MINUTE);
	if (!near.length) return true;
	const lo = Math.min(...near.map((p) => p.px));
	const hi = Math.max(...near.map((p) => p.px));
	return px >= lo * (1 - NIGHT_RANGE_SLACK) && px <= hi * (1 + NIGHT_RANGE_SLACK);
}

/**
 * The night print, or none (`design/overnight-session.md`, B2):
 *
 * 1. **The quote page's `primaryData`**, when the page says it is the Night
 *    Session, its stamp names a minute inside the night `now` is in (on the
 *    stamp's own date, not after the moment of asking), and, where the chart
 *    has that minute, its price is within the chart's prices there. A thin
 *    name keeps its last trade at that trade's own time — KRUS at "7:30 PM"
 *    when read at 21:40 — which is an after-hours trade, not a night one, and
 *    no night print.
 * 2. **Else the chart read's newest night minute**, inside the same night —
 *    and never older than a night stamp the quote carried.
 *
 * Anything else is absent, and the caller keeps the after-hours print. The
 * caller has already asked the market calendar whether this is a night at all.
 */
export function pickNightPrint(input: NightInput): NightPrint | undefined {
	const { quote, chart, now } = input;
	const night = nightDateOf(now);
	if (!night) return undefined;
	const inNight = (at: number | undefined) => inExtendedSession('night', at, night, undefined, now);

	const at = NIGHT_STATUS.test(quote?.status ?? '') ? stampInstant(quote?.stamp) : undefined;
	const stamped = inNight(at) ? at : undefined;
	const px = quote?.px;
	if (stamped !== undefined && px !== undefined && Number.isFinite(px) && px > 0 && withinChart(px, stamped, chart)) {
		return { px, tradedAt: stamped, from: 'quote' };
	}

	let newest: MinutePoint | undefined;
	for (const p of chart ?? []) {
		if (!(p.px > 0) || !Number.isFinite(p.px) || !inNight(p.at)) continue;
		if (!newest || p.at >= newest.at) newest = p;
	}
	if (!newest || (stamped !== undefined && newest.at < stamped)) return undefined;
	return { px: newest.px, tradedAt: newest.at, from: 'chart' };
}
