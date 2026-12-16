import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `company()` and `GET /api/company/[symbol]` when Nasdaq's quote and summary
 * pages fail — the night of 14–15 November 2026 — over mocked sources.
 */

const reads = {
	quote: vi.fn(),
	summary: vi.fn(),
	valuation: vi.fn(),
	targets: vi.fn(),
	bars: vi.fn(),
	screenerRow: vi.fn(),
	earningsDate: vi.fn(),
	chain: vi.fn()
};

vi.mock('./sources/nasdaq', () => ({
	quote: (s: string) => reads.quote(s),
	summary: (s: string) => reads.summary(s),
	valuation: (s: string) => reads.valuation(s),
	targets: (s: string) => reads.targets(s),
	bars: (s: string, d: number) => reads.bars(s, d),
	screenerRow: (s: string) => reads.screenerRow(s),
	earningsDate: (s: string) => reads.earningsDate(s),
	shortInterest: async () => null,
	optionChain: (s: string) => reads.chain(s)
}));
vi.mock('./shortFloat', () => ({ shortOf: () => undefined }));
vi.mock('./tape', () => ({ BENCHMARK: 'SPY', nasdaqSpelling: (s: string) => s }));

const { company } = await import('./market');
const { UpstreamError } = await import('./http');
const { GET } = await import('../../routes/api/company/[symbol]/+server');

const vendorFault = (source: string) =>
	new UpstreamError(source, 502, 'Nasdaq: Error while calling vendor');

const bars = Array.from({ length: 40 }, (_, i) => {
	const close = 150 + i;
	const date = new Date(Date.UTC(2026, 8, 1) + i * 86_400_000).toISOString().slice(0, 10);
	return { date, open: close, high: close, low: close, close };
});

let n = 0;
let sym = '';
beforeEach(() => {
	sym = `CO${String.fromCharCode(65 + (n++ % 26))}`;
	for (const r of Object.values(reads)) r.mockReset();
	reads.valuation.mockResolvedValue({ symbol: sym, peTTM: 20.6, epsTTM: 7.9 });
	reads.targets.mockResolvedValue({ analystCount: 39, buy: 35, hold: 3, sell: 1, mean: 250 });
	reads.bars.mockResolvedValue(bars);
	reads.screenerRow.mockResolvedValue({
		symbol: sym,
		name: 'NVIDIA Corporation',
		close: 162.85,
		marketCap: 4_005_179_000_000,
		sector: 'Technology',
		industry: 'Semiconductors'
	});
	reads.earningsDate.mockResolvedValue(null);
	reads.chain.mockResolvedValue(null);
});

const call = (symbol: string) =>
	GET({ params: { symbol } } as unknown as Parameters<typeof GET>[0]) as Promise<Response>;

describe('company() with the quote and summary pages failing', () => {
	it('builds the rest of the record and names the failed reads in partial', async () => {
		reads.quote.mockRejectedValue(vendorFault('nasdaq/info'));
		reads.summary.mockRejectedValue(vendorFault('nasdaq/summary'));

		const r = await company(sym);
		expect(r).not.toBeNull();
		expect(r!.partial).toEqual(['quote', 'summary']);
		expect(r!.name).toBe('NVIDIA Corporation');
		// The screener row's share count stands, whatever the summary did (#405);
		// no store under Vitest, so no price to state the cap at.
		expect(r!.sharesOutstanding).toBe(24_594_283_083);
		expect(r!.marketCap).toBeUndefined();
		expect(r!.peTTM).toBe(20.6);
		expect(r!.targets?.analystCount).toBe(39);
		expect(r!.returns?.d5).toBeCloseTo((189 / 184 - 1) * 100);
		// Absent stays absent: no summary, no dividend, no average volume.
		expect(r!.dividendYield).toBeUndefined();
		expect(r!.avgVolume).toBeUndefined();

		const res = await call(sym);
		expect(res.status).toBe(200);
	});

	it('states no cap for a name the screener feed does not list, whatever the summary says (#405)', async () => {
		// A fund: the summary prices a cap at Nasdaq's latest trade, a price the
		// page does not show; the feed (common stock only) has no share count.
		reads.quote.mockResolvedValue({ symbol: sym, name: 'SPDR S&P 500 ETF Trust', px: 680 });
		reads.summary.mockResolvedValue({ symbol: sym, marketCap: 597_457_924_462 });
		reads.screenerRow.mockResolvedValue(undefined);

		const r = await company(sym);
		expect(r!.sharesOutstanding).toBeUndefined();
		expect(r!.marketCap).toBeUndefined();
		// No row is absent, not failed: nothing to report, held the hour.
		expect(r!.partial).not.toContain('screener');
	});

	it('names a failed screener feed in partial, with no cap — failed, not absent (#405)', async () => {
		reads.quote.mockResolvedValue({ symbol: sym, name: 'NVIDIA Corporation', px: 180 });
		reads.summary.mockResolvedValue({ symbol: sym, marketCap: 4_400_000_000_000 });
		reads.screenerRow.mockRejectedValue(vendorFault('nasdaq/screener'));

		const r = await company(sym);
		expect(r!.partial).toEqual(['screener']);
		expect(r!.sharesOutstanding).toBeUndefined();
		expect(r!.marketCap).toBeUndefined();
	});

		it('answers 502 in the upstream’s words when every identity read failed, never 404', async () => {
		reads.quote.mockRejectedValue(vendorFault('nasdaq/info'));
		reads.summary.mockRejectedValue(vendorFault('nasdaq/summary'));
		reads.bars.mockRejectedValue(vendorFault('nasdaq/historical'));

		await expect(company(sym)).rejects.toMatchObject({ status: 502, source: 'nasdaq/info' });

		const res = await call(`${sym}Z`);
		expect(res.status).toBe(502);
		expect(await res.json()).toEqual({
			error: 'Nasdaq: Error while calling vendor',
			source: 'nasdaq/info',
			status: 502
		});
	});

	it('keeps 404 for a symbol nobody has heard of', async () => {
		reads.quote.mockResolvedValue(null);
		reads.summary.mockResolvedValue(null);
		reads.bars.mockResolvedValue([]);
		reads.screenerRow.mockResolvedValue(undefined);

		await expect(company(sym)).resolves.toBeNull();
		const res = await call(`${sym}Y`);
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({ error: `${sym}Y not found` });
	});
});

describe("company() reads positioning from Nasdaq's whole chain", () => {
	const leg = (oi?: number, volume?: number) => ({ ...(oi !== undefined ? { oi } : {}), ...(volume !== undefined ? { volume } : {}) });

	it('sums every expiry, a `--` adding nothing', async () => {
		reads.chain.mockResolvedValue({
			at: 0,
			expiries: [
				{ date: '2026-12-18', strikes: [{ strike: 100, call: leg(100, 10), put: leg(50) }] },
				{ date: '2027-01-15', strikes: [{ strike: 100, call: leg(100), put: leg(150, 30) }] }
			]
		});
		const r = await company(sym);
		expect(r!.partial).toEqual([]);
		expect(r!.positioning).toEqual({
			putCallOI: 1,
			putCallVolume: 3,
			totalCallOI: 200,
			totalPutOI: 200,
			expiryCount: 2
		});
	});

	it("names the chain in partial when Nasdaq's vendor fails (BRK.B), and draws no positioning", async () => {
		reads.chain.mockRejectedValue(
			new UpstreamError('nasdaq/option-chain', 502, 'Nasdaq: 1000 Something went wrong.Please try again later.')
		);
		const r = await company(sym);
		expect(r!.partial).toEqual(['chain']);
		expect(r!.positioning).toBeUndefined();
	});
});
