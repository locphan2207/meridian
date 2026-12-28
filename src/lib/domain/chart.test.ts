import { describe, expect, it } from 'vitest';

import type { ApiBar } from '$lib/data/api';
import type { FiveDay } from './fiveDay';
import {
	baselineOf,
	calibratedPriceTicks,
	closeBefore,
	closeOn,
	barReadout,
	chartWindow,
	intradayDay,
	moveBasis,
	pointLabel,
	REGULAR_WINDOW,
	positions,
	rangeSummary,
	priceTicks,
	RANGE_SESSIONS,
	timeTicks,
	trendLine,
	withExtendedPrint,
	withLatest,
	type LivePrint
} from './chart';
import { trailingReturn } from './stats';

/**
 * The chart's pure half.
 *
 * Most of this is about `withLatest`, because it is the one place a wrong
 * answer is invisible: a candle that should have moved and didn't looks exactly
 * like a quiet market. Every instant below is written in New York time, with
 * the October offset (UTC−4), so a reader can check the session arithmetic
 * without converting.
 */

const et = (date: string, time: string) => Date.parse(`${date}T${time}-04:00`);
const iso = (date: string, time: string) => new Date(et(date, time)).toISOString();

const day = (date: string, close: number, extra: Partial<ApiBar> = {}): ApiBar => ({
	date,
	open: close,
	high: close,
	low: close,
	close,
	volume: 1000,
	...extra
});

const print = (at: number, px: number, extra: Partial<LivePrint> = {}): LivePrint => ({
	at,
	px,
	...extra
});

describe('withLatest — daily ranges', () => {
	const history = [day('2026-10-14', 100), day('2026-10-15', 101)];

	it('moves the last candle when the print is from its session', () => {
		const out = withLatest(history, print(et('2026-10-15', '14:00:00'), 104, { high: 105, low: 99 }), '3M', true)!;
		expect(out).toHaveLength(2);
		expect(out[1]).toMatchObject({ date: '2026-10-15', open: 101, high: 105, low: 99, close: 104 });
	});

	it('appends today when the history has not caught up yet', () => {
		const out = withLatest(
			history,
			print(et('2026-10-16', '10:15:00'), 103, { open: 102, high: 103.5, low: 101.5, volume: 500 }),
			'1M',
			true
		)!;
		expect(out).toHaveLength(3);
		expect(out[2]).toEqual({ date: '2026-10-16', open: 102, high: 103.5, low: 101.5, close: 103, volume: 500 });
	});

	it('leaves volume absent on a new candle when the snapshot has none', () => {
		const out = withLatest(history, print(et('2026-10-16', '10:15:00'), 103), '1M', true)!;
		expect('volume' in out[2]).toBe(false);
	});

	it('ignores pre-market and after-hours prints', () => {
		expect(withLatest(history, print(et('2026-10-16', '08:00:00'), 90), '1Y', true)).toBe(history);
		expect(withLatest(history, print(et('2026-10-15', '17:30:00'), 90), '1Y', true)).toBe(history);
	});

	it('ignores a print older than the last candle', () => {
		expect(withLatest(history, print(et('2026-10-14', '12:00:00'), 90), '1Y', true)).toBe(history);
	});

	it('leaves the bars alone while the market is closed', () => {
		// A Sunday quote, stamped when it was fetched, at Friday's after-hours price.
		expect(withLatest(history, print(et('2026-10-18', '13:07:00'), 213.75), '1Y', false)).toBe(history);
	});

	it('never invents history', () => {
		expect(withLatest([], print(et('2026-10-16', '12:00:00'), 90), '1Y', true)).toEqual([]);
		expect(withLatest(undefined, print(et('2026-10-16', '12:00:00'), 90), '1Y', true)).toBeUndefined();
		expect(withLatest(history, undefined, '1Y', true)).toBe(history);
	});
});

describe('withLatest — 1D', () => {
	const session = [
		{ date: iso('2026-10-16', '09:30:00'), open: 10, high: 10.5, low: 9.8, close: 10.2 },
		{ date: iso('2026-10-16', '09:35:00'), open: 10.2, high: 10.3, low: 10.1, close: 10.25 }
	];

	it('moves the last five-minute candle for a print inside it', () => {
		const out = withLatest(session, print(et('2026-10-16', '09:38:20'), 10.6), '1D', true)!;
		expect(out).toHaveLength(2);
		expect(out[1]).toMatchObject({ open: 10.2, high: 10.6, low: 10.1, close: 10.6 });
	});

	it('opens a new candle in a later bucket', () => {
		const out = withLatest(session, print(et('2026-10-16', '09:47:10'), 10.4), '1D', true)!;
		expect(out).toHaveLength(3);
		expect(out[2]).toEqual({ date: iso('2026-10-16', '09:45:00'), open: 10.4, high: 10.4, low: 10.4, close: 10.4 });
	});

	it('puts the closing print on the 15:55 candle', () => {
		const late = [{ date: iso('2026-10-16', '15:55:00'), open: 11, high: 11, low: 11, close: 11 }];
		const out = withLatest(late, print(et('2026-10-16', '16:00:00'), 11.2), '1D', true)!;
		expect(out).toHaveLength(1);
		expect(out[0].close).toBe(11.2);
	});

	it('leaves yesterday’s session alone', () => {
		expect(withLatest(session, print(et('2026-10-19', '09:31:00'), 12), '1D', true)).toBe(session);
	});
});

