import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * `optionChain` and `GET /api/chain/[symbol]` against a fake `fetch` serving
 * Nasdaq's answers as they came back on 25 November 2026
 * (`fixtures/nasdaq/option-chain-*.json`). Spot is the snapshot's, mocked: the
 * price store is not built under Vitest.
 *
 * What each answer becomes: a chain (200), "no listed options" or "no such
 * listing" (`null`, the route's 404), and a vendor fault or a parameter
 * refused (thrown, the route's 502) — which is never held as an absent chain.
 */

const snap = { px: 12.165 as number | undefined };
vi.mock('./market', () => ({
	snapshots: async (symbols: string[]) => (snap.px === undefined ? [] : [{ symbol: symbols[0], px: snap.px }])
}));

const { clearCache } = await import('./cache');
const { optionChain, UnlistedExpiry } = await import('./chain');
const { resetGates, UpstreamError } = await import('./http');
const { failed } = await import('./respond');
const { GET } = await import('../../routes/api/chain/[symbol]/+server');

const fixture = (name: string) =>
	readFileSync(new URL(`../domain/fixtures/nasdaq/option-chain-${name}.json`, import.meta.url), 'utf8');

/** The `/info` probe answers the class; the chain read answers `chain()`. */
function fakeNasdaq(chain: () => string, klass: 'stocks' | 'etf' = 'stocks') {
	const calls: string[] = [];
	const fn = vi.fn(async (input: string | URL | Request) => {
		const url = String(input instanceof Request ? input.url : input);
		calls.push(url);
		let body: string;
		if (url.includes('/info?')) {
			body = url.includes(`assetclass=${klass}`)
				? JSON.stringify({ data: { symbol: 'X' }, status: { rCode: 200 } })
				: fixture('ZZZZQ-unknown');
		} else if (url.includes('/option-chain?')) {
			body = chain();
		} else {
			throw new Error(`unexpected read ${url}`);
		}
		return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
	});
	vi.stubGlobal('fetch', fn);
	return { chainReads: () => calls.filter((u) => u.includes('/option-chain?')), calls };
}

const failure = (p: Promise<unknown>): Promise<InstanceType<typeof UpstreamError>> =>
	p.then(
		() => {
			throw new Error('answered');
		},
		(e) => e
	);

const route = (symbol: string, expiry?: string) =>
	GET({
		params: { symbol },
		url: new URL(`http://x/api/chain/${symbol}${expiry ? `?expiry=${expiry}` : ''}`),
		locals: { session: null }
	} as unknown as Parameters<typeof GET>[0]) as Promise<Response>;

beforeEach(() => {
	clearCache();
	resetGates();
	snap.px = 12.165;
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date('2026-11-25T22:30:00Z'));
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('optionChain: a chain', () => {
	it("reads the whole chain once, asking for every expiry with the name's class", async () => {
		const f = fakeNasdaq(() => fixture('F-all-2026-11-25'));
		const view = await optionChain('F');
		expect(f.chainReads()).toEqual([
			'https://api.nasdaq.com/api/quote/F/option-chain?assetclass=stocks&fromdate=all&limit=10000'
		]);
		expect(view?.expiries).toHaveLength(15);
		expect(view?.expiry).toBe('2026-11-27');
		expect(view?.dte).toBe(2);
		expect(view?.spot).toBe(12.165);
		expect(view?.at).toBe(Date.parse('2026-11-25T22:30:00Z'));
	});

	it('windows seventeen strikes around spot, ascending, `--` absent', async () => {
		fakeNasdaq(() => fixture('F-all-2026-11-25'));
		const view = (await optionChain('F', '2026-12-18'))!;
		expect(view.rows.map((r) => r.strike)).toEqual([
			9.5, 9.67, 9.85, 10, 10.5, 11, 11.5, 11.67, 12, 12.5, 13, 13.5, 14, 14.5, 14.67, 14.85, 15
		]);
		expect(view.rows.find((r) => r.strike === 12)).toEqual({
			strike: 12,
			callLast: 0.54,
			callChange: 0.12,
			callBid: 0.51,
			callAsk: 0.56,
			callVolume: 3668,
			callOI: 11114,
			putLast: 0.34,
			putChange: -0.1,
			putBid: 0.31,
			putAsk: 0.36,
			putVolume: 1186,
			putOI: 12102
		});
		expect(view.straddle).toBeCloseTo(0.87);
		expect(view.straddleStrike).toBe(12);
		expect(view.maxPain).toBe(12);
		expect(view.totalCallOI).toBeGreaterThan(0);
		expect(view.putCallOI).toBeCloseTo(view.totalPutOI / view.totalCallOI);
	});

	it('changes expiry without reading Nasdaq again', async () => {
		const f = fakeNasdaq(() => fixture('F-all-2026-11-25'));
		await optionChain('F');
		await optionChain('F', '2026-12-18');
		await optionChain('F', '2029-01-19');
		expect(f.chainReads()).toHaveLength(1);
	});

	it('rejects an expiry the chain does not list, never answering the nearest one', async () => {
		fakeNasdaq(() => fixture('F-all-2026-11-25'));
		await expect(optionChain('F', '2026-12-19')).rejects.toBeInstanceOf(UnlistedExpiry);
		const res = await route('F', '2026-12-19');
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({ error: 'expiry 2026-12-19 for F not found' });
	});

	it('draws no spot, no straddle and the middle strikes when no snapshot answers', async () => {
		snap.px = undefined;
		fakeNasdaq(() => fixture('F-all-2026-11-25'));
		const view = (await optionChain('F', '2026-12-18'))!;
		expect(view).not.toHaveProperty('spot');
		expect(view.straddle).toBeUndefined();
		expect(view.rows).toHaveLength(17);
		// 58 strikes: the 21st to the 37th.
		expect(view.rows[0].strike).toBe(10.5);
	});

	it('answers 200 at the route, public (free to everyone) and shorter than the server holds it', async () => {
		fakeNasdaq(() => fixture('F-all-2026-11-25'));
		const res = await route('F');
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toMatch(/^public, max-age=120/);
		const body = await res.json();
		expect(body.rows).toHaveLength(17);
		expect(body).not.toHaveProperty('expectedMove');
	});
});

describe('optionChain: none', () => {
	it('is null — the 404, the tab hidden — for "Options are not available" (SEB)', async () => {
		fakeNasdaq(() => fixture('SEB-no-options'));
		await expect(optionChain('SEB')).resolves.toBeNull();
		const res = await route('SEB');
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({ error: 'options for SEB not found' });
	});

	it('is null for "Symbol not exists." (ZZZZQ)', async () => {
		fakeNasdaq(() => fixture('ZZZZQ-unknown'));
		await expect(optionChain('ZZZZQ')).resolves.toBeNull();
	});

	it("asks an ETF as an ETF: SPY's class comes from the /info probe", async () => {
		const f = fakeNasdaq(() => fixture('F-all-2026-11-25'), 'etf');
		await optionChain('SPY');
		expect(f.chainReads()[0]).toContain('/SPY/option-chain?assetclass=etf&');
	});
});

describe('optionChain: a failure', () => {
	it("is a 502 in Nasdaq's words for a vendor fault (BRK.B), and is asked again next time", async () => {
		const f = fakeNasdaq(() => fixture('BRKB-vendor-fault'));
		const err = await failure(optionChain('BRK.B'));
		expect(err).toBeInstanceOf(UpstreamError);
		const res = failed(err);
		expect(res.status).toBe(502);
		expect(await res.json()).toEqual({
			error: 'Nasdaq: 1000 Something went wrong.Please try again later.',
			source: 'nasdaq/option-chain',
			status: 502
		});

		// Not cached as an absent chain: the next read goes to Nasdaq again.
		await failure(optionChain('BRK.B'));
		expect(f.chainReads()).toHaveLength(2);

		const routed = await route('BRK.B');
		expect(routed.status).toBe(502);
	});

	it('is a 502 for a parameter Nasdaq refused', async () => {
		fakeNasdaq(() => fixture('AAPL-bad-param'));
		const err = await failure(optionChain('AAPL'));
		expect(err.status).toBe(502);
		expect(err.message).toBe('Nasdaq: 1014 Month should be greater than or equal to current month');
	});

	it('serves the last good chain while a later read fails', async () => {
		let answer = fixture('F-all-2026-11-25');
		fakeNasdaq(() => answer);
		await optionChain('F');
		answer = fixture('BRKB-vendor-fault');
		vi.setSystemTime(new Date('2026-11-25T22:36:00Z'));
		const view = await optionChain('F');
		expect(view?.expiries).toHaveLength(15);
	});
});
