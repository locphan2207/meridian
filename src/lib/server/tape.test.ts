import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `overview()` against a price store over fakes: the map's moves are the
 * store's, in the session and outside it, and the map makes no price read of
 * its own. The sector averages, breadth and the rail's movers are reductions
 * of the same rows, so they follow.
 */

const reads = { quotes: vi.fn(), quoteBatch: vi.fn(), calendar: vi.fn(async (): Promise<unknown> => null) };

vi.mock('./sources/ssga', async (importOriginal) => ({
	...(await importOriginal<typeof import('./sources/ssga')>()),
	sp500: async () => ({
		asOf: '2026-11-04',
		members: [
			{ symbol: 'AAPL', name: 'APPLE INC', weight: 6, sector: 'Information Technology', fund: 'XLK' },
			{ symbol: 'NVDA', name: 'NVIDIA CORP', weight: 7, sector: 'Information Technology', fund: 'XLK' },
			{ symbol: 'BRK.B', name: 'BERKSHIRE HATHAWAY INC CL B', weight: 2, sector: 'Financials', fund: 'XLF' },
			{ symbol: 'JPM', name: 'JPMORGAN CHASE & CO', weight: 1, sector: 'Financials', fund: 'XLF' }
		]
	})
}));
vi.mock('./sources/nasdaq', () => ({
	screenerRows: async () => [
		{ symbol: 'AAPL', name: 'Apple Inc.', close: 270, pct: -1, marketCap: 4e12, industry: 'Computer Manufacturing' },
		{ symbol: 'NVDA', name: 'NVIDIA Corporation', close: 200, pct: 2, marketCap: 5e12, industry: 'Semiconductors' },
		{ symbol: 'BRK/B', name: 'Berkshire Hathaway Inc.', close: 500, pct: 0.5, marketCap: 1e12, industry: 'Insurance' }
	],
	quote: async () => ({ marketStatus: 'Open' }),
	marketCalendar: () => reads.calendar(),
	// The map's old read. Any call is a failure of this change.
	quotes: (...a: unknown[]) => reads.quotes(...a),
	quoteBatch: (...a: unknown[]) => reads.quoteBatch(...a)
}));
vi.mock('./sources/cnn', () => ({ fearGreed: async () => null }));

const { PriceStore, setPriceStore } = await import('./prices');
const { overview } = await import('./tape');
type StoreDeps = import('./prices').StoreDeps;
type Quoted = import('$lib/domain/priceStore').Quoted;

function storeOver(quotes: Record<string, Quoted>, deps: Partial<StoreDeps> = {}) {
	const store = new PriceStore(
		{ hotMs: 4_000, fastMs: 25_000, slowMs: 300_000, outsideMs: 0, share: 1 },
		{
			roster: async () => ['NVDA', 'AAPL', 'BRK/B', 'JPM'],
			members: async () => ['AAPL', 'NVDA', 'BRK/B', 'JPM'],
			funds: [],
			quoteBatch: async (asked) =>
				asked.flatMap((a) => (quotes[a.symbol] ? [{ symbol: a.symbol, ...quotes[a.symbol] }] : [])),
			assetClass: async () => 'stocks',
			join: async () => ({ screened: () => undefined }),
			refusal: () => undefined,
			refuses: () => false,
			now: Date.now,
			clock: () => ({ weekday: 3, minutes: 11 * 60 }),
			log: () => {},
			...deps
		}
	);
	setPriceStore(store);
	return store;
}

afterEach(() => {
	setPriceStore(undefined);
	reads.quotes.mockReset();
	reads.calendar.mockReset();
	reads.calendar.mockImplementation(async () => null);
	vi.useRealTimers();
});

const tile = (o: Awaited<ReturnType<typeof overview>>, symbol: string) =>
	o.sectors.flatMap((s) => s.names).find((n) => n.symbol === symbol);