/** Sixty consecutive days from 1 Aug 2026, closes 100, 101, 102… */
const sixty = Array.from({ length: 60 }, (_, i) => {
	const d = new Date(Date.UTC(2026, 7, 1) + i * 864e5).toISOString().slice(0, 10);
	return day(d, 100 + i);
});

describe('chartWindow', () => {
	/** `n` weekday-less consecutive sessions ending 13 Nov 2026, closes 100, 101… */
	const run = (n: number) =>
		Array.from({ length: n }, (_, i) =>
			day(new Date(Date.UTC(2026, 10, 13) - (n - 1 - i) * 864e5).toISOString().slice(0, 10), 100 + i * 0.37 + (i % 7))
		);

	it('pins each daily range to its Performance row sessions plus the baseline close', () => {
		const long = run(300);
		for (const [range, n] of [['1M', 21], ['3M', 63], ['6M', 126], ['1Y', 252]] as const) {
			expect(RANGE_SESSIONS[range]).toBe(n);
			const w = chartWindow(long, range);
			expect(w).toHaveLength(n + 1);
			expect(w.at(-1)).toBe(long.at(-1));
			expect(w[0]).toBe(long[long.length - 1 - n]);
		}
	});

	it('reads the same move as the Performance row over the same closes', () => {
		const long = run(300);
		const closes = long.map((b) => b.close);
		for (const [range, n] of [['1M', 21], ['3M', 63], ['6M', 126], ['1Y', 252]] as const) {
			const summary = rangeSummary({ range, bars: long })!;
			const row = trailingReturn(closes, n)!;
			expect(summary.pct).toBe(`${row >= 0 ? '+' : ''}${row.toFixed(2)}%`);
		}
	});

	it('draws what a short history has, never padded', () => {
		const young = run(40);
		expect(chartWindow(young, '3M')).toEqual(young);
		expect(chartWindow(young, '1M')).toHaveLength(22);
		expect(chartWindow(run(10), '1Y')).toHaveLength(10);
	});

	it('leaves 5Y on its calendar reach', () => {
		const w = chartWindow(sixty, '5Y');
		expect(w).toHaveLength(60);
	});

	it('shows five sessions for 5D, and one session as given for 1D', () => {
		expect(chartWindow(sixty, '5D').map((b) => b.date)).toEqual([
			'2026-09-25',
			'2026-09-26',
			'2026-09-27',
			'2026-09-28',
			'2026-09-29'
		]);
		expect(chartWindow(sixty, '1D')).toBe(sixty);
	});

	it('is empty, not missing, for no bars', () => {
		expect(chartWindow([], '1Y')).toEqual([]);
		expect(chartWindow(undefined, '1Y')).toEqual([]);
	});
});

describe('positions', () => {
	it('spaces sessions evenly on daily ranges', () => {
		expect(positions(sixty.slice(0, 5), '5D')).toEqual([0, 0.25, 0.5, 0.75, 1]);
		expect(positions([day('2026-10-16', 1)], '1Y')).toEqual([0.5]);
	});

	it('puts 1D bars on the session clock, so a day in progress stops partway', () => {
		const session = [
			{ date: iso('2026-10-16', '09:30:00'), open: 1, high: 1, low: 1, close: 1 },
			{ date: iso('2026-10-16', '12:45:00'), open: 1, high: 1, low: 1, close: 1 }
		];
		expect(positions(session, '1D')).toEqual([0, 0.5]);
	});
});

describe('closeBefore', () => {
	it('finds the close of the session before the one 1D draws', () => {
		const daily = [day('2026-10-14', 221.3), day('2026-10-15', 217.23), day('2026-10-16', 214.13)];
		const friday = [{ date: iso('2026-10-16', '09:30:00'), open: 1, high: 1, low: 1, close: 1 }];
		expect(closeBefore(daily, friday)).toBe(217.23);
		expect(closeBefore(undefined, friday)).toBeUndefined();
		expect(closeBefore(daily, [])).toBeUndefined();
	});
});

describe('baselineOf', () => {
	const bars = [day('2026-10-15', 100), day('2026-10-16', 104)];

	it('is yesterday’s close on 1D, when there is one', () => {
		expect(baselineOf(bars, '1D', 98.5)).toBe(98.5);
		expect(baselineOf(bars, '1D', undefined)).toBe(100);
	});

	it('is the first close in the window otherwise', () => {
		expect(baselineOf(bars, '3M', 98.5)).toBe(100);
		expect(baselineOf([], '3M')).toBeUndefined();
	});
});

