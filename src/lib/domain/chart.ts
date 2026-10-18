import type { ApiBar, ApiSnapshot, BarRange } from '$lib/data/api';
import { NONE, numOr } from './format';

/**
 * The price chart's data, and the toolbar's OHLC readout.
 *
 * Meridian draws its own chart now (`terminal/chart/PriceChart.svelte`), from
 * the same `/api/bars` the readout and the checks read, so the candles, the
 * figures above them and the sentence cannot disagree. The TradingView widget
 * that drew it before is still there behind `PUBLIC_TRADINGVIEW_CHART`, and in
 * that mode only the readout below is used — the widget is an iframe and draws
 * from its own feed.
 *
 * Everything here is pure: bars and a snapshot in, bars out. The component
 * only maps the result onto the charting library.
 *
 * ## The 20-second price
 *
 * Bars are cached for a minute (intraday) to fifteen (daily), but the price
 * above the chart moves every 20 seconds. `withLatest` folds the newest
 * snapshot into the last candle so the two agree, and the page runs it once
 * and hands the result to both the chart and the readout — one computation,
 * two consumers. It only ever touches the regular session: a pre-market or
 * after-hours print is not part of any candle these ranges draw.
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

/** Matches the server's intraday buckets in `sources/nasdaq.ts`. */
const INTRADAY_BUCKET_MS = 5 * 60_000;

const EASTERN = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/New_York',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23'
});

interface Eastern {
	/** `YYYY-MM-DD` on the exchange's calendar. */
	date: string;
	/** Minutes after midnight, exchange time. */
	minutes: number;
	/** The same wall-clock reading as if it were UTC, epoch ms. */
	wall: number;
}

function eastern(ms: number): Eastern {
	const p: Record<string, number> = {};
	for (const part of EASTERN.formatToParts(new Date(ms))) {
		if (part.type !== 'literal') p[part.type] = Number(part.value);
	}
	const pad = (n: number) => String(n).padStart(2, '0');
	return {
		date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
		minutes: p.hour * 60 + p.minute,
		wall: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
	};
}

const inSession = (minutes: number) => minutes >= SESSION_OPEN && minutes <= SESSION_CLOSE;

/**
 * An intraday bar's time as the chart should label it: exchange wall-clock,
 * expressed as epoch seconds.
 *
 * The charting library prints every timestamp as UTC, so a 09:30 New York
 * candle would read 13:30. Shifting it by the exchange's offset *at that
 * instant* (which handles daylight saving) makes the axis read market time,
 * which is what the TradingView widget showed with `timezone: 'exchange'`.
 */
export function exchangeSeconds(iso: string): number {
	return Math.floor(eastern(Date.parse(iso)).wall / 1000);
}

/* ---- Folding in the live price ----------------------------------------- */

/** What `withLatest` needs from a snapshot. */
export type LivePrint = Pick<ApiSnapshot, 'px' | 'at'> &
	Partial<Pick<ApiSnapshot, 'open' | 'high' | 'low' | 'volume'>>;

const positive = (n: number | undefined): n is number =>
	typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * The bars, with the newest snapshot folded into the last candle.
 *
 * Returns the input untouched whenever the print does not belong on this chart:
 * no bars yet, no print, a print from outside the regular session, or one
 * older than the last candle. It never invents history — with no bars there is
 * nothing to extend, and a symbol with no history stays one.
 *
 * - **`1D`** works in the server's five-minute buckets. A print inside the last
 *   bucket moves its close and stretches its range; a print in a later bucket
 *   of the same session opens a new candle at that price.
 * - **Every other range** is daily. A print from the last bar's session updates
 *   it, taking the snapshot's own high and low, which cover the whole day. A
 *   print from a later session appends that day's candle, which is how today
 *   appears before the daily history has caught up with it.
 */
