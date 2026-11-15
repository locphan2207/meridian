import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The night of 14–15 November 2026 through the real `get`, `assetClass`,
 * `quote` and `bars`, with `upstream` answering the recorded envelopes.
 */

const answers = vi.fn<(url: string) => unknown>();

vi.mock('../http', async (orig) => ({
	...(await orig<typeof import('../http')>()),
	upstream: async (url: string) => answers(url)
}));

const nasdaq = await import('./nasdaq');
const { UpstreamError } = await import('../http');

const FAULT = {
	data: null,
	status: { rCode: 200, bCodeMessage: [{ code: 3004, errorMessage: 'Error while calling vendor' }] }
};
const NONE = {
	data: null,
	status: { rCode: 400, bCodeMessage: [{ code: 1001, errorMessage: 'Symbol not exists.' }] }
};
const HISTORY = {
	data: {
		symbol: 'NVDA',
		tradesTable: {
			rows: [
				{ date: '11/13/2026', close: '$162.85', volume: '365,796,600', open: '$169.905', high: '$170.00', low: '$158.39' },
				{ date: '11/12/2026', close: '$166.19', volume: '747,707,600', open: '$151.005', high: '$167.14', low: '$148.80' }
			]
		}
	}
};

/** Answers by path: `{class}` stands for the asset class the listing really has. */
function nasdaqAnswering(symbol: string, klass: 'stocks' | 'etf' | null) {
	answers.mockImplementation((url) => {
		const u = new URL(url);
		if (!u.pathname.includes(`/quote/${symbol}/`)) throw new Error(`unexpected ${url}`);
		if (u.searchParams.get('assetclass') !== klass) return NONE;
		if (u.pathname.endsWith('/historical')) return HISTORY;
		return FAULT;
	});
}

let n = 0;
beforeEach(() => {
	answers.mockReset();
});

describe('a vendor fault answered as a 200', () => {
	it('still finds the asset class: the right one faults, the wrong one does not exist', async () => {
		const sym = `VF${n++}`;
		nasdaqAnswering(sym, 'stocks');
		await expect(nasdaq.assetClass(sym)).resolves.toBe('stocks');

		const etf = `VF${n++}`;
		nasdaqAnswering(etf, 'etf');
		await expect(nasdaq.assetClass(etf)).resolves.toBe('etf');
	});

	it('is a 502 in Nasdaq’s words from the quote and summary, never null', async () => {
		const sym = `VF${n++}`;
		nasdaqAnswering(sym, 'stocks');
		const quote = nasdaq.quote(sym);
		await expect(quote).rejects.toBeInstanceOf(UpstreamError);
		await expect(quote).rejects.toMatchObject({
			status: 502,
			source: 'nasdaq/info',
			message: 'Nasdaq: Error while calling vendor'
		});
		await expect(nasdaq.summary(sym)).rejects.toMatchObject({ status: 502, source: 'nasdaq/summary' });
	});

	it('leaves the reads that answered alone', async () => {
		const sym = `VF${n++}`;
		nasdaqAnswering(sym, 'stocks');
		const bars = await nasdaq.bars(sym, 30);
		expect(bars.map((b) => [b.date, b.close])).toEqual([
			['2026-11-12', 166.19],
			['2026-11-13', 162.85]
		]);
	});

	it('is a 502 from the 1D chart read, never an empty session', async () => {
		const sym = `VF${n++}`;
		nasdaqAnswering(sym, 'stocks');
		await expect(nasdaq.intraday(sym)).rejects.toMatchObject({
			status: 502,
			source: 'nasdaq/chart',
			message: 'Nasdaq: Error while calling vendor'
		});
		await expect(nasdaq.intradayExtended(sym)).rejects.toMatchObject({ status: 502 });
		await expect(nasdaq.intradaySession(sym, 'stocks')).rejects.toMatchObject({ status: 502 });
	});

	it('keeps a symbol neither class has heard of absent', async () => {
		const sym = `VF${n++}`;
		nasdaqAnswering(sym, null);
		await expect(nasdaq.assetClass(sym)).resolves.toBeNull();
		await expect(nasdaq.quote(sym)).resolves.toBeNull();
	});
});