describe('priceTicks', () => {
	it('picks round steps a reader can add up', () => {
		expect(priceTicks(188.2, 243.7, 4)).toEqual([200, 220, 240]);
		expect(priceTicks(213.4, 218.9, 4)).toEqual([214, 216, 218]);
		expect(priceTicks(0.91, 1.04, 4)).toEqual([0.95, 1]);
	});

	it('returns nothing for a span it cannot divide', () => {
		expect(priceTicks(5, 5)).toEqual([]);
		expect(priceTicks(6, 5)).toEqual([]);
	});
});

describe('calibratedPriceTicks', () => {
	const yOf = (lo: number, hi: number, plotHeight: number, top = 14) => (v: number) =>
		top + ((hi - v) / (hi - lo)) * plotHeight;

	it('avoids collapsing to a single tick above the current price badge (NVDA-like 120pt span)', () => {
		const lo = 130;
		const hi = 248;
		const plotHeight = 176;
		const tagY = yOf(lo, hi, plotHeight)(140.05);
		const axis = calibratedPriceTicks(lo, hi, { plotHeight, top: 14, tagY, tagClearance: 18 });
		expect(axis.ticks).toEqual([150, 175, 200, 225]);
		expect(axis.labels).toEqual([175, 200, 225]);
		expect(axis.labels.length).toBeGreaterThanOrEqual(3);
	});

	it('keeps 3 readable labels on mobile 124px plot for wide NVDA-like spans', () => {
		const lo = 108;
		const hi = 253;
		const plotHeight = 124;
		const tagY = yOf(lo, hi, plotHeight)(141.83);
		const axis = calibratedPriceTicks(lo, hi, {
			plotHeight,
			top: 14,
			minGap: 20,
			tagY,
			tagClearance: 18
		});
		expect(axis.labels.length).toBeGreaterThanOrEqual(3);
		expect(axis.labels.length).toBeLessThanOrEqual(4);
		for (const t of axis.labels) {
			expect(Math.abs(yOf(lo, hi, plotHeight)(t) - tagY)).toBeGreaterThanOrEqual(18 - 1e-6);
		}
	});

	it('keeps 3-4 readable labels on desktop and mobile across diverse spans and tag heights', () => {
		const spans: [number, number][] = [
			[166.5, 211.5],
			[104, 148],
			[130, 250],
			[108, 253],
			[188.2, 243.7],
			[213.4, 218.9],
			[12.4, 19.8],
			[490, 620],
			[5200, 6100]
		];

		for (const [lo, hi] of spans) {
			for (const frac of [0.1, 0.35, 0.5, 0.72, 0.9]) {
				const tagPrice = lo + (hi - lo) * frac;
				const deskH = 176;
				const deskY = yOf(lo, hi, deskH);
				const desk = calibratedPriceTicks(lo, hi, {
					plotHeight: deskH,
					top: 14,
					minGap: 26,
					tagY: deskY(tagPrice),
					tagClearance: 18
				});
				expect(desk.labels.length).toBeGreaterThanOrEqual(3);
				expect(desk.labels.length).toBeLessThanOrEqual(5);
				for (const t of desk.labels) {
					expect(Math.abs(deskY(t) - deskY(tagPrice))).toBeGreaterThanOrEqual(18 - 1e-6);
				}

				const mobH = 124;
				const mobY = yOf(lo, hi, mobH);
				const mob = calibratedPriceTicks(lo, hi, {
					plotHeight: mobH,
					top: 14,
					minGap: 20,
					tagY: mobY(tagPrice),
					tagClearance: 18
				});
				expect(mob.labels.length).toBeGreaterThanOrEqual(2);
				expect(mob.labels.length).toBeLessThanOrEqual(5);
				for (const t of mob.labels) {
					expect(Math.abs(mobY(t) - mobY(tagPrice))).toBeGreaterThanOrEqual(18 - 1e-6);
				}
			}
		}
	});

	it('keeps every tick label when there is no price tag (1D / 5D)', () => {
		const axis = calibratedPriceTicks(188.2, 243.7, { plotHeight: 176, top: 14 });
		expect(axis.labels).toEqual(axis.ticks);
		expect(axis.labels.length).toBeGreaterThanOrEqual(3);
		expect(axis.labels.length).toBeLessThanOrEqual(4);
	});

	it('returns empty arrays for invalid bounds or non-positive height', () => {
		expect(calibratedPriceTicks(100, 100, { plotHeight: 176 })).toEqual({ ticks: [], labels: [] });
		expect(calibratedPriceTicks(120, 100, { plotHeight: 176 })).toEqual({ ticks: [], labels: [] });
		expect(calibratedPriceTicks(100, 120, { plotHeight: 0 })).toEqual({ ticks: [], labels: [] });
	});
});

