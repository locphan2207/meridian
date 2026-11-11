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
 * Pure: the clock is an argument.
 */

import { easternDate, type ExtendedSession } from './extendedBasis';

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
	 * of the close it follows, for `pre` today's. Absent, nothing is in session.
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
 * outside 09:30–16:00 is not a close and is taken as 16:00.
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
 * on a weekday, and none on a weekend, which has no pre-market.
 */
export function extendedSessionDate(
	session: ExtendedSession,
	closeDate: string | undefined,
	now: Date
): string | undefined {
	if (session === 'post') return closeDate && /^\d{4}-\d{2}-\d{2}$/.test(closeDate) ? closeDate : undefined;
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
