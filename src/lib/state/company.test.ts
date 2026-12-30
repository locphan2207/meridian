import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiCompany, ApiExtended } from '$lib/data/api';
import type { Headline } from '$lib/data/provider';

const companyMock = vi.fn<(symbol: string) => Promise<ApiCompany | null>>();
const companyNewsMock = vi.fn<(symbol: string) => Promise<Headline[]>>();
const extendedMock = vi.fn<(symbol: string) => Promise<ApiExtended | null>>();

vi.mock('$lib/data/provider', () => ({
	provider: {
		name: 'mock',
		company: (symbol: string) => companyMock(symbol),
		companyNews: (symbol: string) => companyNewsMock(symbol),
		extended: (symbol: string) => extendedMock(symbol)
	}
}));

function makeFakeDocument() {
	let hidden = false;
	const listeners = new Map<string, Set<() => void>>();
	return {
		get hidden() {
			return hidden;
		},
		setHidden(value: boolean) {
			hidden = value;
			for (const fn of [...(listeners.get('visibilitychange') ?? [])]) fn();
		},
		addEventListener(type: string, fn: () => void) {
			let set = listeners.get(type);
			if (!set) {
				set = new Set();
				listeners.set(type, set);
			}
			set.add(fn);
		},
		removeEventListener(type: string, fn: () => void) {
			listeners.get(type)?.delete(fn);
		},
		listenerCount(type: string) {
			return listeners.get(type)?.size ?? 0;
		}
	};
}

function ext(overrides: Partial<ApiExtended> = {}): ApiExtended {
	return {
		symbol: 'NVDA',
		session: 'post',
		px: 142.0,
		change: 2.0,
		pct: 1.43,
		tradedAt: Date.parse('2026-12-29T21:30:00Z'),
		at: Date.now(),
		refreshMs: 4000,
		...overrides
	};
}

function stubCompany(symbol: string): ApiCompany {
	return {
		symbol,
		name: `${symbol} Corp`,
		exchange: 'NASDAQ',
		at: Date.now(),
		partial: []
	};
}