describe('timeTicks', () => {
	// A function: `bar` is declared further down the file.
	const sessionBars = () => [bar('2026-10-30', '09:30:00', 1), bar('2026-10-30', '15:55:00', 1)];

	it('labels the hours of the session on 1D', () => {
		expect(timeTicks(sessionBars(), '1D', REGULAR_WINDOW, 'America/New_York').map((t) => t.label)).toEqual([
			'10:00',
			'11:00',
			'12:00',
			'13:00',
			'14:00',
			'15:00'
		]);
	});

	it("labels the reader's hours at the same places, without moving the session", () => {
		const ny = timeTicks(sessionBars(), '1D', REGULAR_WINDOW, 'America/New_York');
		const la = timeTicks(sessionBars(), '1D', REGULAR_WINDOW, 'America/Los_Angeles');
		const tokyo = timeTicks(sessionBars(), '1D', REGULAR_WINDOW, 'Asia/Tokyo');
		expect(la.map((t) => t.label)).toEqual(['07:00', '08:00', '09:00', '10:00', '11:00', '12:00']);
		expect(tokyo.map((t) => t.label)).toEqual(['23:00', '00:00', '01:00', '02:00', '03:00', '04:00']);
		expect(la.map((t) => t.x)).toEqual(ny.map((t) => t.x));
		expect(tokyo.map((t) => t.x)).toEqual(ny.map((t) => t.x));
		// The bars sit where New York's clock puts them, whoever is reading.
		expect(positions(sessionBars(), '1D')).toEqual([0, 385 / 390]);
	});

	it("puts a half-hour zone's whole hours where they fall", () => {
		// 09:30 EDT is 19:00 in Kolkata, so its first whole hour is 20:00, an hour in.
		const ticks = timeTicks(sessionBars(), '1D', REGULAR_WINDOW, 'Asia/Kolkata');
		expect(ticks[0]).toEqual({ x: 60 / 390, label: '20:00' });
	});

	it("counts the reader's even hours once the extended hours widen the day", () => {
		const labels = timeTicks(sessionBars(), '1D', { from: 570, to: 1200 }, 'Asia/Tokyo').map((t) => t.label);
		expect(labels).toEqual(['00:00', '02:00', '04:00', '06:00', '08:00']);
	});

	it('labels each month, and January with its year', () => {
		const bars = ['2025-11-28', '2025-12-01', '2025-12-31', '2026-01-02', '2026-02-02'].map((d) =>
			day(d, 1)
		);
		expect(timeTicks(bars, '6M').map((t) => t.label)).toEqual(['Dec', '2026', 'Feb']);
	});

	it('labels Mondays on 1M and new years on 5Y', () => {
		const month = ['2026-10-09', '2026-10-12', '2026-10-13', '2026-10-19'].map((d) => day(d, 1));
		expect(timeTicks(month, '1M').map((t) => t.label)).toEqual(['Oct 12', 'Oct 19']);
		const years = ['2024-12-31', '2025-01-02', '2025-06-02', '2026-01-02'].map((d) => day(d, 1));
		expect(timeTicks(years, '5Y').map((t) => t.label)).toEqual(['2025', '2026']);
	});
});

describe('pointLabel', () => {
	it("reads the time on the reader's clock on 1D and the session's date otherwise", () => {
		const bar = { date: iso('2026-10-16', '10:35:00'), open: 1, high: 1, low: 1, close: 1 };
		expect(pointLabel(bar, '1D', 'America/New_York')).toBe('Oct 16 · 10:35 EDT');
		expect(pointLabel(bar, '1D', 'America/Los_Angeles')).toBe('Oct 16 · 07:35 PDT');
		// Past midnight in Tokyo: the reader's date goes with the reader's time.
		expect(pointLabel(bar, '1D', 'Asia/Tokyo')).toBe('Oct 16 · 23:35 GMT+9');
		const late = { ...bar, date: iso('2026-10-16', '15:05:00') };
		expect(pointLabel(late, '1D', 'Asia/Tokyo')).toBe('Oct 17 · 04:05 GMT+9');
		expect(pointLabel({ ...late, session: 'post' }, '1D', 'America/Los_Angeles')).toBe(
			'Oct 16 · 12:05 PDT · After hours'
		);
		// A session's date is the exchange's, never shifted.
		expect(pointLabel(day('2026-10-16', 1), '3M')).toBe('Oct 16 2026');
	});
});

