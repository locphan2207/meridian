import { describe, expect, it } from 'vitest';

import type { ApiBar } from '$lib/data/api';
import {
	chartReadout,
	chartSeries,
	exchangeSeconds,
	movingAverage,
	weekly,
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
		const out = withLatest(history, print(et('2026-10-15', '14:00:00'), 104, { high: 105, low: 99 }), '3M')!;
		expect(out).toHaveLength(2);
		expect(out[1]).toMatchObject({ date: '2026-10-15', open: 101, high: 105, low: 99, close: 104 });
	});

	it('appends today when the history has not caught up yet', () => {
		const out = withLatest(
			history,
			print(et('2026-10-16', '10:15:00'), 103, { open: 102, high: 103.5, low: 101.5, volume: 500 }),
			'1M'
		)!;
		expect(out).toHaveLength(3);
		expect(out[2]).toEqual({ date: '2026-10-16', open: 102, high: 103.5, low: 101.5, close: 103, volume: 500 });
	});

	it('leaves volume absent on a new candle when the snapshot has none', () => {
		const out = withLatest(history, print(et('2026-10-16', '10:15:00'), 103), '1M')!;
		expect('volume' in out[2]).toBe(false);
	});

	it('ignores pre-market and after-hours prints', () => {
		expect(withLatest(history, print(et('2026-10-16', '08:00:00'), 90), '1Y')).toBe(history);
		expect(withLatest(history, print(et('2026-10-15', '17:30:00'), 90), '1Y')).toBe(history);
	});

	it('ignores a print older than the last candle', () => {
		expect(withLatest(history, print(et('2026-10-14', '12:00:00'), 90), '1Y')).toBe(history);
	});

	it('never invents history', () => {
		expect(withLatest([], print(et('2026-10-16', '12:00:00'), 90), '1Y')).toEqual([]);
		expect(withLatest(undefined, print(et('2026-10-16', '12:00:00'), 90), '1Y')).toBeUndefined();
		expect(withLatest(history, undefined, '1Y')).toBe(history);
	});
});

describe('withLatest — 1D', () => {
	const session = [
		{ date: iso('2026-10-16', '09:30:00'), open: 10, high: 10.5, low: 9.8, close: 10.2 },
		{ date: iso('2026-10-16', '09:35:00'), open: 10.2, high: 10.3, low: 10.1, close: 10.25 }
	];

	it('moves the last five-minute candle for a print inside it', () => {
		const out = withLatest(session, print(et('2026-10-16', '09:38:20'), 10.6), '1D')!;
		expect(out).toHaveLength(2);
		expect(out[1]).toMatchObject({ open: 10.2, high: 10.6, low: 10.1, close: 10.6 });
	});

	it('opens a new candle in a later bucket', () => {
		const out = withLatest(session, print(et('2026-10-16', '09:47:10'), 10.4), '1D')!;
		expect(out).toHaveLength(3);
		expect(out[2]).toEqual({ date: iso('2026-10-16', '09:45:00'), open: 10.4, high: 10.4, low: 10.4, close: 10.4 });
	});

	it('puts the closing print on the 15:55 candle', () => {
		const late = [{ date: iso('2026-10-16', '15:55:00'), open: 11, high: 11, low: 11, close: 11 }];
		const out = withLatest(late, print(et('2026-10-16', '16:00:00'), 11.2), '1D')!;
		expect(out).toHaveLength(1);
		expect(out[0].close).toBe(11.2);
	});

	it('leaves yesterday’s session alone', () => {
		expect(withLatest(session, print(et('2026-10-19', '09:31:00'), 12), '1D')).toBe(session);
	});
});

describe('weekly', () => {
	it('groups Monday to Friday and dates each week by its first session', () => {
		const weeks = weekly([
			day('2026-10-07', 10, { high: 11, low: 9 }), // Wed
			day('2026-10-09', 12, { high: 13, low: 11 }), // Fri
			day('2026-10-13', 14, { volume: undefined }), // Tue, next week
			day('2026-10-16', 15, { volume: undefined }) // Fri
		]);

		expect(weeks).toEqual([
			{ date: '2026-10-07', open: 10, high: 13, low: 9, close: 12, volume: 2000 },
			{ date: '2026-10-13', open: 14, high: 15, low: 14, close: 15, volume: undefined }
		]);
	});
});

describe('movingAverage', () => {
	it('starts once there are enough closes, and averages the last period', () => {
		const bars = [1, 2, 3, 4, 5].map((c, i) => day(`2026-10-0${i + 1}`, c));
		expect(movingAverage(bars, 3)).toEqual([
			{ date: '2026-10-03', value: 2 },
			{ date: '2026-10-04', value: 3 },
			{ date: '2026-10-05', value: 4 }
		]);
	});
});

describe('chartSeries', () => {
	const year = Array.from({ length: 60 }, (_, i) => {
		const d = new Date(Date.UTC(2026, 7, 1) + i * 864e5).toISOString().slice(0, 10);
		return day(d, 100 + i);
	});

	it('cuts the fetched surplus back to the range, average included', () => {
		const s = chartSeries(year, '1M');
		expect(s.candles[0].date).toBe('2026-08-29');
		expect(s.candles.at(-1)!.date).toBe('2026-09-29');
		expect(s.average[0].date).toBe('2026-08-29');
		// Warm: the first visible point averages nine real closes, not one.
		expect(s.average[0].value).toBe(100 + 28 - 4);
	});

	it('shows five sessions for 5D', () => {
		expect(chartSeries(year, '5D').candles.map((b) => b.date)).toEqual(
			['2026-09-25', '2026-09-26', '2026-09-27', '2026-09-28', '2026-09-29']
		);
	});

	it('reports whether there is any volume to draw', () => {
		expect(chartSeries(year, '3M').hasVolume).toBe(true);
		const intraday = [{ date: iso('2026-10-16', '09:30:00'), open: 1, high: 1, low: 1, close: 1 }];
		expect(chartSeries(intraday, '1D').hasVolume).toBe(false);
	});

	it('is empty, not missing, for no bars', () => {
		expect(chartSeries([], '1Y')).toEqual({ candles: [], average: [], hasVolume: false });
		expect(chartSeries(undefined, '1Y')).toEqual({ candles: [], average: [], hasVolume: false });
	});
});

describe('exchangeSeconds', () => {
	it('labels intraday candles in New York time, across daylight saving', () => {
		// 09:30 EDT and 09:30 EST both read 09:30 on the axis.
		expect(new Date(exchangeSeconds(iso('2026-10-16', '09:30:00')) * 1000).toISOString()).toBe(
			'2026-10-16T09:30:00.000Z'
		);
		const winter = new Date(Date.parse('2026-12-01T09:30:00-05:00')).toISOString();
		expect(new Date(exchangeSeconds(winter) * 1000).toISOString()).toBe('2026-12-01T09:30:00.000Z');
	});
});

describe('chartReadout', () => {
	it('formats the last candle, and tells loading from empty', () => {
		expect(chartReadout(undefined)).toBeUndefined();
		expect(chartReadout([])).toEqual({ o: '—', h: '—', l: '—', c: '—' });
		expect(chartReadout([day('2026-10-16', 1234.5)])?.c).toBe('1,234.50');
	});
});
