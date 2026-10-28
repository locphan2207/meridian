import { describe, expect, it } from 'vitest';

import type { ApiBar } from '$lib/data/api';
import {
	baselineOf,
	closeBefore,
	chartReadout,
	chartWindow,
	pointLabel,
	positions,
	priceTicks,
	timeTicks,
	trendLine,
	withLatest,
	type LivePrint
} from './chart';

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
	it('cuts the fetched surplus back to the range', () => {
		const w = chartWindow(sixty, '1M');
		expect(w[0].date).toBe('2026-08-29');
		expect(w.at(-1)!.date).toBe('2026-09-29');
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

describe('timeTicks', () => {
	it('labels the hours of the session on 1D', () => {
		expect(timeTicks([], '1D').map((t) => t.label)).toEqual([
			'10:00',
			'11:00',
			'12:00',
			'13:00',
			'14:00',
			'15:00'
		]);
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
	it('reads the time in New York on 1D and the full date otherwise', () => {
		const bar = { date: iso('2026-10-16', '10:35:00'), open: 1, high: 1, low: 1, close: 1 };
		expect(pointLabel(bar, '1D')).toBe('Oct 16 · 10:35 ET');
		expect(pointLabel(day('2026-10-16', 1), '3M')).toBe('Oct 16 2026');
	});
});

describe('chartReadout', () => {
	it('formats the last candle, and tells loading from empty', () => {
		expect(chartReadout(undefined)).toBeUndefined();
		expect(chartReadout([])).toEqual({ o: '—', h: '—', l: '—', c: '—' });
		expect(chartReadout([day('2026-10-16', 1234.5)])?.c).toBe('1,234.50');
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