describe('rangeSummary', () => {
	/* AAPL's 3M on 13 November 2026, cut to the figures the canvas shows. */
	const threeMonths = [
		day('2026-08-12', 290, { high: 291, low: 289 }),
		day('2026-08-13', 305.26, { high: 306, low: 302.05 }),
		day('2026-10-01', 330, { high: 331, low: 329 }),
		day('2026-11-13', 358.32, { high: 360.48, low: 357.33 })
	];

	it('is what the window did since its first bar, and its high and low', () => {
		expect(rangeSummary({ range: '3M', bars: threeMonths })).toEqual({
			since: 'Since Aug 12',
			pct: '+23.56%',
			abs: '+68.32',
			dir: 'up',
			high: '360.48',
			low: '289.00'
		});
	});

	it('is still loading while the bars are out, and dashes for a name with none', () => {
		expect(rangeSummary({ range: '3M', bars: undefined })).toBeUndefined();
		expect(rangeSummary({ range: '3M', bars: [] })).toEqual({
			since: 'Since —',
			pct: '—',
			abs: '—',
			dir: undefined,
			high: '—',
			low: '—'
		});
	});

	it('has no move for a window of one bar — a dash, not 0.00%', () => {
		const one = rangeSummary({ range: '1M', bars: [day('2026-11-13', 50, { high: 51, low: 49 })] });
		expect(one).toMatchObject({ since: 'Since Nov 13', pct: '—', abs: '—', high: '51.00', low: '49.00' });
		expect(one?.dir).toBeUndefined();
	});

	it('colours a fall down, with a true minus', () => {
		const s = rangeSummary({ range: '1M', bars: [day('2026-11-03', 100), day('2026-11-13', 95)] });
		expect(s).toMatchObject({ pct: '−5.00%', abs: '−5.00', dir: 'down' });
	});

	it('measures 1D from the previous close over the regular session only', () => {
		const session = [
			{ ...day(iso('2026-10-16', '09:30:00'), 101), high: 102, low: 99.5 },
			{ ...day(iso('2026-10-16', '15:55:00'), 98), high: 103, low: 97 }
		];
		const post = { ...day(iso('2026-10-16', '16:30:00'), 120), session: 'post' as const };
		expect(rangeSummary({ range: '1D', bars: [...session, post], prevClose: 100 })).toEqual({
			since: 'Since prev close',
			pct: '−2.00%',
			abs: '−2.00',
			dir: 'down',
			high: '103.00',
			low: '97.00'
		});
		// One bar of the session still has a move: from the close before it.
		expect(rangeSummary({ range: '1D', bars: session.slice(0, 1), prevClose: 100 })?.pct).toBe('+1.00%');
	});

	it('measures 1D from its first bar, as the line is coloured, until the previous close is in', () => {
		const session = [day(iso('2026-10-16', '09:30:00'), 100), day(iso('2026-10-16', '10:00:00'), 101)];
		const s = rangeSummary({ range: '1D', bars: session, timeZone: 'America/New_York' });
		expect(s).toMatchObject({ since: 'Since 09:30 EDT', pct: '+1.00%', dir: 'up' });
		const ny = rangeSummary({ range: '1D', bars: session.slice(0, 1), timeZone: 'America/Los_Angeles' });
		expect(ny).toMatchObject({ since: 'Since 06:30 PDT', pct: '—' });
	});

	it('waits for 5D until its chart is decided', () => {
		expect(rangeSummary({ range: '5D', bars: threeMonths })).toBeUndefined();
	});

	it('reads 5D\'s five daily closes when that is what is drawn', () => {
		const bars = ['10', '11', '12', '13', '14', '17'].map((d, i) =>
			day(`2026-11-${d}`, 100 + i, { high: 110 + i, low: 90 + i })
		);
		const five: FiveDay = { kind: 'daily', bars: bars.slice(-5), reason: 'collecting', note: '' };
		expect(rangeSummary({ range: '5D', bars, fiveDay: five })).toEqual({
			since: 'Since Nov 11',
			pct: '+3.96%',
			abs: '+4.00',
			dir: 'up',
			high: '115.00',
			low: '91.00'
		});
	});

	it('reads 5D\'s intraday line from its first point, and the sessions\' daily ranges', () => {
		const daily = [
			day('2026-11-07', 90, { high: 200, low: 10 }),
			day('2026-11-10', 100, { high: 104, low: 96 }),
			day('2026-11-11', 102, { high: 108, low: 99 })
		];
		const five: FiveDay = {
			kind: 'intraday',
			points: [
				{ date: iso('2026-11-10', '09:45:00'), close: 98 },
				{ date: iso('2026-11-10', '16:00:00'), close: 100 },
				{ date: iso('2026-11-11', '16:00:00'), close: 102.9 }
			],
			xs: [0, 0.2, 0.4],
			sessions: [
				{ date: '2026-11-10', start: 0, x: 0 },
				{ date: '2026-11-11', start: 2, x: 0.2 }
			]
		};
		expect(rangeSummary({ range: '5D', bars: daily, fiveDay: five })).toEqual({
			since: 'Since Nov 10',
			pct: '+5.00%',
			abs: '+4.90',
			dir: 'up',
			high: '108.00',
			low: '96.00'
		});
	});
});

describe('barReadout', () => {
	it('is the hovered bar\'s date and open, high, low and close', () => {
		expect(barReadout(day('2026-10-16', 1234.5, { open: 1200, high: 1240, low: 1199 }), '3M')).toEqual({
			date: 'Oct 16 2026',
			o: '1,200.00',
			h: '1,240.00',
			l: '1,199.00',
			c: '1,234.50'
		});
	});

	it('dashes what a fifteen-minute close does not carry', () => {
		const r = barReadout({ date: iso('2026-10-16', '10:30:00'), close: 99 }, '1D', 'America/New_York');
		expect(r).toEqual({ date: 'Oct 16 · 10:30 EDT', o: '—', h: '—', l: '—', c: '99.00' });
	});
});