describe('overview: the map reads the price store', () => {
	it("in the session, colours each tile by the store's live move", async () => {
		const store = storeOver({
			AAPL: { px: 271, pct: 0.4, session: 'regular' },
			NVDA: { px: 196, pct: -2, session: 'regular' },
			'BRK/B': { px: 505, pct: 1, session: 'regular' }
			// JPM: the store never priced it.
		});
		await store.sweep('fast');
		const o = await overview();

		expect(reads.quotes).not.toHaveBeenCalled();
		// The cap is the feed's shares (4e12 at its 270 close) at the store's 271 —
		// the header's and the screener's figure, not the feed's own cap (#405).
		expect(tile(o, 'AAPL')).toMatchObject({ pct: 0.4, industry: 'Computer Manufacturing', marketCap: 4_014_814_814_865 });
		expect(tile(o, 'NVDA')!.pct).toBe(-2);
		// State Street's spelling on the wire, the store's own key behind it.
		expect(tile(o, 'BRK.B')).toMatchObject({ pct: 1, name: 'Berkshire Hathaway Inc.' });
		// Absent, not zero: drawn without a colour, counted as unpriced.
		expect(tile(o, 'JPM')!.pct).toBeUndefined();
		// No screener row and no price: no cap, never a substitute.
		expect(tile(o, 'JPM')!.marketCap).toBeUndefined();

		expect(o.session).toBe('regular');
		expect(o.lastSession).toBeUndefined();
		expect(o.unpriced).toBe(1);
		expect(o.advancing).toBe(2);
		expect(o.declining).toBe(1);
		const tech = o.sectors.find((s) => s.fund === 'XLK')!;
		expect(tech.pct).toBeCloseTo((6 * 0.4 + 7 * -2) / 13, 9);
		// JPM has no move, so Financials averages Berkshire alone.
		expect(o.sectors.find((s) => s.fund === 'XLF')!.pct).toBe(1);
		expect(o.membersAsOf).toBe('2026-11-04');
	});

	it("outside the session, colours by the store's close basis and names that close", async () => {
		const store = storeOver(
			{
				// Traded after hours: the batch quote's +3% is the extended print's.
				AAPL: { px: 278.1, pct: 3, change: 8.1, session: 'post', lastClose: 270 },
				// Nothing traded since the close: it sits at the close.
				NVDA: { px: 196, pct: -2, change: -4, session: 'post', lastClose: 196, closeMove: -2 },
				'BRK/B': { px: 505, pct: 1, session: 'post', lastClose: 505 }
			},
			{
				clock: () => ({ weekday: 3, minutes: 18 * 60 }),
				join: async () => ({
					basis: 'previous',
					date: '2026-11-04',
					screened: (s) =>
						({ AAPL: { close: 272.7 }, NVDA: { close: 200 } } as Record<string, { close: number }>)[s]
				})
			}
		);
		await store.sweep('fast');
		const o = await overview();

		expect(reads.quotes).not.toHaveBeenCalled();
		expect(tile(o, 'AAPL')!.pct).toBeCloseTo((270 / 272.7 - 1) * 100, 9);
		expect(tile(o, 'NVDA')!.pct).toBeCloseTo(-2, 9);
		// No screener row for the join: no move, never the after-hours one.
		expect(tile(o, 'BRK.B')!.pct).toBeUndefined();
		expect(o.session).toBe('post');
		expect(o.lastSession).toBe('2026-11-04');
		expect(o.unpriced).toBe(2);
		expect(o.advancing).toBe(0);
		expect(o.declining).toBe(2);
	});

	it('with no store, still draws the membership, uncoloured', async () => {
		const o = await overview();
		expect(o.mapError).toBeUndefined();
		expect(o.sectors.flatMap((s) => s.names)).toHaveLength(4);
		expect(o.unpriced).toBe(4);
		expect(reads.quotes).not.toHaveBeenCalled();
	});

	it("names the session now for the top bar, while the moves keep the store's capture", async () => {
		// 09:12 New York, Wednesday 9 December 2026: the store still holds last
		// night's capture, read after hours.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-09T14:12:00Z'));
		reads.calendar.mockImplementation(async () => ({
			indicator: 'Market Closed',
			isBusinessDay: true,
			preOpen: '2026-12-09T04:00',
			open: '2026-12-09T09:30',
			closeRaw: '2026-12-09T16:00:00',
			afterClose: '2026-12-09T20:00'
		}));
		const store = storeOver(
			{
				AAPL: { px: 270, pct: 0, change: 0, session: 'post', lastClose: 270, closeMove: -1 },
				NVDA: { px: 196, pct: -2, change: -4, session: 'post', lastClose: 196, closeMove: -2 }
			},
			{ clock: () => ({ weekday: 3, minutes: 9 * 60 + 12 }) }
		);
		await store.sweep('fast');
		const o = await overview();

		expect(o.session).toBe('post');
		expect(o.sessionNow).toBe('pre');
	});

	it('names no session now when the calendar fails and the store is resting', async () => {
		reads.calendar.mockImplementation(async () => {
			throw new Error('market-info: 503');
		});
		const store = storeOver(
			{ AAPL: { px: 270, pct: 0, session: 'post', lastClose: 270, closeMove: -1 } },
			{ clock: () => ({ weekday: 3, minutes: 18 * 60 }) }
		);
		await store.sweep('fast');
		const o = await overview();
		expect(o.session).toBe('post');
		expect(o.sessionNow).toBeUndefined();
	});
});
