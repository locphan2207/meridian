import type { ApiBar, ApiExtended, ApiSnapshot, BarRange } from '$lib/data/api';
import { NONE, monthDay, monthDayYear, num, numOr, pct, readerClock, signed } from './format';
import type { FiveDay } from './fiveDay';
import type { OvernightDay } from './overnightDay';
import { easternInstant } from './intraday';
import type { Spark } from './relative';

/**
 * The price chart's geometry, and the toolbar's readout.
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
 * consumers. It only ever touches the regular session, and only while
 * Nasdaq's market status says the market is open.
 *
 * ## The extended hours on `1D`
 *
 * `1D` also draws the day's
 * pre-market and after-hours bars as a grey line with no fill, either side of
 * the regular session — `intradayDay` below decides which of them belong on
 * the chart, and the axis widens to cover only what is drawn. The regular
 * session keeps its colour, its wash and its readout; the grey line is
 * context, not the session.
 *
 * The extended-hours *print* the header shows is **not** folded onto the grey
 * line. The intraday feed behind the line and the print's table are both read
 * every minute, so folding would buy no freshness, and the print is stamped
 * with when it was fetched rather than when it traded: folded in, an
 * after-hours lull would open a new five-minute bar at a price nothing traded
 * at in it. The line is the feed's own points, and nothing else.
 *
 * ## Why there is no cache here
 *
 * An earlier version memoised by `(symbol, range)` in an unbounded `Map` with no
 * invalidation, which froze the readout at whatever the first render saw.
 * Caching belongs to the store that owns the fetch, and `state/bars.svelte.ts`
 * has it with a TTL.
 */

/* ---- Session clock ------------------------------------------------------ */

const PRE_OPEN = 4 * 60;
const SESSION_OPEN = 9 * 60 + 30;
const SESSION_CLOSE = 16 * 60;
const POST_CLOSE = 20 * 60;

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

/** The Night Session opens at 21:00 ET, the evening before the day it trades for. */
const NIGHT_OPEN = 21 * 60;
/** Where 21:00 the evening before sits on a trade day's clock: three hours before its midnight. */
const NIGHT_FROM = NIGHT_OPEN - 24 * 60;

/** `YYYY-MM-DD` one calendar day on, or back. */
function shiftDate(date: string, days: number): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * The trade date an intraday instant belongs to: its own Eastern date, except
 * from 21:00, which is the Night Session of the next calendar day's trade
 * date — Sunday 21:30 is Monday's (`design/overnight-session.md`, B4).
 */
function tradeDay(ms: number): string {
	const e = eastern(ms);
	return e.minutes >= NIGHT_OPEN ? shiftDate(e.date, 1) : e.date;
}

/**
 * An instant's place on its trade day's clock, in minutes after that day's
 * midnight — negative for the evening before (21:00 is −180), so a night line
 * and the session that follows it share one axis.
 */
function dayMinutes(ms: number, day: string): number {
	const e = eastern(ms);
	return e.date === day ? e.minutes : e.date === shiftDate(day, -1) ? e.minutes - 24 * 60 : e.minutes;
}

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
 * The print is the snapshot's headline price — Nasdaq's, from the server's
 * price store, the same figure the header and the readout show — so the chart,
 * the readout and the header agree. No other price feeds it. Its `at` is when
 * Nasdaq answered the sweep that priced it: up to 20 s old for a fast-tier
 * name in the session, five minutes for a slow one.
 *
 * `marketOpen` is Nasdaq's own market status, the one the top bar shows, and it
 * is the gate rather than the clock because the clock cannot see a weekend or a
 * holiday through the snapshot: `at` is when the price was read, not when the
 * name last traded, so a quote read on a Sunday afternoon reads as
 * mid-session. Outside the session the store answers the last regular close,
 * which the daily bars already hold; folded in under a Sunday stamp it drew a
 * Sunday bar.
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

/* ---- The extended hours on 1D ------------------------------------------ */

/** The stretch of the Eastern clock a `1D` chart spans, in minutes after midnight. */
export interface DayWindow {
	/** Negative from the evening before: 21:00 is −180 (`NIGHT_FROM`). */
	from: number;
	to: number;
	/** The trade date the window is on, `YYYY-MM-DD`, when a night widens it to the evening before. */
	day?: string;
}