describe('CompanyState', () => {
	const originalDocument = globalThis.document;
	let fakeDoc: ReturnType<typeof makeFakeDocument>;
	let company: typeof import('./company.svelte').company;

	beforeEach(async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-29T21:35:00Z'));
		vi.resetModules();
		vi.stubGlobal('$state', <T>(v: T) => v);

		companyMock.mockReset();
		companyNewsMock.mockReset();
		extendedMock.mockReset();
		companyMock.mockImplementation(async (symbol) => stubCompany(symbol));
		companyNewsMock.mockResolvedValue([]);
		extendedMock.mockResolvedValue(null);

		fakeDoc = makeFakeDocument();
		Object.defineProperty(globalThis, 'document', {
			value: fakeDoc,
			configurable: true,
			writable: true
		});

		({ company } = await import('./company.svelte'));
	});

	afterEach(() => {
		company?.blur();
		vi.useRealTimers();
		vi.unstubAllGlobals();
		if (originalDocument === undefined) {
			delete (globalThis as { document?: Document }).document;
		} else {
			Object.defineProperty(globalThis, 'document', {
				value: originalDocument,
				configurable: true,
				writable: true
			});
		}
	});

	it('merges streamed extended prints via applyExtended and advances extendedTick sequence on price moves', () => {
		const t0 = Date.parse('2026-12-29T21:31:00Z');

		// Ignores blank symbols.
		company.applyExtended(ext({ symbol: '   ', px: 100, tradedAt: t0 }));
		expect(company.get('').symbol).toBe('');
		expect(company.get('').extended).toBeUndefined();

		// Initial print normalizes symbol and does not trigger a flash.
		company.applyExtended(ext({ symbol: ' nvda ', px: 142.0, tradedAt: t0 }));
		expect(company.get('NVDA').extended).toMatchObject({ symbol: 'NVDA', session: 'post', px: 142.0 });
		expect(company.get('NVDA').extendedTick).toBeUndefined();

		// Same price does not flash.
		company.applyExtended(ext({ px: 142.0, tradedAt: t0 + 60_000 }));
		expect(company.get('NVDA').extendedTick).toBeUndefined();

		// Uptick flashes up (seq 1).
		company.applyExtended(ext({ px: 143.25, change: 3.25, pct: 2.32, tradedAt: t0 + 120_000 }));
		expect(company.get('NVDA').extended?.px).toBe(143.25);
		expect(company.get('NVDA').extendedTick).toEqual({ dir: 'up', seq: 1 });

		// Consecutive uptick advances seq (seq 2).
		company.applyExtended(ext({ px: 143.8, change: 3.8, pct: 2.71, tradedAt: t0 + 180_000 }));
		expect(company.get('NVDA').extendedTick).toEqual({ dir: 'up', seq: 2 });

		// Downtick flashes down (seq 3).
		company.applyExtended(ext({ px: 143.1, change: 3.1, pct: 2.21, tradedAt: t0 + 240_000 }));
		expect(company.get('NVDA').extendedTick).toEqual({ dir: 'down', seq: 3 });

		// Older tradedAt cannot regress the current print or trigger a flash.
		company.applyExtended(ext({ px: 140.5, tradedAt: t0 + 60_000 }));
		expect(company.get('NVDA').extended?.px).toBe(143.1);
		expect(company.get('NVDA').extendedTick).toEqual({ dir: 'down', seq: 3 });
	});

	it('prevents a slower 60s REST /api/extended response from regressing a fresher 4s SSE print', async () => {
		const minute = Date.parse('2026-12-29T21:34:00Z');
		let resolveCompany!: (v: ApiCompany) => void;
		companyMock.mockImplementationOnce(() => new Promise((r) => (resolveCompany = r)));

		const staleRest = ext({
			px: 141.0,
			change: 1.0,
			pct: 0.71,
			volume: 250_000,
			tradedAt: minute,
			at: Date.now(),
			refreshMs: 60_000
		});
		extendedMock.mockResolvedValueOnce(staleRest);

		// Kick off initial load; /api/extended settles fast while /api/company is still in flight.
		company.load('NVDA');
		await Promise.resolve();
		await Promise.resolve();
		expect(company.get('NVDA').extended).toMatchObject({ px: 141.0, volume: 250_000, refreshMs: 60_000 });

		// 4s SSE print lands in the same minute (no volume) while /api/company is still pending.
		vi.advanceTimersByTime(4_000);
		company.applyExtended(
			ext({
				px: 143.25,
				change: 3.25,
				pct: 2.32,
				tradedAt: minute,
				at: Date.now(),
				refreshMs: 4000
			})
		);
		expect(company.get('NVDA').extended).toMatchObject({
			px: 143.25,
			refreshMs: 4000,
			volume: 250_000
		});
		expect(company.get('NVDA').extendedTick).toEqual({ dir: 'up', seq: 1 });

		// Now /api/company resolves and #fetch finishes its final record write;
		// the older 60s REST extended answer must NOT clobber the 4s SSE print.
		resolveCompany(stubCompany('NVDA'));
		await vi.advanceTimersByTimeAsync(0);

		expect(company.get('NVDA').settled).toBe(true);
		expect(company.get('NVDA').extended).toMatchObject({
			px: 143.25,
			refreshMs: 4000,
			volume: 250_000
		});
		expect(company.get('NVDA').extendedTick).toEqual({ dir: 'up', seq: 1 });

		// A subsequent forced REST read returning a slower 60s-cached print in the same minute
		// also keeps the 4s SSE print intact.
		extendedMock.mockResolvedValueOnce(
			ext({
				px: 141.5,
				change: 1.5,
				pct: 1.07,
				volume: 300_000,
				tradedAt: minute,
				at: Date.now(),
				refreshMs: 60_000
			})
		);
		company.load('NVDA', true);
		await vi.advanceTimersByTimeAsync(0);

		expect(company.get('NVDA').extended).toMatchObject({
			px: 143.25,
			refreshMs: 4000
		});
	});

	it('clears extended print and SSE freshness when session: closed arrives', async () => {
		const t0 = Date.parse('2026-12-29T21:31:00Z');
		company.applyExtended(ext({ px: 143.25, tradedAt: t0 }));
		expect(company.get('NVDA').extended?.session).toBe('post');

		company.applyExtended({ symbol: 'NVDA', session: 'closed', at: Date.now() });
		expect(company.get('NVDA').extended).toEqual({
			symbol: 'NVDA',
			session: 'closed',
			at: Date.now()
		});

		// Subsequent active session print replaces closed cleanly without flashing.
		company.applyExtended(ext({ session: 'pre', px: 144.0, tradedAt: t0 + 3_600_000 }));
		expect(company.get('NVDA').extended).toMatchObject({ session: 'pre', px: 144.0 });
		expect(company.get('NVDA').extendedTick).toBeUndefined();
	});

	it('skips 20s forced /api/extended polls while SSE ticks are fresh and resumes fallback if SSE goes quiet', async () => {
		const t0 = Date.parse('2026-12-29T21:34:00Z');
		extendedMock.mockImplementation(async () =>
			ext({
				px: 141.0,
				tradedAt: t0,
				at: Date.now(),
				refreshMs: 60_000
			})
		);

		company.load('NVDA');
		company.focus('NVDA');
		await vi.advanceTimersByTimeAsync(0);
		expect(extendedMock).toHaveBeenCalledTimes(1);
		expect(companyNewsMock).toHaveBeenCalledTimes(1);

		// SSE delivers fresh extended ticks every 4s for 60s -> zero extra /api/extended polls!
		for (let i = 1; i <= 15; i++) {
			await vi.advanceTimersByTimeAsync(4_000);
			company.applyExtended(
				ext({
					px: 142.0 + i * 0.05,
					tradedAt: t0 + i * 4_000,
					at: Date.now(),
					refreshMs: 4000
				})
			);
		}
		expect(extendedMock).toHaveBeenCalledTimes(1);

		// Keep SSE ticking across 10 minutes: news TTL (10m) refreshes on the 60s idle cadence
		// while /api/extended is STILL never polled redundantly!
		for (let i = 1; i <= 150; i++) {
			await vi.advanceTimersByTimeAsync(4_000);
			company.applyExtended(
				ext({
					px: 143.0 + (i % 5) * 0.01,
					tradedAt: t0 + 60_000 + i * 4_000,
					at: Date.now(),
					refreshMs: 4000
				})
			);
		}
		expect(extendedMock).toHaveBeenCalledTimes(1);
		expect(companyNewsMock).toHaveBeenCalledTimes(2);

		// Now SSE goes quiet. After >= 60s without an SSE extended tick, the 20s fallback timer resumes polling.
		await vi.advanceTimersByTimeAsync(60_000);
		expect(extendedMock).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(20_000);
		expect(extendedMock).toHaveBeenCalledTimes(3);
	});
});