export function withLatest(
	bars: ApiBar[] | undefined,
	print: LivePrint | undefined,
	range: BarRange
): ApiBar[] | undefined {
	if (!bars?.length || !print || !positive(print.px)) return bars;

	const last = bars[bars.length - 1];
	const now = eastern(print.at);
	if (!inSession(now.minutes)) return bars;

	if (range === '1D') {
		const lastStart = Date.parse(last.date);
		let bucket = Math.floor(print.at / INTRADAY_BUCKET_MS) * INTRADAY_BUCKET_MS;
		// The closing print belongs to the 15:55 candle, not a new 16:00 one.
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

/** One point of the moving-average line. */
export interface AveragePoint {
	date: string;
	value: number;
}

export interface ChartSeries {
	candles: ApiBar[];
	/** The moving average, over the same span as `candles`. */
	average: AveragePoint[];
	/** Whether any candle carries volume. `1D` never does — its feed has none. */
	hasVolume: boolean;
}

/** The average the TradingView widget drew: a nine-period simple MA of closes. */
export const AVERAGE_PERIOD = 9;

/**
 * Daily candles grouped into weeks, Monday to Friday.
 *
 * Five years of daily candles is about 1,250 of them, each under a pixel wide;
 * the widget drew `5Y` weekly for that reason. A week is dated by its first
 * session. Volume is summed, and stays absent if no day in the week had any.
 */
export function weekly(bars: ApiBar[]): ApiBar[] {
	const out: ApiBar[] = [];
	let week = '';

	for (const bar of bars) {
		const d = new Date(`${bar.date}T00:00:00Z`);
		const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5)
			.toISOString()
			.slice(0, 10);

		if (monday !== week) {
			out.push({ ...bar });
			week = monday;
			continue;
		}

		const w = out[out.length - 1];
		w.high = Math.max(w.high, bar.high);
		w.low = Math.min(w.low, bar.low);
		w.close = bar.close;
		if (bar.volume !== undefined) w.volume = (w.volume ?? 0) + bar.volume;
	}

	return out;
}

/** Simple moving average of closes. The first `period - 1` bars have none. */
export function movingAverage(bars: ApiBar[], period = AVERAGE_PERIOD): AveragePoint[] {
	const out: AveragePoint[] = [];
	let sum = 0;

	for (let i = 0; i < bars.length; i++) {
		sum += bars[i].close;
		if (i >= period) sum -= bars[i - period].close;
		if (i >= period - 1) out.push({ date: bars[i].date, value: sum / period });
	}

	return out;
}

/**
 * How far back each range reaches, in calendar months from the last candle.
 *
 * The server fetches more than the label says (`RANGE_DAYS` in `market.ts`) so
 * the moving average has history to start from; this is where the surplus is
 * cut back to what the toolbar promised. `5D` counts sessions rather than
 * months, and `1D` is already exactly one session.
 */
const RANGE_MONTHS: Partial<Record<BarRange, number>> = {
	'1M': 1,
	'3M': 3,
	'6M': 6,
	'1Y': 12,
	'5Y': 60
};

const FIVE_DAYS = 5;

function since(bars: ApiBar[], range: BarRange): string | undefined {
	const months = RANGE_MONTHS[range];
	if (range === '5D') return bars[Math.max(0, bars.length - FIVE_DAYS)]?.date;
	if (!months) return undefined;

	const last = new Date(`${bars[bars.length - 1].date.slice(0, 10)}T00:00:00Z`);
	last.setUTCMonth(last.getUTCMonth() - months);
	return last.toISOString().slice(0, 10);
}

/**
 * Everything the chart draws for a range, from that range's bars.
 *
 * Expects bars that have already been through `withLatest`, so the last candle
 * is current. The average is computed over the full fetched history and then
 * trimmed with the candles, so its first visible point is a real nine-period
 * average rather than one that starts cold at the left edge.
 */
export function chartSeries(bars: ApiBar[] | undefined, range: BarRange): ChartSeries {
	if (!bars?.length) return { candles: [], average: [], hasVolume: false };

	const series = range === '5Y' ? weekly(bars) : bars;
	const from = since(series, range);
	const candles = from ? series.filter((b) => b.date >= from) : series;
	const average = movingAverage(series).filter((p) => !from || p.date >= from);

	return { candles, average, hasVolume: candles.some((b) => b.volume !== undefined) };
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
