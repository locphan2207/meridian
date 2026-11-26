import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_AGE_MS, type ColumnRow, type ColumnTable } from '$lib/domain/screenColumns';
import { setScreenColumnsHistory } from './history/drivers';
import type { ScreenColumnsHistory } from './history/ports';
import { memoryScreenColumns } from './history/screen-memory';

/**
 * The column warmer's backup, against the memory driver and fake sources: the
 * saved table is put back before a pass, a pass saves what it holds, a name
 * the pass cannot read keeps its saved values, and fundamentals read in the
 * last six hours are not read again. Nothing here reaches an upstream.
 */

const nasdaq = vi.hoisted(() => ({
	universe: vi.fn(),
	valuation: vi.fn(),
	summary: vi.fn(),
	targets: vi.fn(),
	bars: vi.fn()
}));
// Every Cboe read a spy, so a pass that reached Cboe would show here: the
// warmer reads Nasdaq only since the IV rank column went (November 2026).
const cboe = vi.hoisted(() => ({ iv30: vi.fn(), chain: vi.fn(), quote: vi.fn() }));

vi.mock('./sources/nasdaq', () => nasdaq);
vi.mock('./sources/cboe', () => cboe);
vi.mock('./prices', () => ({ price: () => undefined, ready: () => Promise.resolve() }));

const { COLUMN_FLOOR, Warmer } = await import('./screen');

// A whole second, as the stored rows keep their times.
const NOW = Math.floor(Date.now() / 1000) * 1000;

/** A year and a half of rising closes, enough for every column. */
const series = (start: number) =>
	Array.from({ length: 400 }, (_, i) => {
		const close = start + i * 0.5 + (i % 3);
		const date = new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
		return { date, open: close, high: close, low: close, close };
	});

const roster = (...rows: [string, number][]) => rows.map(([symbol, marketCap]) => ({ symbol, marketCap }));

let store: ScreenColumnsHistory;

beforeEach(() => {
	store = memoryScreenColumns();
	setScreenColumnsHistory(store);
	nasdaq.universe.mockResolvedValue(roster(['AAA', 5e9], ['BBB', 3e9], ['SMALL', 1e9]));
	nasdaq.valuation.mockResolvedValue({ peTTM: 20 });
	nasdaq.summary.mockResolvedValue({ dividendYield: 1.5 });
	nasdaq.targets.mockResolvedValue({ consensus: 'Buy', analystCount: 12 });
	nasdaq.bars.mockImplementation(async (s: string) => series(s === 'SPY' ? 400 : 100));
});

afterEach(() => {
	setScreenColumnsHistory(undefined);
	vi.clearAllMocks();
});

const saved = (rows: ColumnRow[], savedAt = NOW - 60_000): ColumnTable => ({
	savedAt,
	floor: COLUMN_FLOOR,
	eligible: 1850,
	rows
});

describe('the floor', () => {
	it('is $2B', () => {
		expect(COLUMN_FLOOR).toBe(2e9);
	});
});

