import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `snapshots()` against mocked upstreams: the headline is locked to the
 * regular session by Nasdaq's market status, whichever source priced it.
 * INTC as both feeds answered on Saturday 31 October 2026.
 */

const reads = { cboe: vi.fn(), nasdaq: vi.fn() };

vi.mock('./sources/cboe', () => ({ quote: (s: string) => reads.cboe(s) }));
vi.mock('./sources/nasdaq', () => ({ quote: (s: string) => reads.nasdaq(s) }));
vi.mock('./tape', () => ({ BENCHMARK: 'SPY' }));

const { snapshots } = await import('./market');

const intcCboe = {
	symbol: 'INTC', px: 64.89, open: 68.34, high: 68.77, low: 63.2001, prevClose: 65.76,
	volume: 455599430, iv30: 0.59094, at: Date.parse('2026-10-31T06:13:17Z')
};
const lastClose = { date: '2026-10-30', px: 65.76, change: -26.31, pct: -28.58 };
const nasdaqQuote = (symbol: string, marketStatus: string, extra: object = {}) => ({
	symbol, name: symbol, exchange: 'NASDAQ', px: 65.76, change: -26.31, pct: -28.58,
	prevClose: 92.07, marketStatus, assetClass: 'stocks', ...extra
});

beforeEach(() => {
	reads.cboe.mockReset();
	reads.nasdaq.mockReset();
});

describe('snapshots', () => {
	it('INTC on Saturday: 65.76, −28.58% against 92.07', async () => {
		reads.cboe.mockResolvedValue(intcCboe);
		reads.nasdaq.mockImplementation(async (s: string) => nasdaqQuote(s, 'Closed', s === 'INTC' ? { lastClose } : {}));
		const [snap] = await snapshots(['INTC']);
		expect(snap).toMatchObject({ symbol: 'INTC', px: 65.76, pct: -28.58, prevClose: 92.07, source: 'cboe' });
		expect(snap.high).toBe(68.77);
		expect(snap.low).toBe(63.2001);
	});

	it('mid-session: Cboe live, and Nasdaq asked only for the status', async () => {
		reads.cboe.mockResolvedValue({ ...intcCboe, px: 67.1, prevClose: 65.76 });
		reads.nasdaq.mockImplementation(async (s: string) => nasdaqQuote(s, 'Open'));
		const [snap] = await snapshots(['INTC']);
		expect(snap.px).toBe(67.1);
		expect(snap.prevClose).toBe(65.76);
		expect(snap.pct).toBeCloseTo(2.0377, 4);
		expect(reads.nasdaq).toHaveBeenCalledTimes(1);
		expect(reads.nasdaq).toHaveBeenCalledWith('SPY');
	});

	it('outside the session with the close unreadable, the move is absent', async () => {
		reads.cboe.mockResolvedValue(intcCboe);
		reads.nasdaq.mockImplementation(async (s: string) => {
			if (s === 'SPY') return nasdaqQuote(s, 'Closed');
			throw new Error('Access Denied');
		});
		const [snap] = await snapshots(['INTC']);
		expect(snap.px).toBe(64.89);
		expect(snap.pct).toBeUndefined();
		expect(snap.prevClose).toBeUndefined();
	});

	it('a name with no Cboe root locks to Nasdaq\'s own close block', async () => {
		reads.cboe.mockResolvedValue(null);
		reads.nasdaq.mockImplementation(async (s: string) =>
			nasdaqQuote(s, 'After-Hours', { px: 64.88, change: -27.19, pct: -29.53, prevClose: 92.07, lastClose })
		);
		const [snap] = await snapshots(['INTC']);
		expect(snap).toMatchObject({ px: 65.76, pct: -28.58, prevClose: 92.07, open: 65.76, source: 'nasdaq' });
	});
});