describe('trendLine', () => {
	it('is nothing without bars', () => {
		expect(trendLine(undefined, '3M')).toBeUndefined();
		expect(trendLine([], '1D', 100)).toBeUndefined();
	});

	it('spans the window evenly and colours by its first close off 1D', () => {
		const spark = trendLine([day('2026-10-01', 10), day('2026-10-02', 12), day('2026-10-05', 11)], '1M');
		expect(spark?.points).toEqual([
			[0, 1],
			[0.5, 0],
			[1, 0.5]
		]);
		expect(spark?.base).toBeUndefined();
		expect(spark?.dir).toBe('up');
	});

	it('draws yesterday\'s close as the reference on 1D, inside the box', () => {
		const bars = [
			{ ...day('2026-10-27', 101), date: iso('2026-10-27', '09:30') },
			{ ...day('2026-10-27', 99), date: iso('2026-10-27', '12:45') }
		];
		const spark = trendLine(bars, '1D', 103);
		expect(spark?.points.map(([x]) => x)).toEqual([0, 0.5]);
		expect(spark?.base).toBe(0);
		expect(spark?.points[1][1]).toBe(1);
		expect(spark?.dir).toBe('down');
	});
});

/* ---- The extended hours on 1D ----------------------------------------- */

const bar = (date: string, time: string, close: number, session?: 'pre' | 'post'): ApiBar => ({
	date: iso(date, time),
	open: close,
	high: close,
	low: close,
	close,
	...(session ? { session } : {})
});

describe('intradayDay', () => {
	const pre = [bar('2026-10-30', '04:00:00', 12.36, 'pre'), bar('2026-10-30', '08:55:00', 12.1, 'pre')];
	const regular = [bar('2026-10-30', '09:30:00', 11.6), bar('2026-10-30', '15:55:00', 12.16)];
	const post = [bar('2026-10-30', '16:00:00', 12.2, 'post'), bar('2026-10-30', '19:55:00', 12.3, 'post')];

	it('is the regular session alone, at 09:30–16:00, with no extended bars to draw', () => {
		const d = intradayDay(regular, undefined);
		expect(d.bars).toEqual(regular);
		expect(d.pre).toEqual([]);
		expect(d.post).toEqual([]);
		expect(d.window).toEqual(REGULAR_WINDOW);
		// An empty extended answer is the same day: absent means no padding.
		expect(intradayDay(regular, []).window).toEqual({ from: 570, to: 960 });
	});

	it('runs on to 20:00 once there is an after-hours bar, and drops the pre-market after the open', () => {
		const d = intradayDay(regular, [...pre, ...post]);
		expect(d.bars).toEqual([...regular, ...post]);
		expect(d.pre).toEqual([]);
		expect(d.post).toEqual(post);
		expect(d.window).toEqual({ from: 570, to: 1200 });
	});

	it('draws the pre-market from 04:00 before the session has a bar, partway to 16:00', () => {
		const d = intradayDay([], pre);
		expect(d.bars).toEqual(pre);
		expect(d.regular).toEqual([]);
		expect(d.window).toEqual({ from: 240, to: 960 });
		expect(positions(d.bars, '1D', d.window)).toEqual([0, (8 * 60 + 55 - 240) / 720]);
	});

	it('keeps only the day being drawn', () => {
		const thursday = [bar('2026-10-29', '17:00:00', 11.5, 'post')];
		const d = intradayDay(regular, [...thursday, ...post]);
		expect(d.post).toEqual(post);
		// Before Monday's open, Friday's after hours is not Monday's pre-market.
		const monday = [bar('2026-11-02', '04:10:00', 12.4, 'pre')];
		expect(intradayDay([], [...post, ...monday]).bars).toEqual(monday);
	});

	it('is empty with nothing to draw', () => {
		expect(intradayDay(undefined, undefined)).toEqual({
			bars: [],
			regular: [],
			pre: [],
			post: [],
			window: REGULAR_WINDOW
		});
	});

	it('places the session and the after hours on one clock', () => {
		const d = intradayDay(regular, post);
		const xs = positions(d.bars, '1D', d.window);
		expect(xs[0]).toBe(0);
		expect(xs[2]).toBeCloseTo((960 - 570) / 630);
	});
});

describe('moveBasis', () => {
	const regular = [bar('2026-10-30', '09:30:00', 11.6), bar('2026-10-30', '15:55:00', 12.16)];

	it('measures an after-hours bar from the session’s close, and the rest from the previous close', () => {
		expect(moveBasis(bar('2026-10-30', '17:00:00', 12.3, 'post'), { regular }, 11.45)).toBe(12.16);
		expect(moveBasis(regular[1], { regular }, 11.45)).toBe(11.45);
		expect(moveBasis(bar('2026-10-30', '07:00:00', 12, 'pre'), { regular: [] }, 11.45)).toBe(11.45);
	});

	it('prefers the official close when the daily bars carry it', () => {
		expect(moveBasis(bar('2026-10-30', '17:00:00', 12.3, 'post'), { regular }, 11.45, 12.16)).toBe(12.16);
		expect(moveBasis(regular[1], { regular }, 11.45, 12.16)).toBe(11.45);
	});

	it('falls back to the previous close when no session has traded', () => {
		expect(moveBasis(bar('2026-10-30', '17:00:00', 12.3, 'post'), { regular: [] }, 11.45)).toBe(11.45);
	});
});

