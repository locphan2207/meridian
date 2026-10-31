import type { ApiBar, ApiIntradayHistory } from '$lib/data/api';
import { monthDay } from './format';
import {
	SESSION_CLOSE_MINUTE,
	SESSION_OPEN_MINUTE,
	downsample,
	easternOf,
	sessionPoints
} from './intraday';
import type { Spark } from './relative';

/**
 * The `5D` chart: five sessions of fifteen-minute closes, or five daily closes
 * that say why.
 *
 * Three reads go in, all of which the page already has or can have for one
 * request:
 *
 * - **The stored sessions** (`/api/bars/{SYM}/sessions`), collected as each
 *   session closed — the only way to have intraday prices for a past session
 *   (`domain/intraday.ts`).
 * - **The `1D` bars, with the live price folded in** (`withLatest`). The
 *   newest session is always drawn from these rather than from the store, so
 *   `5D` and `1D` are one reading of today, and today moves on `5D` as it does
 *   on `1D`.
 * - **The `5D` daily bars, folded the same way.** They are the calendar — the
 *   last five dates the exchange traded, which is how a holiday is neither
 *   drawn nor mistaken for a gap — and each session ends on its day's daily
 *   close, so the last point of a session is the figure `1M` draws for that
 *   day. The newest session is the exception while the market is open: its
 *   end is the live price, which is what the daily bar is folded to anyway.
 *
 * ## All five or none
 *
 * Unless every one of the last five sessions has intraday prices, the chart
 * is the five daily closes it always was, with a note saying which case this
 * is. Never four sessions of intraday beside a day drawn as one point: a mix
 * reads as a line, and a reader cannot see which part of it is which. The
 * note names the reason — no store at all (`durable: false`), sessions still
 * being collected, a session this name was not collected for, or a store that
 * did not answer — because each of those is a different thing to know.
 */

export const FIVE_SESSIONS = 5;

/** One point of the intraday line: an ISO instant and the close at it. */
export interface FivePoint {
	date: string;
	close: number;
}

export interface FiveDaySession {
	/** `YYYY-MM-DD`. */
	date: string;
	/** Index into `points` where this session's line starts. */
	start: number;
	/** Where the session starts across the chart, 0–1. */
	x: number;
}

export type FallbackReason = 'not-kept' | 'collecting' | 'gap' | 'unavailable';

export type FiveDay =
	| {
			kind: 'intraday';
			points: FivePoint[];
			/** 0–1 across the chart, per point. */
			xs: number[];
			sessions: FiveDaySession[];
	  }
	| {
			kind: 'daily';
			/** The last five daily bars, as `chartWindow` cuts them. */
			bars: ApiBar[];
			reason: FallbackReason;
			/** What the chart says about it, in a sentence. */
			note: string;
	  };

export interface FiveDayInput {
	/** The stored sessions; `undefined` while the request is out. */
	history: ApiIntradayHistory | undefined;
	/** Whether the stored-sessions request failed rather than answered. */
	historyFailed: boolean;
	/** The `1D` bars with `withLatest` applied; `undefined` while loading. */
	today: ApiBar[] | undefined;
	/** Whether the `1D` request failed rather than answered. */
	todayFailed: boolean;
	/** The `5D` daily bars with `withLatest` applied; `undefined` while loading. */
	daily: ApiBar[] | undefined;
	/** Nasdaq's market status says open. */
	marketOpen: boolean;
}

export const FALLBACK_NOTES: Record<FallbackReason, string> = {
	'not-kept': 'Daily closes — this deployment does not keep intraday history',
	collecting: 'Daily closes — intraday history is still being collected',
	gap: 'Daily closes — a session’s intraday prices were not collected',
	unavailable: 'Daily closes — intraday history could not be read'
};

const fallback = (daily: ApiBar[], reason: FallbackReason): FiveDay => ({
	kind: 'daily',
	bars: daily.slice(-FIVE_SESSIONS),
	reason,
	note: FALLBACK_NOTES[reason]
});

const SESSION_SPAN = SESSION_CLOSE_MINUTE - SESSION_OPEN_MINUTE;

/**
 * The `5D` chart from its three reads, or `undefined` while any of them is
 * still out — drawing the daily fallback for the half-second before the
 * stored sessions land, then replacing it, would be the mix by another route.
 */