describe('restoring the saved table', () => {
	it('puts the columns back before any pass, and the eligible count with them', async () => {
		await store.save(saved([{ symbol: 'AAA', at: NOW - 60_000, peTTM: 18.5, rsi14: 41 }]));
		const w = new Warmer(0);

		const report = await w.restore();

		expect(report).toMatchObject({ rows: 1, savedAt: NOW - 60_000 });
		expect(w.row('AAA')).toMatchObject({ peTTM: 18.5, rsi14: 41 });
		expect(w.status()).toMatchObject({ eligible: 1850, warmed: 1 });
		expect(nasdaq.universe).not.toHaveBeenCalled();
	});

	it('drops rows older than seven days', async () => {
		await store.save(
			saved([
				{ symbol: 'AAA', at: NOW - 60_000, peTTM: 18.5 },
				{ symbol: 'BBB', at: NOW - MAX_AGE_MS - 60_000, peTTM: 9 }
			])
		);
		const w = new Warmer(0);
		await w.restore();
		expect(w.row('AAA')).toBeDefined();
		expect(w.row('BBB')).toBeUndefined();
	});

	it('is a cold start when nothing was saved', async () => {
		const w = new Warmer(0);
		expect(await w.restore()).toBeUndefined();
		expect(w.status().warmed).toBe(0);
	});

	it('is a cold start, not a crash, when the store fails', async () => {
		setScreenColumnsHistory({
			...store,
			load: () => Promise.reject(new Error('UNAVAILABLE')),
			save: store.save
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const w = new Warmer(0);
		await expect(w.restore()).resolves.toBeUndefined();
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('UNAVAILABLE'));
		warn.mockRestore();
	});
});

describe('a pass', () => {
	it('reads every listing over the floor, leaves the rest absent, and saves', async () => {
		const w = new Warmer(0);
		const report = await w.pass();

		expect(report).toMatchObject({ eligible: 2, read: 2, failed: 0 });
		expect(w.row('AAA')).toMatchObject({ peTTM: 20, dividendYield: 1.5, consensus: 'Buy', analystCount: 12 });
		expect(w.row('AAA')?.rsi14).toBeTypeOf('number');
		expect(w.row('SMALL')).toBeUndefined();

		const back = await store.load(Date.now());
		expect(back?.rows.map((r) => r.symbol).sort()).toEqual(['AAA', 'BBB']);
		expect(back).toMatchObject({ floor: 2e9, eligible: 2 });
		expect(back?.rows[0].fundamentalsAt).toBeTypeOf('number');
	});

	it('makes no Cboe request and keeps no IV rank', async () => {
		const w = new Warmer(0);
		await w.pass();
		for (const read of Object.values(cboe)) expect(read).not.toHaveBeenCalled();
		expect(w.row('AAA')).not.toHaveProperty('ivRank');
	});

	it('keeps a saved row when its name cannot be read', async () => {
		await store.save(saved([{ symbol: 'BBB', at: NOW - 3_600_000, peTTM: 7.5, rsi14: 33 }]));
		const refused = Object.assign(new Error('refused'), { status: 500 });
		nasdaq.valuation.mockImplementation(async (s: string) => (s === 'BBB' ? Promise.reject(refused) : { peTTM: 20 }));
		nasdaq.summary.mockImplementation(async (s: string) => (s === 'BBB' ? Promise.reject(refused) : {}));
		nasdaq.targets.mockImplementation(async (s: string) => (s === 'BBB' ? Promise.reject(refused) : null));
		nasdaq.bars.mockImplementation(async (s: string) => (s === 'BBB' ? Promise.reject(refused) : series(100)));

		const w = new Warmer(0);
		await w.restore();
		const report = await w.pass();

		expect(report.failed).toBe(1);
		expect(w.row('BBB')).toMatchObject({ peTTM: 7.5, rsi14: 33, at: NOW - 3_600_000 });
		const back = await store.load(Date.now());
		expect(back?.rows.find((r) => r.symbol === 'BBB')).toMatchObject({ peTTM: 7.5, rsi14: 33 });
	});

	it('drops a restored name that has fallen under the floor', async () => {
		await store.save(saved([{ symbol: 'SMALL', at: NOW - 60_000, peTTM: 5 }]));
		const w = new Warmer(0);
		await w.restore();
		expect(w.row('SMALL')).toBeDefined();
		await w.pass();
		expect(w.row('SMALL')).toBeUndefined();
	});

	it('keeps fundamentals read in the last six hours instead of reading them again', async () => {
		const fresh = NOW - 60 * 60_000;
		await store.save(
			saved([{ symbol: 'AAA', at: fresh, fundamentalsAt: fresh, peTTM: 18.5, consensus: 'Hold', analystCount: 3 }])
		);
		const w = new Warmer(0);
		await w.restore();
		await w.pass();

		for (const read of [nasdaq.valuation, nasdaq.summary, nasdaq.targets]) {
			expect(read).not.toHaveBeenCalledWith('AAA');
			expect(read).toHaveBeenCalledWith('BBB');
		}
		const aaa = w.row('AAA')!;
		expect(aaa).toMatchObject({ peTTM: 18.5, consensus: 'Hold', analystCount: 3, fundamentalsAt: fresh });
		expect(aaa.at).toBeGreaterThan(fresh);
		expect(aaa.rsi14).toBeTypeOf('number');
	});

	it('reads fundamentals again once they are six hours old', async () => {
		const stale = NOW - 6 * 60 * 60_000 - 60_000;
		await store.save(saved([{ symbol: 'AAA', at: stale, fundamentalsAt: stale, peTTM: 18.5 }]));
		const w = new Warmer(0);
		await w.restore();
		await w.pass();
		expect(nasdaq.valuation).toHaveBeenCalledWith('AAA');
		expect(w.row('AAA')?.peTTM).toBe(20);
	});

	it('does not mark fundamentals read when one of the three failed', async () => {
		nasdaq.targets.mockRejectedValue(new Error('timeout'));
		const w = new Warmer(0);
		await w.pass();
		expect(w.row('AAA')?.fundamentalsAt).toBeUndefined();
		expect(w.row('AAA')?.peTTM).toBe(20);
	});

	it('still holds its columns when the save fails', async () => {
		setScreenColumnsHistory({ ...store, save: () => Promise.reject(new Error('DEADLINE_EXCEEDED')) });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const w = new Warmer(0);
		await expect(w.pass()).resolves.toMatchObject({ read: 2 });
		expect(w.row('AAA')).toBeDefined();
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('DEADLINE_EXCEEDED'));
		warn.mockRestore();
	});
});
