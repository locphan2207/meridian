import type { ApiBar, ApiSnapshot, BarRange } from '$lib/data/api';
import { NONE, monthDay, monthDayYear, numOr } from './format';
import type { Spark } from './relative';

/**
 * The price chart's geometry, and the toolbar's OHLC readout.
 *
 * Meridian draws its own chart (`terminal/chart/PriceChart.svelte`): one line
 * of closing prices in plain SVG, from the same `/api/bars` the readout and the
 * checks read, so the line, the figures above it and the sentence cannot
 * disagree. No charting library — nothing to license or credit, and the chart
 * speaks the same tokens as every other drawing in the product. The TradingView
 * widget that drew it before is still there behind `PUBLIC_TRADINGVIEW_CHART`,
 * and in that mode only the readout below is used.
 *
 * Everything here is pure: bars in, numbers and labels out. The component only
 * multiplies by its width and height.
 *
 * ## The 20-second price
 *
 * Bars are cached for a minute (intraday) to fifteen (daily), but the price
 * above the chart moves every 20 seconds. `withLatest` folds the newest
 * snapshot into the last bar so the two agree, and the page runs it once and
 * hands the result to both the chart and the readout — one computation, two
 * consumers. It only ever touches the regular session: a pre-market or
 * after-hours print is not part of any bar these ranges draw.
 *
 * ## Why there is no cache here
 *
 * An earlier version memoised by `(symbol, range)` in an unbounded `Map` with no
 * invalidation, which froze the readout at whatever the first render saw.
 * Caching belongs to the store that owns the fetch, and `state/bars.svelte.ts`
 * has it with a TTL.
 */

/* ---- Session clock ------------------------------------------------------ */

const SESSION_OPEN = 9 * 60 + 30;
const SESSION_CLOSE = 16 * 60;
const SESSION_MINUTES = SESSION_CLOSE - SESSION_OPEN;

/** Matches the server's intraday buckets in `sources/nasdaq.ts`. */
const INTRADAY_BUCKET_MS = 5 * 60_000;

const EASTERN = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/New_York',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

interface Eastern {
	/** `YYYY-MM-DD` on the exchange's calendar. */
	date: string;
	/** Minutes after midnight, exchange time. */
	minutes: number;
}

function eastern(ms: number): Eastern {
	const p: Record<string, number> = {};
	for (const part of EASTERN.formatToParts(new Date(ms))) {
		if (part.type !== 'literal') p[part.type] = Number(part.value);
	}
	const pad = (n: number) => String(n).padStart(2, '0');
	return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, minutes: p.hour * 60 + p.minute };
}

const inSession = (minutes: number) => minutes >= SESSION_OPEN && minutes <= SESSION_CLOSE;

