import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `snapshots()` over a price store built on fake sources (`setPriceStore`):
 * the headline is the store's, Nasdaq's, at every hour; Cboe is never read
 * and nothing is implied vol; the range is the `1D` read's. No test reaches an upstream.
 */

const reads = { iv30: vi.fn(), quote: vi.fn(), intraday: vi.fn(), calendar: vi.fn(), bars: vi.fn() };

vi.mock('./sources/cboe', () => ({ iv30: (s: string) => reads.iv30(s) }));
vi.mock('./sources/nasdaq', () => ({
	quote: (s: string) => reads.quote(s),
	intraday: (s: string) => reads.intraday(s),
	marketCalendar: () => reads.calendar(),
	bars: (s: string, days: number) => reads.bars(s, days)
}));
vi.mock('./tape', () => ({ BENCHMARK: 'SPY' }));

const { snapshots } = await import('./market');
const { PriceStore, setPriceStore } = await import('./prices');
type StoreDeps = import('./prices').StoreDeps;
type Quoted = import('$lib/domain/priceStore').Quoted;

/** Wednesday 4 November 2026, 11:00 ET. */
const NOW = Date.parse('2026-11-04T16:00:00Z');
const bar = (iso: string, o: number, h: number, l: number, c: number) => ({
	date: iso,
	open: o,
	high: h,
	low: l,
	close: c
});
const day = [
	bar('2026-11-04T14:30:00Z', 66, 66.5, 65.8, 66.2),
	bar('2026-11-04T14:35:00Z', 66.2, 67.4, 66.1, 67.3),
	bar('2026-11-04T15:55:00Z', 67.3, 67.6, 67.0, 67.5)
];

function storeOf(
	quotes: Record<string, Quoted>,
	{ roster = Object.keys(quotes), clock = { weekday: 3, minutes: 11 * 60 }, join = {} } = {} as {
		roster?: string[];
		clock?: { weekday: number; minutes: number };
		join?: { basis?: 'last' | 'previous'; date?: string; last?: string };
	}
) {
	// The clock runs from NOW, so the store's lane can pace its starts.
	const t0 = Date.now();
	const deps: StoreDeps = {
		roster: async () => roster,
		members: async () => [],
		funds: [],
		quoteBatch: async (asked) =>
			asked.filter((a) => quotes[a.symbol]).map((a) => ({ symbol: a.symbol, ...quotes[a.symbol] })),
		assetClass: async () => null,
		join: async () => ({ ...join, screened: () => undefined }),
		refusal: () => undefined,
		refuses: () => false,
		now: () => NOW + (Date.now() - t0),
		clock: () => clock,
		log: () => {}
	};
	// The largest listing is fast; the rest are slow.
	return new PriceStore({ fastMs: 20_000, slowMs: 300_000, outsideMs: 0, share: 1 }, deps, 1);
}

beforeEach(() => {
	for (const r of Object.values(reads)) r.mockReset();
	reads.intraday.mockResolvedValue([]);
	reads.quote.mockResolvedValue(null);
	reads.calendar.mockResolvedValue(null);
	reads.bars.mockResolvedValue([]);
});
afterEach(() => setPriceStore(undefined));