export function fiveDay(input: FiveDayInput): FiveDay | undefined {
	const { history, historyFailed, today, todayFailed, daily, marketOpen } = input;
	if (!daily) return undefined;
	if (!history && !historyFailed) return undefined;
	if (!today && !todayFailed) return undefined;
	if (!daily.length) return fallback(daily, history?.durable === false ? 'not-kept' : 'collecting');

	if (!history) return fallback(daily, 'unavailable');
	if (!history.durable) return fallback(daily, 'not-kept');

	// The newest session, from the read `1D` draws.
	const live = today?.length ? downsample(today) : null;

	const calendar = new Set(daily.map((b) => b.date.slice(0, 10)));
	if (live) calendar.add(live.date);
	const want = [...calendar].sort().slice(-FIVE_SESSIONS);

	const sessions = new Map<string, FivePoint[]>();
	for (const s of history.sessions) {
		// The store's copy of the session `1D` is drawing is not used: today is
		// one reading, `1D`'s.
		if (live && s.date >= live.date) continue;
		const points = s.points
			.map((p) => ({ date: new Date(Date.parse(p.at)).toISOString(), close: p.close }))
			.filter((p) => p.date && Number.isFinite(p.close) && p.close > 0);
		if (points.length) sessions.set(s.date, points);
	}
	if (live) {
		sessions.set(
			live.date,
			sessionPoints(live).map((p) => ({ date: new Date(p.at).toISOString(), close: p.close }))
		);
	}

	const missing = want.filter((d) => !sessions.get(d)?.length);
	if (want.length < FIVE_SESSIONS || missing.length) {
		const gapped = missing.some((d) => history.gaps.includes(d));
		return fallback(daily, gapped ? 'gap' : 'collecting');
	}

	const closeOf = new Map(daily.map((b) => [b.date.slice(0, 10), b.close]));
	const points: FivePoint[] = [];
	const xs: number[] = [];
	const out: FiveDaySession[] = [];

	want.forEach((date, i) => {
		const line = sessions.get(date)!.map((p) => ({ ...p }));
		const close = closeOf.get(date);
		const inProgress = marketOpen && live?.date === date;
		if (close !== undefined && !inProgress) line[line.length - 1].close = close;

		out.push({ date, start: points.length, x: i / FIVE_SESSIONS });
		for (const p of line) {
			const minutes = easternOf(Date.parse(p.date)).minutes;
			points.push(p);
			xs.push((i + (minutes - SESSION_OPEN_MINUTE) / SESSION_SPAN) / FIVE_SESSIONS);
		}
	});

	return { kind: 'intraday', points, xs, sessions: out };
}

/** The axis labels for an intraday `5D`: each session's date, at its start. */
export function fiveDayTicks(f: Extract<FiveDay, { kind: 'intraday' }>): { x: number; label: string }[] {
	return f.sessions.map((s) => ({ x: s.x, label: monthDay(s.date) }));
}

/**
 * The SVG path for an intraday `5D`, one subpath per session — a move, not a
 * line, across each overnight, so nothing is drawn where nothing traded.
 */
export function sessionPath(
	f: Extract<FiveDay, { kind: 'intraday' }>,
	x: (fraction: number) => number,
	y: (close: number) => number
): string {
	const starts = new Set(f.sessions.map((s) => s.start));
	return f.points
		.map((p, i) => `${starts.has(i) ? 'M' : 'L'}${x(f.xs[i]).toFixed(1)},${y(p.close).toFixed(1)}`)
		.join('');
}

/**
 * The filled wash under an intraday `5D`: one closed shape per session down
 * to `bottom`, for the same reason as `sessionPath`.
 */
export function sessionArea(
	f: Extract<FiveDay, { kind: 'intraday' }>,
	x: (fraction: number) => number,
	y: (close: number) => number,
	bottom: number
): string {
	return f.sessions
		.map((s, k) => {
			const end = f.sessions[k + 1]?.start ?? f.points.length;
			const seg = f.points.slice(s.start, end);
			if (!seg.length) return '';
			const xs = f.xs.slice(s.start, end);
			const line = seg.map((p, i) => `${i ? 'L' : 'M'}${x(xs[i]).toFixed(1)},${y(p.close).toFixed(1)}`).join('');
			return `${line}L${x(xs[xs.length - 1]).toFixed(1)},${bottom}L${x(xs[0]).toFixed(1)},${bottom}Z`;
		})
		.join('');
}

/**
 * The condensed bar's trend line for an intraday `5D`: the chart's own points
 * and positions, with the same breaks, coloured by the same rule — the last
 * close against the window's first.
 */
export function fiveDaySpark(f: Extract<FiveDay, { kind: 'intraday' }>): Spark | undefined {
	if (!f.points.length) return undefined;
	const closes = f.points.map((p) => p.close);
	const lo = Math.min(...closes);
	const span = Math.max(...closes) - lo;
	const y = (v: number) => (span ? 1 - (v - lo) / span : 0.5);
	return {
		points: closes.map((c, i) => [f.xs[i], y(c)]),
		breaks: f.sessions.map((s) => s.start).filter((i) => i > 0),
		dir: closes[closes.length - 1] >= closes[0] ? 'up' : 'down'
	};
}
