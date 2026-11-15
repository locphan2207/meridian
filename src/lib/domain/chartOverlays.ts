import type { ApiBar, ApiEarningsPrint, BarRange } from '$lib/data/api';
import { LONG_TREND_DAYS, TREND_DAYS, printFinding } from './checks';
import { NONE, monthDay, num } from './format';
import { sma, type DatedClose } from './stats';

/**
 * The evidence the checks read, drawn on the chart (#205).
 *
 * Two of the eleven checks judge the last close against a moving mean
 * (Trend · MA20, Long trend · MA200) and one judges the last earnings print.
 * The chart draws those means and those prints, and every figure here comes
 * from the checks' own code over the checks' own bars, so the picture, the
 * toolbar's chips and the signal board cannot disagree:
 *
 * - a chip's value is `sma` over `bars.daily()`'s closes — the call
 *   `trend` and `longTrend` make, over the bars `checksFor` is given;
 * - the dashed line is that same `sma` at every session, so its last point is
 *   the chip;
 * - an earnings marker's words are `printFinding`, the function the Earnings
 *   check runs on the newest print.
 *
 * Daily ranges only (`1M` to `5Y`). `1D` and `5D` are minutes, and a 20-day
 * mean across them is a line from somewhere else.
 *
 * Absent stays absent: under twenty (or two hundred) sessions there is no such
 * mean — the chip reads an em dash and nothing is drawn — and a window that
 * starts before the mean can be seeded draws the line from where it can.
 */

export type MeanId = 'mean20' | 'mean200';

/** Each overlay's span, in sessions — the checks' own constants. */
export const MEAN_DAYS: Record<MeanId, number> = { mean20: TREND_DAYS, mean200: LONG_TREND_DAYS };

/** The ranges the overlays and markers are drawn on. */
export function drawsOverlays(range: BarRange): boolean {
	return range !== '1D' && range !== '5D';
}

const dayOf = (date: string) => date.slice(0, 10);

/**
 * What a chip shows: the mean the check reads, formatted as the board row
 * formats it, or an em dash where the history is too short for one.
 */
export function meanChip(daily: ApiBar[] | undefined, days: number): string {
	const mean = sma(daily?.map((b) => b.close) ?? [], days);
	return mean === undefined ? NONE : num(mean);
}

/**
 * The closes a mean series is computed over: the checks' daily bars, with
 * older sessions from a longer read (`5Y`) before their first day so a
 * 200-day line can reach the left edge of `1Y`, and nothing after their last
 * day. Where the two overlap, the checks' bars win — so the series' last point
 * is computed over exactly the closes the check reads, whichever read
 * answered last.
 */
export function meanHistory(daily: ApiBar[] | undefined, longer?: ApiBar[]): ApiBar[] {
	if (!daily?.length) return [];
	const first = dayOf(daily[0].date);
	const older = (longer ?? []).filter((b) => dayOf(b.date) < first);
	return older.length ? [...older, ...daily] : daily;
}

/**
 * A simple moving mean at every session it can be seeded for, by date.
 *
 * Each value is `sma` over the `days` closes ending on that session — the
 * check's own call, on the same slice — so the last value is the check's
 * figure to the last bit, not a running sum that drifted from it.
 */
export function meanSeries(history: readonly DatedClose[], days: number): Map<string, number> {
	const out = new Map<string, number>();
	const closes = history.map((c) => c.close);
	for (let i = days - 1; i < closes.length; i++) {
		const value = sma(closes.slice(i + 1 - days, i + 1), days);
		if (value !== undefined) out.set(dayOf(history[i].date), value);
	}
	return out;
}

/** A series read at each drawn point's date; `undefined` where it has no value. */
export function meanAt(
	points: readonly Pick<ApiBar, 'date'>[],
	series: Map<string, number>
): (number | undefined)[] {
	return points.map((p) => series.get(dayOf(p.date)));
}

/**
 * The price span the chart draws, padded so nothing touches the top or bottom
 * edge: the closes, `1D`'s previous close, and every overlay drawn — so turning
 * the 200-day mean on widens the axis to hold it, and turning it off gives
 * back exactly the span the line had.
 */
export function priceDomain(
	closes: readonly number[],
	extras: readonly (number | undefined)[] = []
): { lo: number; hi: number } {
	const values = [...closes, ...extras.filter((v): v is number => v !== undefined && Number.isFinite(v))];
	if (!values.length) return { lo: 0, hi: 1 };
	const lo = Math.min(...values);
	const hi = Math.max(...values);
	const pad = hi > lo ? (hi - lo) * 0.08 : lo * 0.01 || 1;
	return { lo: lo - pad, hi: hi + pad };
}

/**
 * The price ticks whose labels stay clear of the price tag.
 *
 * `clearance` is the distance, in pixels, between a tick's height and the
 * tag's centre below which the label would touch the tag — half the tag plus
 * half a label. Only the label goes: the component still draws every tick's
 * grid line.
 */
export function ticksClearOfTag(
	ticks: readonly number[],
	yOf: (value: number) => number,
	tagY: number,
	clearance: number
): number[] {
	return ticks.filter((t) => Math.abs(yOf(t) - tagY) >= clearance);
}

/** One reported print on the chart: where it sits, and what the Earnings check says of it. */
export interface EarningsMark {
	/** The index into the drawn points of the session the print landed on. */
	index: number;
	/** The print's report date, `YYYY-MM-DD`. */
	reported: string;
	/** "Reported Oct 30". */
	label: string;
	/** `printFinding`'s sentence: "Beat Sep 2026 EPS by 3.5% · −1.8% on the first session". */
	finding: string;
}

/**
 * The prints whose report date falls inside the drawn window, oldest first,
 * each on the session it landed on.
 *
 * `reported` is a session date, so it is looked up exactly; a date with no
 * session drawn (the upstream dated a print to a holiday) sits on the next
 * session, and one after the last session drawn is not in the window. The
 * finding is measured over `history` — the checks' daily bars, extended back
 * by the same longer read the means use — so the newest print's words are the
 * board row's.
 */
export function earningsMarks(
	prints: readonly ApiEarningsPrint[] | undefined,
	points: readonly Pick<ApiBar, 'date'>[],
	history: ApiBar[] | undefined,
	hour: string | undefined
): EarningsMark[] {
	if (!prints?.length || !points.length) return [];
	const days = points.map((p) => dayOf(p.date));
	const first = days[0];
	const last = days[days.length - 1];

	const marks: EarningsMark[] = [];
	for (const print of prints) {
		const reported = dayOf(print.reported);
		if (reported < first || reported > last) continue;
		const index = days.findIndex((d) => d >= reported);
		if (index < 0) continue;
		marks.push({
			index,
			reported,
			label: `Reported ${monthDay(reported)}`,
			finding: printFinding(print, history, hour).detail
		});
	}
	return marks.sort((a, b) => a.index - b.index);
}

/**
 * Marks grouped so no two badges are closer than `gap` pixels: a badge takes
 * a press of `--target` (#189), and two whose presses overlapped would split
 * the overlap between them. A group draws one badge, at its newest print, and
 * its tip lists every print in it, newest first; each print keeps its own rule.
 * Matters on `5Y` at a phone's width, where a year of quarters is 60px.
 */
export function groupMarks<T extends { x: number }>(marks: readonly T[], gap: number): T[][] {
	const groups: T[][] = [];
	for (const mark of [...marks].sort((a, b) => a.x - b.x)) {
		const open = groups[groups.length - 1];
		if (open && mark.x - open[open.length - 1].x < gap) open.push(mark);
		else groups.push([mark]);
	}
	return groups;
}
