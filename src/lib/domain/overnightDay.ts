import type { ApiBar, ApiIntradayHistory } from '$lib/data/api';
import { monthDay, num } from './format';

/**
 * `1D` overnight: the session that closed, from the intraday store, or a
 * dated note — never an empty, silent chart.
 *
 * Since 6 December 2026 Nasdaq trades a Night Session from 21:00 to 04:00
 * New York time, and at 21:00 the chart feed behind `/api/bars?range=1D`
 * rolls to the next trade date, which holds only night minutes. Those are
 * marked `night` and drawn as the grey line (`domain/chart.ts` `intradayDay`),
 * so the session read answers `[]` from 21:00 until the open and the
 * extended read holds nothing either until the feed's first night minute —
 * twenty minutes behind at 21:40 on 10 December (`design/overnight-session.md`,
 * A3 and B4). Before the Night Session the feed went on serving the evening's
 * day until the pre-market.
 *
 * `/api/bars?range=1D` stays Nasdaq's read and never invents a bar. The
 * session is composed here, on the client, from the reads `5D` is already
 * composed from (`domain/fiveDay.ts`): the stored sessions, which the 16:20
 * and 20:20 collections wrote before the roll, and the daily bars, which say
 * which session was the last.
 *
 * - **The stored session** when its date is the daily bars' newest: its
 *   fifteen-minute closes, ending on that day's daily close as `5D` ends
 *   each session, so `1D`, `5D` and `1M` agree on it. Measured from the
 *   session before's close. Closes have no open, high or low, so those stay
 *   absent — never a close repeated three times.
 * - **Otherwise a dated note** over the dashed close (`overnightClose`): a
 *   name outside the stored population, a session not collected, the memory
 *   driver, or a store that did not answer.
 *
 * Both apply only while the `1D` day has no regular, pre-market or night bar,
 * checked on `session` explicitly: a `post` bar — the evening's, before the
 * roll — does not count as the day having begun. Once night bars exist they
 * replace the stored session, which `5D` then carries (owner, 11 December
 * 2026, decision 3); from 04:00 the pre-market joins them.
 */

/** One fifteen-minute close: an ISO instant, and no open, high or low. */
export interface OvernightPoint {
	date: string;
	close: number;
}

export interface OvernightDay {
	/** `YYYY-MM-DD`, the exchange's calendar. Never shifted for the reader. */
	date: string;
	/** Oldest first; the last is the day's daily close. */
	points: OvernightPoint[];
	/** The close of the session before, which the line is measured from. Absent when the daily bars do not reach it. */
	prevClose?: number;
	/** "Dec 10 session · 15-minute closes". */
	note: string;
}

export interface OvernightClose {
	/** `YYYY-MM-DD` of the last session. */
	date: string;
	/** Its official close, the dashed line. */
	close: number;
	/** "No intraday chart overnight · Dec 10 closed at $341.43". */
	note: string;
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * Whether the `1D` day has not begun: the read answered, and nothing in it is
 * a regular-session bar (`session` absent), a pre-market one or a night one.
 * `undefined` (a read still out) is not "not begun".
 */
export function dayNotBegun(day: readonly Pick<ApiBar, 'session'>[] | undefined): boolean {
	if (!day) return false;
	return !day.some((b) => b.session === undefined || b.session === 'pre' || b.session === 'night');
}

/** The newest daily bar, the last session the exchange traded. */
function lastSession(daily: readonly ApiBar[] | undefined): ApiBar | undefined {
	const last = daily?.[daily.length - 1];
	return last && positive(last.close) ? last : undefined;
}

/**
 * The stored session `1D` draws overnight, or `undefined`.
 *
 * `day` is the `1D` day's bars — the session read and the extended read
 * together — or `undefined` while either is out. `stored` is the intraday
 * store's answer; `daily` the daily bars, the calendar.
 */
export function overnightDay(
	day: readonly Pick<ApiBar, 'session'>[] | undefined,
	stored: ApiIntradayHistory | undefined,
	daily: readonly ApiBar[] | undefined
): OvernightDay | undefined {
	if (!dayNotBegun(day) || !stored?.durable) return undefined;
	const last = lastSession(daily);
	if (!last) return undefined;
	const date = last.date.slice(0, 10);

	const newest = stored.sessions[stored.sessions.length - 1];
	if (!newest || newest.date !== date) return undefined;

	const points: OvernightPoint[] = [];
	for (const p of newest.points) {
		const at = Date.parse(p.at);
		if (Number.isFinite(at) && positive(p.close)) points.push({ date: new Date(at).toISOString(), close: p.close });
	}
	if (!points.length) return undefined;
	// Ends on the daily close, as `5D` ends every session it draws.
	points[points.length - 1] = { ...points[points.length - 1], close: last.close };

	let prevClose: number | undefined;
	for (let i = daily!.length - 1; i >= 0; i--) {
		if (daily![i].date.slice(0, 10) < date) {
			if (positive(daily![i].close)) prevClose = daily![i].close;
			break;
		}
	}

	return { date, points, prevClose, note: `${monthDay(date)} session · 15-minute closes` };
}

/**
 * The note `1D` draws overnight when there is no stored session to draw: the
 * last session's date and close, over a dashed line at that close. `undefined`
 * unless the day has not begun and the daily bars name a last session.
 */
export function overnightClose(
	day: readonly Pick<ApiBar, 'session'>[] | undefined,
	daily: readonly ApiBar[] | undefined
): OvernightClose | undefined {
	if (!dayNotBegun(day)) return undefined;
	const last = lastSession(daily);
	if (!last) return undefined;
	const date = last.date.slice(0, 10);
	return {
		date,
		close: last.close,
		note: `No intraday chart overnight · ${monthDay(date)} closed at $${num(last.close)}`
	};
}