describe('snapshots, from the price store', () => {
	it('in the session: the store live price, its time and tier, the 1D range, no Cboe and no iv30', async () => {
		const store = storeOf({
			INTC: { px: 67.1, pct: 2.0377, change: 1.34, volume: 41_000_000, session: 'regular' }
		});
		await store.sweep('fast');
		setPriceStore(store);
		reads.iv30.mockResolvedValue(0.59);
		reads.intraday.mockResolvedValue(day);

		const [snap] = await snapshots(['INTC']);
		expect(snap).toMatchObject({
			symbol: 'INTC',
			px: 67.1,
			pct: 2.0377,
			prevClose: 65.76,
			volume: 41_000_000,
			source: 'nasdaq',
			tier: 'fast',
			open: 66,
			high: 67.6,
			low: 65.8
		});
		expect(snap.at - NOW).toBeLessThan(5_000);
		// The batch carried the volume, so the quote page was not asked.
		expect(reads.quote).not.toHaveBeenCalled();
		// Cboe is not asked, even when it would answer an implied vol.
		expect(reads.iv30).not.toHaveBeenCalled();
		expect(snap).not.toHaveProperty('iv30');
	});

	it('outside the session: the last close and its move, the volume from the quote page', async () => {
		// Thursday 5 November at 06:00 ET; INTC has not traded since Wednesday's close.
		const store = storeOf(
			{ INTC: { px: 67.5, pct: 2.6, change: 1.71, session: 'pre', lastClose: 67.5, closeMove: 2.6 } },
			{ clock: { weekday: 4, minutes: 6 * 60 }, join: { date: '2026-11-04' } }
		);
		await store.sweep('fast');
		setPriceStore(store);
		reads.intraday.mockResolvedValue(day);
		reads.quote.mockResolvedValue({ volume: 52_000_000 });

		const [snap] = await snapshots(['INTC']);
		expect(snap).toMatchObject({ px: 67.5, pct: 2.6, prevClose: 65.79, volume: 52_000_000 });
		expect(snap).toMatchObject({ open: 66, high: 67.6, low: 65.8 });
		// The terminal says "Close · Wed, Nov 4" from these, not a refresh interval.
		expect(snap).toMatchObject({ basis: 'close', closeDate: '2026-11-04' });
	});

	it("the evening the quotes rolled back: Thursday's official close, from Wednesday's", async () => {
		// Production, about 20:17 ET on 5 November 2026: the batch quote answered
		// Wednesday again, stamped "Nov 4, 2026", and the header read AAPL
		// $349.51 "+0.00% (+17.61)". The calendar and the daily bars knew better.
		const closed = (px: number, change: number, pct: number): Quoted => ({
			px,
			pct,
			change,
			session: 'closed',
			lastClose: px,
			closeMove: pct,
			closeDate: '2026-11-04'
		});
		const store = storeOf(
			{ AAPL: closed(349.51, 17.61, 5.31), NVDA: closed(200.13, -6.56, -3.17) },
			{ clock: { weekday: 4, minutes: 20 * 60 + 17 }, join: { basis: 'previous', date: '2026-11-05' } }
		);
		await store.sweep('fast');
		await store.sweep('slow');
		setPriceStore(store);
		reads.calendar.mockResolvedValue({ closeRaw: '2026-11-05T16:00:00', previousTradeDate: 'Nov 5, 2026' });
		const daily = (date: string, close: number, volume?: number) => ({
			date,
			open: close,
			high: close,
			low: close,
			close,
			volume
		});
		reads.bars.mockImplementation(async (s: string) =>
			s === 'AAPL'
				? [daily('2026-11-04', 349.51), daily('2026-11-05', 344.17, 75_678_950)]
				: // NVDA's daily bars had no Thursday yet.
					[daily('2026-11-04', 200.13)]
		);
		reads.intraday.mockResolvedValue([
			bar('2026-11-05T14:30:00Z', 354.11, 354.37, 353.5, 353.9),
			bar('2026-11-05T20:55:00Z', 344.6, 344.7, 342.24, 344.17)
		]);
		reads.quote.mockResolvedValue({ volume: 89_638_099 });

		const [aapl, nvda] = await snapshots(['AAPL', 'NVDA']);
		expect(aapl).toMatchObject({
			px: 344.17,
			prevClose: 349.51,
			volume: 75_678_950,
			basis: 'close',
			closeDate: '2026-11-05',
			open: 354.11,
			high: 354.37,
			low: 342.24
		});
		expect(aapl.pct).toBeCloseTo(-1.5279, 3);
		// No Thursday on record for NVDA: Wednesday's close, said to be Wednesday's, and a dash.
		expect(nvda).toMatchObject({ px: 200.13, basis: 'close', closeDate: '2026-11-04' });
		expect(nvda.pct).toBeUndefined();
		expect(nvda.prevClose).toBeUndefined();
		expect(nvda.open).toBeUndefined();
	});

	it('a 1D read of another session is no range: absent, not the price three times', async () => {
		const store = storeOf(
			{ INTC: { px: 67.5, pct: 2.6, session: 'pre', lastClose: 67.5, closeMove: 2.6 } },
			{ clock: { weekday: 4, minutes: 6 * 60 }, join: { date: '2026-11-03' } }
		);
		await store.sweep('fast');
		setPriceStore(store);
		reads.intraday.mockResolvedValue(day);

		const [snap] = await snapshots(['INTC']);
		expect(snap.open).toBeUndefined();
		expect(snap.high).toBeUndefined();
		expect(snap.low).toBeUndefined();
	});

	it('a slow-tier name carries its tier and the time its sweep answered', async () => {
		const store = storeOf({
			AAPL: { px: 270, pct: 0.5, session: 'regular' },
			TINY: { px: 3.21, pct: -1.2, session: 'regular' }
		});
		await store.sweep('fast');
		await store.sweep('slow');
		setPriceStore(store);

		const rows = await snapshots(['AAPL', 'TINY']);
		expect(rows.map((r) => [r.symbol, r.tier])).toEqual([
			['AAPL', 'fast'],
			['TINY', 'slow']
		]);
		expect(rows[1].at - NOW).toBeGreaterThanOrEqual(0);
		expect(rows[1].at - NOW).toBeLessThan(5_000);
		// Each tier's cadence is the store's own, so the header cannot name another.
		expect(rows.map((r) => [r.basis, r.refreshMs])).toEqual([
			['live', 20_000],
			['live', 300_000]
		]);
	});

	it('a name the store does not hold: promoted, and priced by one Nasdaq quote read, never Cboe', async () => {
		const store = storeOf({ AAPL: { px: 270, pct: 0.5, session: 'regular' } });
		await store.sweep('fast');
		setPriceStore(store);
		const promote = vi.spyOn(store, 'promote');
		reads.quote.mockImplementation(async (s: string) =>
			s === 'ARKK'
				? { symbol: 'ARKK', px: 80, change: 1, pct: 1.27, prevClose: 79, volume: 9e6, marketStatus: 'Open' }
				: null
		);

		const [snap] = await snapshots(['ARKK']);
		expect(promote).toHaveBeenCalledWith('ARKK');
		expect(snap).toMatchObject({ symbol: 'ARKK', px: 80, prevClose: 79, volume: 9e6, source: 'nasdaq' });
		expect(snap.tier).toBeUndefined();
		expect(snap.refreshMs).toBeUndefined();
		expect(snap.basis).toBe('live');
		expect(reads.iv30).not.toHaveBeenCalled();
		expect(snap).not.toHaveProperty('iv30');
	});

	it('nothing answering is no row: absent, never a zero', async () => {
		const store = storeOf({});
		await store.sweep('fast');
		setPriceStore(store);
		expect(await snapshots(['ZZZZ'])).toEqual([]);
	});
});