/** The regular session alone: what `1D` spans with no extended bars to draw. */
export const REGULAR_WINDOW: DayWindow = { from: SESSION_OPEN, to: SESSION_CLOSE };

export interface IntradayDay {
	/** Every bar the chart draws, oldest first: `pre`, then `regular`, then `post`. */
	bars: ApiBar[];
	/** The regular session — coloured, washed, and the only part the readout reads. */
	regular: ApiBar[];
	/**
	 * The grey line to the left: the Night Session's bars (from 21:00 the
	 * evening before) and the pre-market's, in that order. Empty once the
	 * session has opened.
	 */
	pre: ApiBar[];
	/** After-hours bars drawn grey to the right. */
	post: ApiBar[];
	window: DayWindow;
}

/**
 * The grey line, with the header's extended-hours print folded into it.
 *
 * The extended bars are the chart feed's five-minute buckets and the header's
 * print is the newer of the extended-trading table's newest trade and that
 * same feed's last minute (`domain/extendedPrint`; owner, 9 November 2026), so
 * the header is never behind the line the server read; the page re-reads the
 * two on different clocks, so between reads the header can run ahead of it.
 * The print carries the time it *traded* (`tradedAt`), so it can be placed on
 * the line exactly as the live price is placed on the session's
 * (`withLatest`): inside the session's last bucket it moves that bar's close
 * and stretches its range; in a later bucket of the same session it opens a
 * new bar at that price (owner, 6 November 2026).
 *
 * Untouched whenever the print does not belong there: no bars read yet, no
 * price, no `tradedAt` (a fetch time is not a trade time), a print outside its
 * session's hours, one from another day than the line's, or one older than
 * the line's last bar of that session — the chart feed already has it, and
 * an older trade must not rewrite a newer close.
 */
export function withExtendedPrint(
	extended: ApiBar[] | undefined,
	print: Pick<ApiExtended, 'session' | 'px' | 'tradedAt'> | undefined
): ApiBar[] | undefined {
	if (!extended || !print || !positive(print.px) || print.tradedAt === undefined) return extended;
	const session = print.session;
	if (session !== 'pre' && session !== 'post' && session !== 'night') return extended;
	if (!Number.isFinite(print.tradedAt)) return extended;

	const at = eastern(print.tradedAt);
	let index = -1;
	for (let i = extended.length - 1; i >= 0; i--) {
		if (extended[i].session === session) {
			index = i;
			break;
		}
	}
	const last = index >= 0 ? extended[index] : undefined;
	// The night print joins a night line the chart feed has begun; before its
	// first minute the stored session stands on `1D` (`domain/overnightDay.ts`),
	// and one folded point must not replace it.
	if (session === 'night' && !last) return extended;

	// Its session's hours, on the Eastern clock. After an early close the
	// chart feed already marks bars from 13:00 as `post`; a print at or after
	// such a bar is in the same session.
	const inHours =
		session === 'night'
			? at.minutes >= NIGHT_OPEN || at.minutes < PRE_OPEN
			: session === 'pre'
			? at.minutes >= PRE_OPEN && at.minutes < SESSION_OPEN
			: at.minutes < POST_CLOSE &&
				(at.minutes >= SESSION_CLOSE || (last !== undefined && print.tradedAt >= Date.parse(last.date)));
	if (!inHours) return extended;

	const reference = last ?? extended[extended.length - 1];
	if (reference && tradeDay(Date.parse(reference.date)) !== tradeDay(print.tradedAt)) return extended;

	const bucket = Math.floor(print.tradedAt / INTRADAY_BUCKET_MS) * INTRADAY_BUCKET_MS;
	const px = print.px;

	if (last) {
		const lastStart = Date.parse(last.date);
		if (bucket < lastStart) return extended;
		if (bucket === lastStart) {
			const bar = { ...last, high: Math.max(last.high, px), low: Math.min(last.low, px), close: px };
			return [...extended.slice(0, index), bar, ...extended.slice(index + 1)];
		}
	}

	const bar: ApiBar = { date: new Date(bucket).toISOString(), open: px, high: px, low: px, close: px, session };
	// With no bar of its session yet, a pre-market print follows the night's
	// line and a night print opens it; an after-hours one goes last.
	const nightEnd = extended.findLastIndex((b) => b.session === 'night') + 1;
	const after = index >= 0 ? index + 1 : session === 'post' ? extended.length : session === 'pre' ? nightEnd : 0;
	return [...extended.slice(0, after), bar, ...extended.slice(after)];
}

