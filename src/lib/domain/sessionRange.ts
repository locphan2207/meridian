/**
 * The regular session's open, high and low, from the `1D` read.
 *
 * The headline price is Nasdaq's, through the price store (`server/prices.ts`),
 * and neither the batch quote the store sweeps nor Nasdaq's quote page carries
 * a session range. The `1D` chart read does: the session's minute prices in
 * five-minute buckets, the same cached read `/api/bars?range=1D` answers. So the
 * open is the session's first bar's open — its first minute — and the high and
 * low are the session's extremes, widened by the store's latest price, which
 * can be up to a bucket newer than the read.
 *
 * Only when the bars are the session the price belongs to. Outside the session
 * the feed serves the session that closed until the pre-market starts, and then
 * only the new day's pre-market, which is not a range: a day that does not
 * match, or no regular bar at all, is no range — absent, never the price
 * repeated three times to fill the fields.
 *
 * Pure: the bars, the price and the day are arguments.
 */

import { easternOf } from './intraday';

/** What `sessionRange` reads from a bar: the `1D` read's shape. */
export interface RangeBar {
	/** An ISO instant. */
	date: string;
	open: number;
	high: number;
	low: number;
	/** Set outside the regular session; those bars are not read. */
	session?: 'pre' | 'post' | 'night';
}

export interface SessionRange {
	open: number;
	high: number;
	low: number;
}

const finite = (n: number) => Number.isFinite(n) && n > 0;

/**
 * The session's open, high and low, or `undefined` when the bars are not that
 * session's.
 *
 * `day` is the session the price belongs to, `YYYY-MM-DD` on the exchange's
 * calendar: today's during the session, the closed session's date outside it.
 * With no day there is nothing to check the bars against, so there is no range.
 */
export function sessionRange(
	bars: readonly RangeBar[] | undefined,
	px: number | undefined,
	day: string | undefined
): SessionRange | undefined {
	if (!day || !bars?.length) return undefined;
	const regular = bars.filter(
		(b) => b.session === undefined && finite(b.open) && easternOf(Date.parse(b.date)).date === day
	);
	if (!regular.length) return undefined;

	let high = -Infinity;
	let low = Infinity;
	for (const b of regular) {
		if (finite(b.high)) high = Math.max(high, b.high);
		if (finite(b.low)) low = Math.min(low, b.low);
	}
	const open = regular[0].open;
	high = Math.max(high, open);
	low = Math.min(low, open);
	if (px !== undefined && finite(px)) {
		high = Math.max(high, px);
		low = Math.min(low, px);
	}
	return { open, high, low };
}