describe('timeTicks — the extended hours', () => {
	it('labels every second hour once the day is wider than the session', () => {
		expect(timeTicks([], '1D', { from: 570, to: 1200 }, 'America/New_York').map((t) => t.label)).toEqual([
			'10:00',
			'12:00',
			'14:00',
			'16:00',
			'18:00'
		]);
		expect(timeTicks([], '1D', { from: 240, to: 960 }, 'America/New_York').map((t) => t.label)).toEqual([
			'06:00',
			'08:00',
			'10:00',
			'12:00',
			'14:00'
		]);
	});

	it('puts 16:00 where the session ends', () => {
		const tick = timeTicks([], '1D', { from: 570, to: 1200 }, 'America/New_York').find((t) => t.label === '16:00');
		expect(tick?.x).toBeCloseTo(390 / 630);
	});
});

describe('pointLabel — the extended hours', () => {
	it('names the session an extended bar belongs to', () => {
		expect(pointLabel(bar('2026-10-30', '17:05:00', 1, 'post'), '1D', 'America/New_York')).toBe(
			'Oct 30 · 17:05 EDT · After hours'
		);
		expect(pointLabel(bar('2026-10-30', '07:00:00', 1, 'pre'), '1D', 'America/Los_Angeles')).toBe(
			'Oct 30 · 04:00 PDT · Pre-market'
		);
	});
});

describe('closeOn', () => {
	it('reads the daily close of the session the intraday bars cover', () => {
		const daily = [day('2026-10-29', 11.45), day('2026-10-30', 12.16)];
		const friday = [bar('2026-10-30', '09:30:00', 11.6), bar('2026-10-30', '15:55:00', 12.19)];
		expect(closeOn(daily, friday)).toBe(12.16);
		expect(closeOn(daily.slice(0, 1), friday)).toBeUndefined();
		expect(closeOn(daily, [])).toBeUndefined();
	});
});

describe('withExtendedPrint', () => {
	// November: New York is UTC−5.
	const nov = (time: string) => Date.parse(`2026-11-05T${time}-05:00`);
	const ext = (time: string, close: number, session: 'pre' | 'post'): ApiBar => ({
		date: new Date(nov(time)).toISOString(),
		open: close,
		high: close,
		low: close,
		close,
		session
	});
	const post = [ext('16:00:00', 100, 'post'), ext('16:05:00', 101, 'post'), ext('19:00:00', 102, 'post')];
	const at = (time: string, px: number, session: 'pre' | 'post' | 'closed' = 'post') => ({
		session,
		px,
		tradedAt: nov(time)
	});

	it('moves the last bucket’s close when the print trades inside it', () => {
		const out = withExtendedPrint(post, at('19:03:20', 103.5))!;
		expect(out).toHaveLength(3);
		expect(out[2]).toMatchObject({ open: 102, high: 103.5, low: 102, close: 103.5, session: 'post' });
		expect(post[2].close).toBe(102);
	});

	it('opens a new bar at the print’s bucket when it is later', () => {
		const out = withExtendedPrint(post, at('19:17:59', 99))!;
		expect(out).toHaveLength(4);
		expect(out[3]).toEqual({ ...ext('19:15:00', 99, 'post') });
	});

	it('leaves the line alone for an older print', () => {
		expect(withExtendedPrint(post, at('18:40:00', 90))).toBe(post);
	});

	it('leaves the line alone with no trade time, no price or no bars', () => {
		expect(withExtendedPrint(post, { session: 'post', px: 110, tradedAt: undefined })).toBe(post);
		expect(withExtendedPrint(post, { session: 'post', px: undefined, tradedAt: nov('19:30:00') })).toBe(post);
		expect(withExtendedPrint(undefined, at('19:30:00', 110))).toBeUndefined();
		expect(withExtendedPrint(post, undefined)).toBe(post);
	});

	it('leaves the line alone for another session’s print', () => {
		expect(withExtendedPrint(post, at('19:30:00', 110, 'closed'))).toBe(post);
		// Labelled pre-market, but traded after the close: not the pre-market's.
		expect(withExtendedPrint(post, at('19:30:00', 110, 'pre'))).toBe(post);
		// After hours by label, traded in the regular session.
		expect(withExtendedPrint(post, at('15:30:00', 110))).toBe(post);
	});

	it('leaves the line alone for a print from another day', () => {
		const tomorrow = { session: 'post' as const, px: 110, tradedAt: nov('19:30:00') + 86_400_000 };
		expect(withExtendedPrint(post, tomorrow)).toBe(post);
	});

	it('places a pre-market print among the pre-market bars', () => {
		const pre = [ext('08:00:00', 50, 'pre'), ext('08:05:00', 51, 'pre')];
		const out = withExtendedPrint(pre, at('08:21:00', 52, 'pre'))!;
		expect(out.map((b) => b.close)).toEqual([50, 51, 52]);
		expect(out[2].session).toBe('pre');
	});

	it('draws the first after-hours bar from the print when the line has none yet', () => {
		const out = withExtendedPrint([], at('16:02:00', 100))!;
		expect(out).toEqual([ext('16:00:00', 100, 'post')]);
	});
});