const clock = (minutes: number) =>
	`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/* ---- Folding in the live price ----------------------------------------- */

/** What `withLatest` needs from a snapshot. */
export type LivePrint = Pick<ApiSnapshot, 'px' | 'at'> &
	Partial<Pick<ApiSnapshot, 'open' | 'high' | 'low' | 'volume'>>;

const positive = (n: number | undefined): n is number =>
	typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * The bars, with the newest snapshot folded into the last one.
 *
 * Returns the input untouched whenever the print does not belong on this chart:
 * the market is not open, no bars yet, no print, a print from outside the
 * regular session, or one older than the last bar. It never invents history —
 * with no bars there is nothing to extend, and a symbol with no history stays
 * one.
 *
 * `marketOpen` is Nasdaq's own market status, the one the top bar shows, and it
 * is the gate rather than the clock because the clock cannot see a weekend or a
 * holiday through the snapshot: Cboe stamps `at` with when the quote was
 * fetched, not when it last traded, so a Sunday afternoon quote reads as
 * mid-session — and carries Friday's after-hours price. Folded in, it drew a
 * Sunday bar at the wrong close.
 *
 * - **`1D`** works in the server's five-minute buckets. A print inside the last
 *   bucket moves its close and stretches its range; a print in a later bucket
 *   of the same session opens a new bar at that price.
 * - **Every other range** is daily. A print from the last bar's session updates
 *   it, taking the snapshot's own high and low, which cover the whole day. A
 *   print from a later session appends that day's bar, which is how today
 *   appears before the daily history has caught up with it.
 */
export function withLatest(
	bars: ApiBar[] | undefined,
	print: LivePrint | undefined,
	range: BarRange,
	marketOpen: boolean
): ApiBar[] | undefined {
	if (!marketOpen || !bars?.length || !print || !positive(print.px)) return bars;

	const last = bars[bars.length - 1];
	const now = eastern(print.at);
	if (!inSession(now.minutes)) return bars;

	if (range === '1D') {
		const lastStart = Date.parse(last.date);
		let bucket = Math.floor(print.at / INTRADAY_BUCKET_MS) * INTRADAY_BUCKET_MS;
		// The closing print belongs to the 15:55 bar, not a new 16:00 one.
		if (now.minutes === SESSION_CLOSE) bucket -= INTRADAY_BUCKET_MS;
		if (eastern(lastStart).date !== now.date || bucket < lastStart) return bars;

		if (bucket === lastStart) {
			return [
				...bars.slice(0, -1),
				{
					...last,
					high: Math.max(last.high, print.px),
					low: Math.min(last.low, print.px),
					close: print.px
				}
			];
		}

		const px = print.px;
		return [...bars, { date: new Date(bucket).toISOString(), open: px, high: px, low: px, close: px }];
	}

	const high = Math.max(print.px, positive(print.high) ? print.high : print.px);
	const low = Math.min(print.px, positive(print.low) ? print.low : print.px);

	if (now.date === last.date) {
		return [
			...bars.slice(0, -1),
			{
				...last,
				high: Math.max(last.high, high),
				low: Math.min(last.low, low),
				close: print.px,
				volume: print.volume ?? last.volume
			}
		];
	}

	if (now.date < last.date) return bars;

	const today: ApiBar = {
		date: now.date,
		open: positive(print.open) ? print.open : print.px,
		high,
		low,
		close: print.px
	};
	if (print.volume !== undefined) today.volume = print.volume;
	return [...bars, today];
}

/* ---- What the chart draws ---------------------------------------------- */

/**
 * How far back each range reaches, in calendar months from the last bar.
 *
 * The server fetches more than the label says (`RANGE_DAYS` in `market.ts`);
 * this is where the surplus is cut back to what the toolbar promised. `5D`
 * counts sessions rather than months, and `1D` is already exactly one session.
 * These are `5D`'s daily closes — its fallback, and its readout; the intraday
 * `5D` the chart draws when five sessions were collected is `domain/fiveDay.ts`.
 */
const RANGE_MONTHS: Partial<Record<BarRange, number>> = {
	'1M': 1,
	'3M': 3,
	'6M': 6,
	'1Y': 12,
	'5Y': 60
};

const FIVE_DAYS = 5;

/** The bars a range's chart covers, oldest first. */
export function chartWindow(bars: ApiBar[] | undefined, range: BarRange): ApiBar[] {
	if (!bars?.length) return [];
	if (range === '5D') return bars.slice(-FIVE_DAYS);

	const months = RANGE_MONTHS[range];
	if (!months) return bars;

	const from = new Date(`${bars[bars.length - 1].date.slice(0, 10)}T00:00:00Z`);
	from.setUTCMonth(from.getUTCMonth() - months);
	const cutoff = from.toISOString().slice(0, 10);
	return bars.filter((b) => b.date >= cutoff);
}

/**
 * Where each bar sits across the chart, from 0 at the left edge to 1 at the
 * right.
 *
 * Daily ranges space sessions evenly — weekends and holidays are not drawn as
 * flat gaps, as on any price chart. `1D` places each bar on the clock of the
 * regular session instead, 09:30 at the left and 16:00 at the right, so a
 * session still in progress draws as a line that stops partway across rather
 * than one stretched to fill the width.
 */
export function positions(bars: readonly Pick<ApiBar, 'date'>[], range: BarRange): number[] {
	if (range === '1D') {
		return bars.map((b) => (eastern(Date.parse(b.date)).minutes - SESSION_OPEN) / SESSION_MINUTES);
	}
	if (bars.length === 1) return [0.5];
	return bars.map((_, i) => i / (bars.length - 1));
}

/**
 * The close of the session before the one an intraday series covers.
 *
 * Read from the daily bars rather than the snapshot's `prevClose`, because the
 * snapshot's previous close moves with the snapshot: over a weekend it is
 * Friday's close, while `1D` is still drawing Friday's session — which would
 * measure Friday against itself.
 */
export function closeBefore(
	daily: ApiBar[] | undefined,
	intraday: ApiBar[] | undefined
): number | undefined {
	const first = intraday?.[0];
	if (!first || !daily?.length) return undefined;

	const session = eastern(Date.parse(first.date)).date;
	for (let i = daily.length - 1; i >= 0; i--) {
		if (daily[i].date < session) return daily[i].close;
	}
	return undefined;
}

/**
 * The level a range's move is measured from, which decides the line's colour.
 *
 * On `1D` that is yesterday's close, the figure every day-change on screen is
 * measured against, and the chart draws it as a dashed reference. Everywhere
 * else it is the first close in the window: up over three months means above
 * where the three months began.
 */
export function baselineOf(
	bars: readonly Pick<ApiBar, 'close'>[],
	range: BarRange,
	prevClose?: number
): number | undefined {
	if (range === '1D' && positive(prevClose)) return prevClose;
	return bars[0]?.close;
}

/**
 * The chart reduced to a trend line, for the terminal's condensed bar.
 *
 * The same window, the same positions and the same baseline as the chart
 * draws, so the line in the bar is the line above it at a smaller size, and
 * it is coloured by the same rule: up when the last close is at or above the
 * baseline. The baseline is drawn as the reference only on `1D`, where the
 * chart draws it too; elsewhere it is the window's first close, which the
 * line already starts from. Nothing for a range with no bars.
 */
export function trendLine(
	bars: ApiBar[] | undefined,
	range: BarRange,
	prevClose?: number
): Spark | undefined {
	const points = chartWindow(bars, range);
	if (!points.length) return undefined;

	const baseline = baselineOf(points, range, prevClose);
	const reference = range === '1D' ? baseline : undefined;
	const closes = points.map((b) => b.close);
	const levels = reference === undefined ? closes : [...closes, reference];
	const lo = Math.min(...levels);
	const span = Math.max(...levels) - lo;
	const y = (v: number) => (span ? 1 - (v - lo) / span : 0.5);

	const xs = positions(points, range);
	const last = closes[closes.length - 1];
	return {
		points: closes.map((c, i) => [xs[i], y(c)]),
		base: reference === undefined ? undefined : y(reference),
		dir: baseline === undefined ? undefined : last >= baseline ? 'up' : 'down'
	};
}

/**
 * Round price levels for the axis, about `target` of them, inside `lo`–`hi`.
 *
 * Steps are 1, 2, 2.5 or 5 times a power of ten, the steps a reader can add up
 * in their head. Returns nothing for an empty or inverted span.
 */
export function priceTicks(lo: number, hi: number, target = 4): number[] {
	if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi)) return [];

	const raw = (hi - lo) / target;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;

	// Rounded to the step's own precision: 19 × 0.05 is 0.9500000000000001.
	const decimals = Math.max(0, 2 - Math.floor(Math.log10(step)));
	const out: number[] = [];
	for (let k = Math.ceil(lo / step); k * step <= hi + step * 1e-9; k++) {
		out.push(Number((k * step).toFixed(decimals)));
	}
	return out;
}

export interface TimeTick {
	/** 0–1 across the chart, as `positions` measures it. */
	x: number;
	label: string;
}

/**
 * Date and time labels for the bottom axis.
 *
 * Each range labels at the boundary a reader orients by: the hour on `1D`,
 * each session on `5D`, each week on `1M`, each month up to a year — with
 * January carrying the year instead — and each year on `5Y`. These are
 * candidates; the component drops any that would sit too close to the one
 * before it at the width it actually has.
 */
export function timeTicks(bars: readonly Pick<ApiBar, 'date'>[], range: BarRange): TimeTick[] {
	if (range === '1D') {
		return [10, 11, 12, 13, 14, 15].map((h) => ({
			x: (h * 60 - SESSION_OPEN) / SESSION_MINUTES,
			label: clock(h * 60)
		}));
	}

	const xs = positions(bars, range);
	const out: TimeTick[] = [];

	bars.forEach((b, i) => {
		const prev = bars[i - 1]?.date;
		let label: string | undefined;

		if (range === '5D') label = monthDay(b.date);
		else if (range === '1M') {
			const monday = new Date(`${b.date}T00:00:00Z`).getUTCDay() === 1;
			if (monday) label = monthDay(b.date);
		} else if (range === '5Y') {
			if (prev && prev.slice(0, 4) !== b.date.slice(0, 4)) label = b.date.slice(0, 4);
		} else if (prev && prev.slice(0, 7) !== b.date.slice(0, 7)) {
			label = b.date.slice(5, 7) === '01' ? b.date.slice(0, 4) : monthDay(b.date).slice(0, 3);
		}

		if (label) out.push({ x: xs[i], label });
	});

	return out;
}

/** The hover readout's date: the time on `1D`, the full date otherwise. */
export function pointLabel(bar: Pick<ApiBar, 'date'>, range: BarRange): string {
	if (range !== '1D') return monthDayYear(bar.date);
	const e = eastern(Date.parse(bar.date));
	return `${monthDay(e.date)} · ${clock(e.minutes)} ET`;
}

/* ---- The toolbar readout ------------------------------------------------ */

export interface ChartReadout {
	o: string;
	h: string;
	l: string;
	c: string;
}

/**
 * The last bar, formatted.
 *
 * `undefined` in, `undefined` out — bars still loading is not the same as a
 * symbol with no history, and the toolbar renders the two differently.
 */
export function chartReadout(bars: ApiBar[] | undefined): ChartReadout | undefined {
	if (!bars) return undefined;

	const last = bars[bars.length - 1];
	if (!last) return { o: NONE, h: NONE, l: NONE, c: NONE };

	return {
		o: numOr(last.open),
		h: numOr(last.high),
		l: numOr(last.low),
		c: numOr(last.close)
	};
}
