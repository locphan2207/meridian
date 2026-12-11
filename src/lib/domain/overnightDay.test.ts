import { describe, expect, it } from 'vitest';
import type { ApiBar, ApiIntradayHistory, ApiIntradaySession } from '$lib/data/api';
import { rangeSummary, trendLine } from './chart';
import { easternInstant, easternStamp } from './intraday';
import { dayNotBegun, overnightClose, overnightDay } from './overnightDay';

/** A stored session as the route answers it: 26 points from 09:30, closes rising from `base`. */
function stored(date: string, base: number): ApiIntradaySession {
	const points = [];
	for (let m = 570; m < 960; m += 15) {
		points.push({ at: easternStamp(easternInstant(date, m)), close: base + (m - 570) / 100 });
	}
	return { date, closeAt: easternStamp(easternInstant(date, 960)), points };
}

const history = (sessions: ApiIntradaySession[], durable = true): ApiIntradayHistory => ({
	symbol: 'AAPL',
	durable,
	interval: 15,
	sessions,
	gaps: []
});

const bar = (date: string, close: number): ApiBar => ({ date, open: close, high: close + 1, low: close - 1, close });

// AAPL, 9–10 December 2026: 352.27, then 341.43 (the design doc's probe).
const DAILY = [bar('2026-12-08', 350.1), bar('2026-12-09', 352.27), bar('2026-12-10', 341.43)];

const minute = (date: string, m: number, session?: ApiBar['session']): ApiBar => ({
	...bar(new Date(easternInstant(date, m)).toISOString(), 340),
	...(session ? { session } : {})
});

describe('dayNotBegun', () => {
	it('is true for an answered, empty day — the 21:00 roll', () => {
		expect(dayNotBegun([])).toBe(true);
	});

	it('is false while a read is out', () => {
		expect(dayNotBegun(undefined)).toBe(false);
	});

	it('is false once the day has a regular or a pre-market bar', () => {
		expect(dayNotBegun([minute('2026-12-11', 600)])).toBe(false);
		expect(dayNotBegun([minute('2026-12-11', 250, 'pre')])).toBe(false);
	});

	it('reads `session` explicitly: a post bar is not the day begun; a night bar is (B4)', () => {
		expect(dayNotBegun([minute('2026-12-10', 1000, 'post')])).toBe(true);
		const night: ApiBar = { ...minute('2026-12-10', 1290), session: 'night' };
		expect(dayNotBegun([night])).toBe(false);
	});
});

describe('overnightDay', () => {
	const store = history([stored('2026-12-09', 350), stored('2026-12-10', 340)]);

	it('draws the stored session that is the daily bars’ newest, dated, from the session before’s close', () => {
		const night = overnightDay([], store, DAILY)!;
		expect(night.date).toBe('2026-12-10');
		expect(night.points).toHaveLength(26);
		expect(night.points[0]).toEqual({ date: new Date(easternInstant('2026-12-10', 570)).toISOString(), close: 340 });
		expect(night.prevClose).toBe(352.27);
		expect(night.note).toBe('Dec 10 session · 15-minute closes');
	});

	it('ends the line on the day’s daily close, as 5D ends each session', () => {
		const night = overnightDay([], store, DAILY)!;
		expect(night.points[night.points.length - 1].close).toBe(341.43);
		expect(night.points[night.points.length - 2].close).toBeCloseTo(340 + 360 / 100);
	});

	it('carries closes only: no open, high or low on any point', () => {
		const night = overnightDay([], store, DAILY)!;
		for (const p of night.points) expect(Object.keys(p).sort()).toEqual(['close', 'date']);
	});

	it('is undefined once the day has begun', () => {
		expect(overnightDay([minute('2026-12-11', 250, 'pre')], store, DAILY)).toBeUndefined();
		expect(overnightDay([minute('2026-12-11', 600)], store, DAILY)).toBeUndefined();
	});

	it('still applies beside post bars, and gives way once the night has a bar (owner, decision 3)', () => {
		expect(overnightDay([minute('2026-12-10', 1000, 'post')], store, DAILY)?.date).toBe('2026-12-10');
		const night: ApiBar = { ...minute('2026-12-10', 1290), session: 'night' };
		expect(overnightDay([night], store, DAILY)).toBeUndefined();
		expect(overnightClose([night], DAILY)).toBeUndefined();
	});

	it('is undefined while a read is out', () => {
		expect(overnightDay(undefined, store, DAILY)).toBeUndefined();
		expect(overnightDay([], undefined, DAILY)).toBeUndefined();
		expect(overnightDay([], store, undefined)).toBeUndefined();
	});

	it('is undefined when the newest stored session is not the last session', () => {
		const behind = history([stored('2026-12-08', 349), stored('2026-12-09', 350)]);
		expect(overnightDay([], behind, DAILY)).toBeUndefined();
	});

	it('is undefined with nothing stored: the memory driver, or a name outside the population', () => {
		expect(overnightDay([], history([], false), DAILY)).toBeUndefined();
		expect(overnightDay([], history([]), DAILY)).toBeUndefined();
	});

	it('leaves the previous close absent when the daily bars do not reach it', () => {
		expect(overnightDay([], store, [bar('2026-12-10', 341.43)])?.prevClose).toBeUndefined();
	});
});

describe('overnightClose', () => {
	it('names the last session’s date and close', () => {
		expect(overnightClose([], DAILY)).toEqual({
			date: '2026-12-10',
			close: 341.43,
			note: 'No intraday chart overnight · Dec 10 closed at $341.43'
		});
	});

	it('is undefined once the day has begun, or with no daily bars', () => {
		expect(overnightClose([minute('2026-12-11', 250, 'pre')], DAILY)).toBeUndefined();
		expect(overnightClose([], [])).toBeUndefined();
		expect(overnightClose(undefined, DAILY)).toBeUndefined();
	});
});

describe('the readout and the trend line overnight', () => {
	const night = overnightDay([], history([stored('2026-12-10', 340)]), DAILY)!;

	it('reads the same points from the previous close, with high and low a dash', () => {
		const s = rangeSummary({ range: '1D', bars: [], prevClose: night.prevClose, overnight: night })!;
		expect(s.since).toBe('Since prev close');
		expect(s.abs).toBe('−10.84');
		expect(s.dir).toBe('down');
		expect(s.high).toBe('—');
		expect(s.low).toBe('—');
	});

	it('draws the condensed bar’s line from the same points', () => {
		const t = trendLine(night.points, '1D', night.prevClose)!;
		expect(t.points).toHaveLength(26);
		expect(t.dir).toBe('down');
	});
});
