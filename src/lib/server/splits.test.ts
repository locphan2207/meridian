import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `dailyBars`: Nasdaq's history in today's shares. The reads are faked with
 * what they answered for SNDK before the open on 20 November 2026; the
 * deciding is `domain/splits.ts`, tested on its own — this is which reads are
 * made, and what a failure of each costs.
 */

const reads = { bars: vi.fn(), splits: vi.fn(), restated: vi.fn() };

vi.mock('./sources/nasdaq', () => ({
	bars: (s: string, d: number) => reads.bars(s, d),
	splits: () => reads.splits(),
	restatedPrevClose: (s: string) => reads.restated(s)
}));

const { dailyBars } = await import('./splits');

const HISTORY = [
	{ date: '2026-11-18', open: 805.87, high: 813.1832, low: 753.83, close: 776.22, volume: 12_938_350 },
	{ date: '2026-11-19', open: 811.47, high: 846.76, low: 753.27, close: 755.16, volume: 15_399_590 }
];
const SNDK = { symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' };

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-11-20T12:00:00Z'), toFake: ['Date'] });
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

	it('a split not yet in effect is not applied', async () => {
		reads.splits.mockResolvedValue([{ ...SNDK, date: '2026-11-23' }]);
		expect(await dailyBars('SNDK', 45)).toBe(HISTORY);
	});

	it('the calendar failing is no split known: the bars as read', async () => {
		reads.splits.mockRejectedValue(new Error('nasdaq/splits 502'));
		expect(await dailyBars('SNDK', 45)).toBe(HISTORY);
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