/**
 * Which bars a `1D` chart draws, and across how much of the clock.
 *
 * `regular` is the session (with the live price already folded in); `extended`
 * is the day's marked pre- and post-market bars, or `undefined` while they
 * have not arrived or could not be read. The result is the same bars split by session, plus
 * the window the axis spans.
 *
 * - **One day.** The day drawn is the regular session's; with no regular bar
 *   yet, the newest extended bar's. Extended bars from any other day are
 *   dropped rather than drawn beside the wrong session.
 * - **The Night Session with the pre-market, before the open.** From 21:00
 *   the chart feed's day is the next trade date's, and its night minutes
 *   belong to it (`tradeDay`): one grey line runs through the night and the
 *   pre-market, the axis from 21:00 the evening before to 16:00, and both
 *   fall away at the open exactly as the pre-market alone does
 *   (`design/overnight-session.md`, B4; owner, 11 December 2026).
 * - **Pre-market only before the open.** Once the regular session has a bar,
 *   the open itself carries what the pre-market said — the gap from the
 *   previous close the dashed line marks — and keeping five and a half grey
 *   hours to the left would squeeze the session into two-fifths of a phone's
 *   width. Before the open there is no session to squeeze, and the grey line
 *   is the only thing the day has traded. Its window then runs to 16:00, the
 *   way a session in progress is drawn partway across its own.
 * - **After hours whenever it exists.** The axis runs to 20:00 from the first
 *   after-hours bar, as it runs to 16:00 from the first regular one.
 * - **Absent means absent.** No extended bar drawn, no extended time on the
 *   axis: the window is 09:30–16:00 exactly, with no padding for hours that
 *   did not trade.
 */
export function intradayDay(
	regular: ApiBar[] | undefined,
	extended: ApiBar[] | undefined
): IntradayDay {
	const session = (regular ?? []).filter((b) => b.session === undefined);
	const outside = (extended ?? []).filter((b) => b.session !== undefined);
	const dayOf = (b: ApiBar) => tradeDay(Date.parse(b.date));

	const anchor = session[session.length - 1] ?? outside[outside.length - 1];
	if (!anchor) return { bars: [], regular: [], pre: [], post: [], window: REGULAR_WINDOW };
	const day = dayOf(anchor);

	const sameDay = outside.filter((b) => dayOf(b) === day);
	const night = session.length ? [] : sameDay.filter((b) => b.session === 'night');
	const pre = [...night, ...(session.length ? [] : sameDay.filter((b) => b.session === 'pre'))];
	const post = sameDay.filter((b) => b.session === 'post');

	return {
		bars: [...pre, ...session, ...post],
		regular: session,
		pre,
		post,
		window: {
			from: night.length ? NIGHT_FROM : pre.length ? PRE_OPEN : SESSION_OPEN,
			to: post.length ? POST_CLOSE : SESSION_CLOSE,
			...(night.length ? { day } : {})
		}
	};
}

/**
 * The level one bar's move is measured from, for the chart's hover readout.
 *
 * An after-hours bar is measured from the session's own close — the official
 * one (`closeOn`) when the daily bars carry it, else the last regular bar — as
 * the header's after-hours print is (`domain/extendedBasis`).
 * A regular or pre-market bar is measured from the previous session's close,
 * the figure every day-change on screen uses.
 */
export function moveBasis(
	bar: Pick<ApiBar, 'session'>,
	day: Pick<IntradayDay, 'regular'>,
	prevClose: number | undefined,
	sessionClose?: number
): number | undefined {
	if (bar.session !== 'post') return prevClose;
	if (positive(sessionClose)) return sessionClose;
	return day.regular[day.regular.length - 1]?.close ?? prevClose;
}

/**
 * The official close of the session an intraday series covers, from the daily
 * bars — what an after-hours bar is measured from.
 *
 * Not the last five-minute bar's close: that is the feed's 15:59 point, and on
 * 30 October 2026 RIVN's read 12.19 against an official 12.16, which put the
 * chart's after-hours move at −0.49% beside the header's −0.24%. Absent until
 * the daily history carries that session.
 */