/**
 * The Night Session on `1D` (`design/overnight-session.md`, B4): from 21:00 the
 * chart feed's day is the next trade date's, and its night minutes are one
 * grey line with the pre-market, on an axis from 21:00 the evening before to
 * 16:00. December is EST (UTC−5).
 */
describe('intradayDay — the Night Session', () => {
	const est = (date: string, time: string) => new Date(Date.parse(`${date}T${time}-05:00`)).toISOString();
	const nb = (date: string, time: string, close: number, session?: 'pre' | 'post' | 'night'): ApiBar => ({
		date: est(date, time),
		open: close,
		high: close,
		low: close,
		close,
		...(session ? { session } : {})
	});
	// AAPL at 21:40 Thursday: the read's night minutes, 21:00–21:20, for Friday.
	const night = [nb('2026-12-10', '21:00:00', 341.1, 'night'), nb('2026-12-10', '21:20:00', 340.66, 'night')];
	const after = [nb('2026-12-11', '01:25:00', 341.81, 'night')];
	const pre = [nb('2026-12-11', '04:00:00', 342, 'pre')];

	it('draws the night alone from 21:00, on the next trade date, the axis to 16:00', () => {
		const d = intradayDay([], night);
		expect(d.pre).toEqual(night);
		expect(d.regular).toEqual([]);
		expect(d.window).toEqual({ from: -180, to: 960, day: '2026-12-11' });
		const xs = positions(d.bars, '1D', d.window);
		expect(xs[0]).toBe(0);
		expect(xs[1]).toBeCloseTo(20 / 1140);
	});

	it('runs the night across midnight and into the pre-market as one line', () => {
		const d = intradayDay([], [...night, ...after, ...pre]);
		expect(d.pre).toEqual([...night, ...after, ...pre]);
		const xs = positions(d.bars, '1D', d.window);
		expect(xs[2]).toBeCloseTo((180 + 85) / 1140);
		expect(xs[3]).toBeCloseTo((180 + 240) / 1140);
	});

	it('falls away with the pre-market once the session has a bar', () => {
		const regular = [nb('2026-12-11', '09:30:00', 343)];
		const d = intradayDay(regular, [...night, ...pre]);
		expect(d.pre).toEqual([]);
		expect(d.window).toEqual({ from: 570, to: 960 });
	});

	it('the evening’s after hours is not the next day’s night', () => {
		const post = [nb('2026-12-10', '19:55:00', 341.2, 'post')];
		expect(intradayDay([], [...post, ...night]).bars).toEqual(night);
	});

	it('labels the reader’s hours from 21:00 the evening before', () => {
		const ticks = timeTicks(night, '1D', { from: -180, to: 960, day: '2026-12-11' }, 'America/New_York');
		expect(ticks.map((t) => t.label)).toEqual(['22:00', '00:00', '02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00']);
		expect(ticks[1].x).toBeCloseTo(180 / 1140);
	});

	it('names an overnight bar on hover', () => {
		expect(pointLabel(night[1], '1D', 'America/New_York')).toBe('Dec 10 · 21:20 EST · Overnight');
	});

	it('measures the night from the close before its trade date, not before the evening’s', () => {
		const daily = [day('2026-12-09', 352.27), day('2026-12-10', 341.43)];
		expect(closeBefore(daily, night)).toBe(341.43);
		expect(moveBasis(night[1], { regular: [] }, 341.43)).toBe(341.43);
	});
});

describe('withExtendedPrint — the night', () => {
	const t = (iso: string) => Date.parse(iso);
	const nb = (iso: string, close: number): ApiBar => ({
		date: new Date(t(iso)).toISOString(),
		open: close,
		high: close,
		low: close,
		close,
		session: 'night'
	});
	const line = [nb('2026-12-11T01:20:00-05:00', 341.7), nb('2026-12-11T01:25:00-05:00', 341.75)];

	it('moves the night line’s last bucket to the print', () => {
		const out = withExtendedPrint(line, { session: 'night', px: 341.81, tradedAt: t('2026-12-11T01:29:00-05:00') })!;
		expect(out).toHaveLength(2);
		expect(out[1]).toMatchObject({ close: 341.81, high: 341.81, session: 'night' });
	});

	it('opens a new night bucket for a later print, and crosses midnight within one night', () => {
		const evening = [nb('2026-12-10T23:55:00-05:00', 340.9)];
		const out = withExtendedPrint(evening, { session: 'night', px: 341, tradedAt: t('2026-12-11T00:02:00-05:00') })!;
		expect(out.map((b) => b.close)).toEqual([340.9, 341]);
	});

	it('is not folded before the night line has a minute: the stored session stands', () => {
		expect(withExtendedPrint([], { session: 'night', px: 341, tradedAt: t('2026-12-10T21:40:00-05:00') })).toEqual([]);
	});

	it('a pre-market print follows the night line', () => {
		const out = withExtendedPrint(line, { session: 'pre', px: 342, tradedAt: t('2026-12-11T04:02:00-05:00') })!;
		expect(out.map((b) => b.session)).toEqual(['night', 'night', 'pre']);
	});
});
