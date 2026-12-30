import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `dailyBars` and `knownSplits`: Nasdaq's history in today's shares, and the
 * splits it is put into them by. The reads are faked with what they answered
 * for SNDK before the open on 20 November 2026; the deciding is
 * `domain/splits.ts`, tested on its own — this is which reads are made, what
 * the store keeps, and what a failure of each costs.
 */

const reads = { bars: vi.fn(), splits: vi.fn(), restated: vi.fn() };

vi.mock('./sources/nasdaq', () => ({
	bars: (s: string, d: number, opts?: { cache?: boolean }) => reads.bars(s, d, opts),
	splits: () => reads.splits(),
	restatedPrevClose: (s: string) => reads.restated(s)
}));

const { dailyBars, knownSplits, splitsOf } = await import('./splits');
const { clearCache } = await import('./cache');
const { setSplitsHistory } = await import('./history/drivers');
const { memorySplits } = await import('./history/splits-store');

const HISTORY = [
	{ date: '2026-11-18', open: 805.87, high: 813.1832, low: 753.83, close: 776.22, volume: 12_938_350 },
	{ date: '2026-11-19', open: 811.47, high: 846.76, low: 753.27, close: 755.16, volume: 15_399_590 }
];
const SNDK = { symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' };

let store: ReturnType<typeof memorySplits>;

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-11-20T12:00:00Z'), toFake: ['Date'] });
	clearCache();
	store = memorySplits();
	setSplitsHistory(store);
	reads.bars.mockReset().mockResolvedValue(HISTORY);
	reads.splits.mockReset().mockResolvedValue([SNDK]);
	reads.restated.mockReset().mockResolvedValue({ day: '2026-11-20', px: 94.395 });
});

describe('dailyBars', () => {
	it('adjusts a history the chart shows is in old shares', async () => {
		const out = await dailyBars('SNDK', 45);
		expect(out.map((b) => b.close)).toEqual([97.0275, 94.395]);
	});

	it('a name with no split reads nothing more than its bars', async () => {
		expect(await dailyBars('AAPL', 45)).toBe(HISTORY);
		expect(reads.restated).not.toHaveBeenCalled();
	});

	it('forwards { cache: false } to nasdaq.bars and leaves interactive reads at the default', async () => {
		await dailyBars('aapl', 400, { cache: false });
		expect(reads.bars).toHaveBeenLastCalledWith('AAPL', 400, { cache: false });

		await dailyBars('aapl', 400);
		expect(reads.bars).toHaveBeenLastCalledWith('AAPL', 400, undefined);
	});

	it('a split not yet in effect is not applied', async () => {
		reads.splits.mockResolvedValue([{ ...SNDK, date: '2026-11-23' }]);
		expect(await dailyBars('SNDK', 45)).toBe(HISTORY);
	});

	it('the calendar and the store both failing is no split known: the bars as read', async () => {
		reads.splits.mockRejectedValue(new Error('nasdaq/splits 502'));
		setSplitsHistory({ ...store, load: () => Promise.reject(new Error('firestore down')) });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await dailyBars('SNDK', 45)).toBe(HISTORY);
		warn.mockRestore();
	});

	it('the chart failing leaves nothing to tell from: as read, never a guess', async () => {
		reads.restated.mockRejectedValue(new Error('nasdaq/chart 502'));
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await dailyBars('SNDK', 45)).toEqual(HISTORY);
		expect(warn).toHaveBeenCalledOnce();
		warn.mockRestore();
	});

	it('the bars failing fails the read', async () => {
		reads.bars.mockRejectedValue(new Error('nasdaq/historical 502'));
		await expect(dailyBars('SNDK', 45)).rejects.toThrow('502');
	});
});

describe('knownSplits', () => {
	it('keeps a split the calendar listed, once it is in effect', async () => {
		reads.splits.mockResolvedValue([SNDK, { symbol: 'SITM', date: '2026-12-07', factor: 3, ratio: '3:1' }]);
		expect(await knownSplits()).toEqual([SNDK]);
		expect(await store.load()).toEqual([SNDK]);
	});

	it('still knows it after the calendar has forgotten it, and not past fourteen days', async () => {
		await store.save([SNDK]);
		reads.splits.mockResolvedValue([]);
		vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
		expect(await splitsOf('SNDK')).toEqual([SNDK]);

		clearCache();
		vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
		expect(await splitsOf('SNDK')).toEqual([]);
		expect(await store.load()).toEqual([]);
	});

	it('the calendar failing leaves the stored splits, and writes nothing', async () => {
		await store.save([SNDK]);
		const save = vi.spyOn(store, 'save');
		reads.splits.mockRejectedValue(new Error('nasdaq/splits 502'));
		expect(await splitsOf('SNDK')).toEqual([SNDK]);
		expect(save).not.toHaveBeenCalled();
	});

	it('the store failing leaves the calendar, and writes nothing over it', async () => {
		const save = vi.fn();
		setSplitsHistory({ ...store, load: () => Promise.reject(new Error('firestore down')), save });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await splitsOf('SNDK')).toEqual([SNDK]);
		expect(save).not.toHaveBeenCalled();
		warn.mockRestore();
	});

	it('writes only when the kept set changes', async () => {
		const save = vi.spyOn(store, 'save');
		await knownSplits();
		clearCache();
		await knownSplits();
		expect(save).toHaveBeenCalledOnce();
	});
});