export function closeOn(
	daily: ApiBar[] | undefined,
	intraday: ApiBar[] | undefined
): number | undefined {
	const last = intraday?.[intraday.length - 1];
	if (!last || !daily?.length) return undefined;
	const session = eastern(Date.parse(last.date)).date;
	return daily.find((b) => b.date === session)?.close;
}

/* ---- What the chart draws ---------------------------------------------- */

/**
 * What each daily range means: the sessions its Performance row counts, plus
 * the close before them as the baseline (#267).
 *
 * `1M` is 21 sessions, `3M` 63, `6M` 126, `1Y` 252 — the same counts
 * `trailingReturn` is given for `TrailingReturns` in `market.ts`, so the
 * chart's readout for a name at a close is Overview's row to the cent. Counted
 * in sessions rather than calendar months because a month holds 20–23 of them,
 * and a window that starts a few days before the row's baseline puts a
 * different number under the same label.
 *
 * The server fetches more than this (`RANGE_DAYS` in `market.ts`, calendar
 * days, because the upstream takes a date window and is answered with fewer
 * bars) so there is always a baseline to cut back to; this is where the
 * surplus is trimmed, before anything is drawn or summarised. `5Y` has no
 * Performance row and keeps its calendar reach, `RANGE_MONTHS`. `5D` counts
 * sessions too, and `1D` is already exactly one. These are `5D`'s daily
 * closes — its fallback, and its readout; the intraday `5D` the chart draws
 * when five sessions were collected is `domain/fiveDay.ts`.
 *
 * The 20- and 200-day means are not cut here: they seed from `meanHistory`'s
 * own bars (`domain/chartOverlays.ts`), never from this window.
 */
export const RANGE_SESSIONS: Partial<Record<BarRange, number>> = {
	'1M': 21,
	'3M': 63,
	'6M': 126,
	'1Y': 252
};

const RANGE_MONTHS: Partial<Record<BarRange, number>> = { '5Y': 60 };

const FIVE_DAYS = 5;

/**
 * The bars a range's chart covers, oldest first. A daily range is its
 * sessions plus the baseline close before them; a name with fewer bars than
 * that draws what it has, never padded.
 */
export function chartWindow<T extends Pick<ApiBar, 'date'>>(bars: T[] | undefined, range: BarRange): T[] {
	if (!bars?.length) return [];
	if (range === '5D') return bars.slice(-FIVE_DAYS);

	const sessions = RANGE_SESSIONS[range];
	if (sessions) return bars.slice(-(sessions + 1));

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
 * flat gaps, as on any price chart. `1D` places each bar on the clock
 * instead, across the day's `window` — 09:30 to 16:00 for the regular session
 * alone, wider by whichever extended session is drawn (`intradayDay`) — so a
 * session still in progress draws as a line that stops partway across rather
 * than one stretched to fill the width.
 */
export function positions(
	bars: readonly Pick<ApiBar, 'date'>[],
	range: BarRange,
	window: DayWindow = REGULAR_WINDOW
): number[] {
	if (range === '1D') {
		const span = window.to - window.from;
		const day = window.day;
		return bars.map(
			(b) => ((day ? dayMinutes(Date.parse(b.date), day) : eastern(Date.parse(b.date)).minutes) - window.from) / span
		);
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

	// The trade date's: a night bar at 21:00 is the next day's session.
	const session = tradeDay(Date.parse(first.date));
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
	bars: ChartPoint[] | undefined,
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

export interface CalibratedPriceAxis {
	/** Grid line price levels inside `[lo, hi]`, ascending. */
	ticks: number[];
	/** Subset of `ticks` whose labels clear `tagY` (when given) and respect vertical spacing. */
	labels: number[];
}

export interface CalibratedAxisOptions {
	/** Usable vertical plot height in pixels (`plotBottom - TOP`). */
	plotHeight: number;
	/** Top pixel offset (`TOP`) of the plot area, default `0`. */
	top?: number;
	/** Minimum vertical pixel spacing between adjacent tick labels, default `28`. */
	minGap?: number;
	/** Desired minimum visible label count, default `3`. */
	minLabels?: number;
	/** Desired maximum visible label count, default `4`. */
	maxLabels?: number;
	/** Optional pixel y-position of the current price tag on the axis. */
	tagY?: number;
	/** Minimum vertical pixel clearance between a label and `tagY`, default `18`. */
	tagClearance?: number;
}

const NICE_MULTIPLIERS = [1, 1.5, 2, 2.5, 5] as const;

/**
 * Calibrated price ticks and visible labels for a chart of known pixel height.
 *
 * `priceTicks` alone rounds its step strictly upward from `(hi - lo) / target`,
 * which can pick a step so coarse (e.g. `50` across a `120`-point span) that
 * only two grid lines land in view and clearing the current price tag leaves a
 * single label. Evaluating candidate nice steps (`1, 1.5, 2, 2.5, 5 × 10^k`,
 * preferring `1, 2, 2.5, 5` whenever they yield 3–4 labels) against both the
 * usable pixel height and the tag's clearance reliably keeps 3–4 readable,
 * evenly-spaced labels across desktop and phone charts alike.
 */
export function calibratedPriceTicks(
	lo: number,
	hi: number,
	opts: CalibratedAxisOptions
): CalibratedPriceAxis {
	const { plotHeight } = opts;
	if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi) || !(plotHeight > 0)) {
		return { ticks: [], labels: [] };
	}

	const span = hi - lo;
	const top = opts.top ?? 0;
	const minGap = opts.minGap ?? 28;
	const minLabels = opts.minLabels ?? 3;
	const maxLabels = opts.maxLabels ?? 4;
	const tagClearance = opts.tagClearance ?? 18;
	const tagY = opts.tagY;
	const targetCount = plotHeight >= 150 ? maxLabels : minLabels;

	const yOf = (v: number) => top + ((hi - v) / span) * plotHeight;
	const baseExp = Math.floor(Math.log10(span));

	let best: { ticks: number[]; labels: number[]; score: number } | undefined;

	for (let exp = baseExp - 2; exp <= baseExp + 1; exp++) {
		const power = 10 ** exp;
		for (const mult of NICE_MULTIPLIERS) {
			const step = mult * power;
			const intervals = span / step;
			if (intervals < 1 || intervals > 12) continue;

			// Avoid 3-decimal steps like 0.025 when the axis formats two decimals
			// (e.g. $0.91–$1.04), unless the span itself is sub-dime.
			if (step >= 0.01 && span >= 0.05 && Math.abs(step * 100 - Math.round(step * 100)) > 1e-6) {
				continue;
			}

			const decimals = Math.max(0, 2 - Math.floor(Math.log10(step)));
			const ticks: number[] = [];
			for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) {
				const v = Number((k * step).toFixed(decimals));
				if (v >= lo - step * 1e-9 && v <= hi + step * 1e-9) ticks.push(v);
			}
			if (!ticks.length) continue;

			const stepPx = (step / span) * plotHeight;
			const labels =
				tagY === undefined
					? ticks
					: ticks.filter((t) => Math.abs(yOf(t) - tagY) >= tagClearance);

			const count = labels.length;
			let score = 0;

			// Never allow labels to physically overlap (`< 16px`), and prefer
			// `minGap` spacing while ensuring we do not collapse to 0–1 labels
			// when a slightly tighter well-separated step (>= 18px) holds 3–4.
			if (stepPx < 16) {
				score += 2000 + (16 - stepPx) * 40;
			} else if (stepPx < minGap) {
				score += 240 + (minGap - stepPx) * 30;
			}

			if (count <= 1) {
				score += 800 + (1 - count) * 200;
			} else if (count < minLabels) {
				score += (minLabels - count) * 200;
			} else if (count > maxLabels) {
				score += (count - maxLabels) * 40;
			}

			if (ticks.length > maxLabels + 2) {
				score += (ticks.length - (maxLabels + 2)) * 12;
			}

			score += Math.abs(count - targetCount) * 5;
			score += mult === 1.5 ? 8 : mult === 2.5 ? 2 : mult === 2 ? 1 : 0;

			if (!best || score < best.score) {
				best = { ticks, labels, score };
			}
		}
	}

	return best ? { ticks: best.ticks, labels: best.labels } : { ticks: [], labels: [] };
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
export function timeTicks(
	bars: readonly Pick<ApiBar, 'date'>[],
	range: BarRange,
	window: DayWindow = REGULAR_WINDOW,
	timeZone?: string,
	now: number = Date.now()
): TimeTick[] {
	if (range === '1D') {
		// Every hour inside the window while it is the session's six and a half;
		// every second hour once the extended hours widen it, so a sixteen-hour
		// day offers labels a reader can count in rather than fifteen to thin.
		//
		// The window is New York's and stays so — it is where the bars sit — but
		// the hours labelled are the reader's (owner, 6 November 2026): whole
		// hours on the reader's clock, placed at the instant they fall in the
		// session, so a reader in a half-hour zone gets 20:00, not 19:30.
		const span = window.to - window.from;
		const step = span > SESSION_CLOSE - SESSION_OPEN ? 2 : 1;
		const last = bars[bars.length - 1];
		const day = window.day ?? eastern(last ? Date.parse(last.date) : now).date;
		const start =
			window.from < 0 ? easternInstant(shiftDate(day, -1), window.from + 24 * 60) : easternInstant(day, window.from);
		const spanMs = span * 60_000;
		const first = start + (60 - (readerClock(start, timeZone).minutes % 60)) * 60_000;
		const out: TimeTick[] = [];
		for (let t = first; t < start + spanMs; t += 3_600_000) {
			const c = readerClock(t, timeZone);
			if (Math.floor(c.minutes / 60) % step) continue;
			out.push({ x: (t - start) / spanMs, label: c.time });
		}
		return out;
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

/**
 * The hover readout's date: the time on `1D`, the full date otherwise.
 *
 * The time is the reader's, with their zone's name, and so is the date beside
 * it: a bar at 10:00 in New York is 00:00 the next day in Tokyo, and "Nov 6 ·
 * 00:00" is the only pair that names that instant. A daily bar's date is the
 * session's, as the exchange dates it, and is never moved.
 */
export function pointLabel(
	bar: Pick<ApiBar, 'date' | 'session'>,
	range: BarRange,
	timeZone?: string
): string {
	if (range !== '1D') return monthDayYear(bar.date);
	const c = readerClock(Date.parse(bar.date), timeZone);
	const at = `${monthDay(c.date)} · ${c.time} ${c.zone}`;
	if (bar.session === 'pre') return `${at} · Pre-market`;
	if (bar.session === 'post') return `${at} · After hours`;
	if (bar.session === 'night') return `${at} · Overnight`;
	return at;
}

/* ---- The toolbar readout ------------------------------------------------ */

/**
 * What the selected range did, for the toolbar when nothing is hovered.
 *
 * The readout used to be the last bar's open, high, low and close, which on
 * the session's bar are the figures the quote header prints one row up. A
 * reader on `3M` wants what the three months did: the move since the window
 * began, as a percentage and an absolute, then the window's high and low —
 * "Since Aug 13 +17.38% +53.06 · High 360.48 · Low 302.05".
 *
 * The window and the baseline are the chart's own, so the readout and the
 * line's colour cannot disagree:
 *
 * - **`1D`** is the regular session's bars (the extended hours are context,
 *   drawn grey, and not in the move), measured from the previous close —
 *   `baselineOf`'s rule, and the dashed line's level. Without that close yet
 *   it is measured from the session's first bar, as the line is coloured, and
 *   the label names that bar's time on the reader's clock.
 *   Overnight, when `1D` draws the stored session (`domain/overnightDay.ts`),
 *   it is that session's closes, from the same previous close, and its high
 *   and low are dashes: closes have none.
 * - **`5D` intraday** is the fifteen-minute line `fiveDay` assembled, from its
 *   first point; its high and low are those five sessions' daily bars, whose
 *   range the closes cannot see.
 * - **Every other range**, and `5D`'s five daily closes, is `chartWindow`.
 *
 * High and low are the bars' own highs and lows, not the highest close, so
 * they can sit above and below the line, as the session's do above the `1D`
 * line. `bars` is the page's `shown`, with the live price folded in.
 *
 * `undefined` while the bars — or `5D`'s other reads — are still out. Absent
 * figures are a dash; a window with one bar has no move, a dash rather than
 * `0.00%`, unless `1D` measures that bar from the previous close.
 */
export interface RangeSummary {
	/** "Since Aug 13", "Since prev close". */
	since: string;
	pct: string;
	abs: string;
	/** The line's colour: up when the last close is at or above the baseline. */
	dir?: 'up' | 'down';
	high: string;
	low: string;
}

export interface RangeSummaryInput {
	range: BarRange;
	/** The range's bars with the live price folded in (`withLatest`). */
	bars: ApiBar[] | undefined;
	/** `1D`'s previous close (`closeBefore`). */
	prevClose?: number;
	/** `5D`'s chart (`fiveDay`); `undefined` there while its reads are out. */
	fiveDay?: FiveDay;
	/** `1D` overnight: the stored session drawn in place of an empty read (`overnightDay`). */
	overnight?: Pick<OvernightDay, 'points'>;
	timeZone?: string;
}

export function rangeSummary(input: RangeSummaryInput): RangeSummary | undefined {
	const { range, bars, prevClose, fiveDay, overnight, timeZone } = input;
	if (!bars) return undefined;
	if (range === '5D' && !fiveDay) return undefined;

	let closes: { date: string; close: number }[];
	let span: Pick<ApiBar, 'high' | 'low'>[];
	let since: string | undefined;
	let from: number | undefined;

	if (range === '1D') {
		const regular = overnight ? [] : intradayDay(bars, undefined).regular;
		const session = overnight ? overnight.points : regular;
		closes = session;
		// Fifteen-minute closes have no high or low: a dash, never the highest close.
		span = regular;
		if (positive(prevClose)) {
			from = prevClose;
			since = 'Since prev close';
		} else if (session[0]) {
			const c = readerClock(Date.parse(session[0].date), timeZone);
			since = `Since ${c.time} ${c.zone}`;
			if (session.length > 1) from = session[0].close;
		}
	} else if (fiveDay?.kind === 'intraday') {
		closes = fiveDay.points;
		const dates = new Set(fiveDay.sessions.map((s) => s.date));
		const daily = bars.filter((b) => dates.has(b.date.slice(0, 10)));
		span = daily.length ? daily : closes.map((p) => ({ high: p.close, low: p.close }));
		if (fiveDay.sessions[0]) since = `Since ${monthDay(fiveDay.sessions[0].date)}`;
		if (closes.length > 1) from = closes[0].close;
	} else {
		closes = span = range === '5D' && fiveDay?.kind === 'daily' ? fiveDay.bars : chartWindow(bars, range);
		if (closes[0]) since = `Since ${monthDay(closes[0].date.slice(0, 10))}`;
		if (closes.length > 1) from = closes[0].close;
	}

	const last = closes[closes.length - 1]?.close;
	const highs = span.map((b) => b.high).filter(positive);
	const lows = span.map((b) => b.low).filter(positive);
	const move = positive(from) && positive(last) ? last - from : undefined;

	return {
		since: since ?? (range === '1D' ? 'Since prev close' : `Since ${NONE}`),
		pct: move === undefined ? NONE : pct((move / from!) * 100),
		abs: move === undefined ? NONE : signed(move),
		dir: move === undefined ? undefined : move >= 0 ? 'up' : 'down',
		high: highs.length ? num(Math.max(...highs)) : NONE,
		low: lows.length ? num(Math.min(...lows)) : NONE
	};
}

/** A point the chart draws: a daily or intraday bar, or `5D`'s fifteen-minute close. */
export type ChartPoint = Pick<ApiBar, 'date' | 'close' | 'session'> &
	Partial<Pick<ApiBar, 'open' | 'high' | 'low'>>;

/** The point under the chart's pointer, with the range its date is read on. */
export interface HoverBar {
	bar: ChartPoint;
	range: BarRange;
}

/** One bar under the pointer, for the toolbar while the chart is hovered. */
export interface BarReadout {
	/** `pointLabel`'s date — the time on the reader's clock for an intraday bar. */
	date: string;
	o: string;
	h: string;
	l: string;
	c: string;
}

/**
 * The hovered bar's date and open, high, low and close.
 *
 * `5D`'s intraday points are fifteen-minute closes and carry no open, high or
 * low, so those three are dashes there, never the close repeated.
 */
export function barReadout(
	bar: ChartPoint,
	range: BarRange,
	timeZone?: string
): BarReadout {
	return {
		date: pointLabel(bar, range, timeZone),
		o: numOr(bar.open),
		h: numOr(bar.high),
		l: numOr(bar.low),
		c: numOr(bar.close)
	};
}
