import { afterEach, describe, expect, it } from 'vitest';
import type { ApiExtended, ApiPriceTick } from '$lib/data/api';
import { stampInstant } from '$lib/domain/extendedPrint';
import { EXTENDED_CLOSED_PROBE_MS } from '$lib/domain/priceStream';
import { GateClosed } from './gate';
import { UpstreamError } from './http';
import { parseWatchlist } from './sources/nasdaq';
import { NIGHT_0132, NIGHT_2142, NIGHT_SYMBOLS, PAUSE_2030, THURSDAY_CLOSE } from './sources/nasdaqNight.fixture';
import {
	Lane,
	PriceStore,
	extendedTicksFor,
	price,
	promote,
	ready,
	setPriceStore,
	setSplits,
	status,
	storeConfig,
	subscribe,
	ticksFor,
	type StoreDeps
} from './prices';

describe('storeConfig', () => {
	it('takes the default cadences with nothing set', () => {
		expect(storeConfig({})).toEqual({
			hotMs: 4_000,
			fastMs: 25_000,
			slowMs: 300_000,
			outsideMs: 0,
			share: 0.5
		});
	});

	it('reads the cadences', () => {
		expect(
			storeConfig({
				PRICE_STORE_HOT_MS: '2000',
				PRICE_STORE_FAST_MS: '15000',
				PRICE_STORE_SLOW_MS: '600000',
				PRICE_STORE_GATE_SHARE: '0.4'
			})
		).toMatchObject({
			hotMs: 2_000,
			fastMs: 15_000,
			slowMs: 600_000,
			share: 0.4
		});
	});

	it('says why it ignores a value it does not understand, and uses the default', () => {
		const warnings: string[] = [];
		const warn = (m: string) => void warnings.push(m);
		expect(
			storeConfig(
				{
					PRICE_STORE_HOT_MS: '1500',
					PRICE_STORE_FAST_MS: '20s',
					PRICE_STORE_SLOW_MS: '100',
					PRICE_STORE_GATE_SHARE: '2',
					PRICE_STORE_OUTSIDE_MS: '10'
				},
				warn
			)
		).toEqual({ hotMs: 4_000, fastMs: 25_000, slowMs: 300_000, outsideMs: 0, share: 0.5 });
		expect(warnings).toHaveLength(5);
		expect(warnings).toContainEqual(
			expect.stringMatching(/^PRICE_STORE_HOT_MS must be .* not "1500"; using 4000$/)
		);
		expect(warnings).toContainEqual(
			expect.stringMatching(/^PRICE_STORE_FAST_MS must be .* not "20s"; using 25000$/)
		);
		expect(warnings.join('\n')).toMatch(/PRICE_STORE_GATE_SHARE.*"2"/);
		expect(storeConfig({ PRICE_STORE_OUTSIDE_MS: '0' }, warn).outsideMs).toBe(0);
	});
});

describe('Lane', () => {
	it('starts more urgent work first and keeps to its slots', async () => {
		const lane = new Lane(1000, 1);
		const order: string[] = [];
		let active = 0;
		let most = 0;
		const job = (name: string) => async () => {
			active++;
			most = Math.max(most, active);
			await new Promise((r) => setTimeout(r, 5));
			order.push(name);
			active--;
		};
		await Promise.all([lane.push(1, job('slow-1')), lane.push(1, job('slow-2')), lane.push(0, job('fast'))]);
		// The first slow job was already out; the fast one jumps the queue after it.
		expect(order).toEqual(['slow-1', 'fast', 'slow-2']);
		expect(most).toBe(1);
	});

	it('paces starts', async () => {
		const lane = new Lane(50, 4);
		const starts: number[] = [];
		await Promise.all(
			Array.from({ length: 4 }, () => lane.push(0, async () => void starts.push(Date.now())))
		);
		expect(starts[3] - starts[0]).toBeGreaterThanOrEqual(55);
	});
});

type Asked = { symbol: string; klass: string }[];

function fakes(overrides: Partial<StoreDeps> = {}) {
	const calls: Asked[] = [];
	const logs: string[] = [];
	let refusal: { status: number; message: string; until: number } | undefined;
	const deps: StoreDeps = {
		roster: async () => Array.from({ length: 45 }, (_, i) => `S${i}`),
		members: async () => ['S1', 'BRK/B'],
		funds: ['SPY'],
		quoteBatch: async (asked) => {
			calls.push(asked);
			return asked.map((a, i) => ({
				symbol: a.symbol,
				px: 100 + i,
				pct: 1,
				session: 'regular' as const
			}));
		},
		assetClass: async () => 'etf',
		join: async () => ({ screened: () => undefined }),
		refusal: () => refusal,
		refuses: (s) => s === 403 || s === 429,
		now: Date.now,
		clock: () => ({ weekday: 3, minutes: 11 * 60 }),
		log: (l) => void logs.push(l),
		...overrides
	};
	return { deps, calls, logs, refuse: (r: typeof refusal) => (refusal = r) };
}

const config = {
	hotMs: 4_000,
	fastMs: 25_000,
	slowMs: 300_000,
	outsideMs: 0,
	share: 1
};

describe('PriceStore', () => {
	it('sweeps a tier in batches by class and answers what it holds', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		const report = await store.sweep('fast');
		// Fast at a top of 1,000 holds all 45, the member BRK/B and the fund.
		expect(report).toMatchObject({
			tier: 'fast',
			priced: 47,
			failed: 0,
			refused: 0,
			session: 'regular'
		});
		expect(f.calls.find((c) => c.some((a) => a.symbol === 'SPY'))).toEqual([{ symbol: 'SPY', klass: 'etf' }]);
		expect(f.calls.every((c) => c.length <= 20)).toBe(true);

		const p = store.price('BRK.B')!;
		expect(p).toMatchObject({
			symbol: 'BRK/B',
			basis: 'live',
			tier: 'fast',
			stale: false
		});
		expect(store.price('NOPE')).toBeUndefined();
		expect([...store.prices(['S1', 'NOPE']).keys()]).toEqual(['S1']);
		expect(f.logs.at(-1)).toMatch(/^\[prices\] fast sweep: .*priced 47, unanswered 0, failed 0, refused 0/);
	});

	it('is single-flight', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		const [a, b] = [store.sweep('fast'), store.sweep('fast')];
		expect(a).toBe(b);
		await a;
		expect(f.calls.length).toBe(4);
	});

	it('keeps every held price and its time through a refused sweep, and holds the next one', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		const before = store.price('S3')!;

		const until = Date.now() + 60_000;
		f.deps.quoteBatch = async () => {
			f.refuse({ status: 403, message: 'Access Denied', until });
			throw new GateClosed({ status: 403, message: 'Access Denied', until });
		};
		const report = await store.sweep('fast');
		expect(report).toMatchObject({ priced: 0, refused: 47, failed: 0 });

		const after = store.price('S3')!;
		expect(after.px).toBe(before.px);
		expect(after.at).toBe(before.at);
		// A refused sweep heard nothing, so it does not mark the names stale.
		expect(after.stale).toBe(false);
		expect(store.status().tiers.fast.next).toBe(until);
		expect(f.logs.at(-1)).toMatch(/refused 47.*gate cooling down/);
	});

	it('counts an upstream 429 as refused and other failures as failed, keeping values', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		f.deps.quoteBatch = async (asked) => {
			const has = (s: string) => asked.some((a) => a.symbol === s);
			if (has('SPY')) throw new UpstreamError('nasdaq/watchlist', 429, 'Too Many Requests');
			// A name Nasdaq's vendor keeps choking on: its batch and its half fail.
			if (has('S7')) throw new UpstreamError('nasdaq/watchlist', 502, 'Nasdaq: Error while calling vendor');
			return asked.map((a) => ({
				symbol: a.symbol,
				px: 1,
				pct: 0,
				session: 'regular' as const
			}));
		};
		const report = await store.sweep('fast');
		expect(report.refused + report.failed + report.priced).toBe(47);
		// The refused batch is not retried; the failed one is, in halves, and
		// only the half holding S7 is lost.
		expect(report.refused).toBe(1);
		expect(report.failed).toBe(10);
		expect(report.priced).toBe(36);
		expect(store.status().held).toBe(47);
		// The names of the failed batches keep their prices and read as stale.
		const all = [
			...store.prices([...Array.from({ length: 45 }, (_, i) => `S${i}`), 'BRK/B', 'SPY']).values()
		];
		expect(all).toHaveLength(47);
		expect(all.filter((p) => p.stale)).toHaveLength(report.refused + report.failed);
		expect(all.filter((p) => p.stale).every((p) => p.px >= 100)).toBe(true);
	});

	it('retries a failed batch once as two halves', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		let failedOnce = false;
		const sizes: number[] = [];
		f.deps.quoteBatch = async (asked) => {
			sizes.push(asked.length);
			if (!failedOnce && asked.length === 20) {
				failedOnce = true;
				throw new UpstreamError(
					'nasdaq/watchlist',
					502,
					'Nasdaq: Something went wrong.Please try again later.'
				);
			}
			return asked.map((a) => ({ symbol: a.symbol, px: 5, pct: 0, session: 'regular' as const }));
		};
		const report = await store.sweep('fast');
		expect(report).toMatchObject({ priced: 47, failed: 0, refused: 0 });
		expect(sizes.filter((n) => n === 10)).toHaveLength(2);
		expect(report.batches).toBe(4);
	});

	it('does not split a batch the gate refused', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		let calls = 0;
		f.deps.quoteBatch = async () => {
			calls++;
			throw new GateClosed({ status: 403, message: 'Access Denied', until: Date.now() + 1000 });
		};
		const report = await store.sweep('fast');
		expect(calls).toBe(4);
		expect(report.refused).toBe(47);
	});

	it('promotes a terminal symbol into fast, and primes one it does not hold', async () => {
		const f = fakes({
			roster: async () => Array.from({ length: 110 }, (_, i) => `S${i}`)
		});
		const store = new PriceStore({ ...config }, f.deps, 100);
		await store.sweep('fast');
		expect(store.status().tiers.slow.size).toBe(10);

		store.promote('S105');
		store.promote('ARKK');
		await new Promise((r) => setTimeout(r, 400));
		// ARKK is outside the roster: its class was looked up and it was read at once.
		expect(store.price('ARKK')).toMatchObject({ px: 100 });
		expect(f.calls.some((c) => c.length === 1 && c[0].symbol === 'ARKK' && c[0].klass === 'etf')).toBe(true);

		await store.sweep('fast');
		// Noted in the same millisecond, so the order is not the point here.
		expect([...store.status().promoted].sort()).toEqual(['ARKK', 'S105']);
		expect(store.price('S105')!.tier).toBe('fast');
		expect(store.status().tiers.slow.size).toBe(9);
	});

	it('outside the session answers the last close, not the extended print', async () => {
		const f = fakes({
			clock: () => ({ weekday: 4, minutes: 4 * 60 }),
			quoteBatch: async (asked) =>
				asked.map((a) => ({
					symbol: a.symbol,
					px: 101,
					pct: 1,
					change: 1,
					session: 'pre' as const,
					lastClose: 100
				})),
			join: async () => ({
				basis: 'previous',
				date: '2026-11-04',
				screened: () => ({ close: 98 })
			})
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		const p = store.price('S2')!;
		expect(p).toMatchObject({
			px: 100,
			basis: 'close',
			closeDate: '2026-11-04',
			session: 'pre'
		});
		expect(p.pct).toBeCloseTo((100 / 98 - 1) * 100, 9);
		// Captured: nothing is due until the window opens.
		expect(store.status().tiers.fast.next).toBeUndefined();
	});

	/** 6 November 2026, Eastern: the last regular sweep, then the evening's. */
	const IN_SESSION = Date.UTC(2026, 10, 6, 20, 59, 40);
	const EVENING = Date.UTC(2026, 10, 6, 21, 38);
	/** A clock that runs, from `from()`: the store's lane paces by it. */
	const running = (from: () => number) => {
		const t0 = Date.now();
		return () => from() + (Date.now() - t0);
	};

	it("after the close, measures each dated row from its own previous close once the anchor's quote page confirms it", async () => {
		// 6 November 2026, 16:38 ET: the screener could not be dated, the batch
		// quote stated today's close and the official close before it.
		let anchorPrev = 344.17;
		let rowPrev = 98;
		let at = IN_SESSION;
		let minutes = 15 * 60 + 59;
		const f = fakes({
			now: running(() => at),
			clock: () => ({ weekday: 5, minutes }),
			quoteBatch: async (asked) =>
				asked.map((a) =>
					minutes < 16 * 60
						? // The session's live move, from the 5th's close.
							{ symbol: a.symbol, px: a.symbol === 'S0' ? 342.4 : 100, pct: 0.5, change: a.symbol === 'S0' ? -1.77 : 2, session: 'regular' as const }
						: {
								symbol: a.symbol,
								px: a.symbol === 'S0' ? 341.9 : 101,
								pct: 0.5,
								change: a.symbol === 'S0' ? -0.47 : 1,
								session: 'post' as const,
								lastClose: a.symbol === 'S0' ? 342.37 : 100,
								closeDate: '2026-11-06',
								prevClose: a.symbol === 'S0' ? anchorPrev : rowPrev
							}
				),
			join: async () => ({
				date: '2026-11-06',
				last: '2026-11-06',
				anchor: { date: '2026-11-06', symbol: 'S0', close: 342.37, change: -1.8 },
				screened: () => ({ close: 345.15 })
			})
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		at = EVENING;
		minutes = 16 * 60 + 38;
		await store.sweep('fast');
		const p = store.price('S2')!;
		expect(p).toMatchObject({ px: 100, basis: 'close', closeDate: '2026-11-06', change: 2 });
		expect(p.pct).toBeCloseTo((100 / 98 - 1) * 100, 9);

		// The row states a previous close a session stale (18 November 2026,
		// 408 of 503 rows): no move for it, never one from the wrong session.
		rowPrev = 96.5;
		await store.sweep('fast');
		expect(store.price('S2')!.pct).toBeUndefined();
		rowPrev = 98;

		// The anchor's row no longer states the quote page's previous close: no move anywhere.
		anchorPrev = 349.51;
		await store.sweep('fast');
		expect(store.price('S2')!.pct).toBeUndefined();
		expect(store.price('S2')!.change).toBeUndefined();
	});

	it('has no move from a confirmed previous close when the store did not see the session', async () => {
		const f = fakes({
			now: running(() => EVENING),
			clock: () => ({ weekday: 5, minutes: 16 * 60 + 38 }),
			quoteBatch: async (asked) =>
				asked.map((a) => ({
					symbol: a.symbol,
					px: 101,
					pct: 0.5,
					change: 1,
					session: 'post' as const,
					lastClose: 100,
					closeDate: '2026-11-06',
					prevClose: 98
				})),
			join: async () => ({
				date: '2026-11-06',
				last: '2026-11-06',
				anchor: { date: '2026-11-06', symbol: 'S0', close: 100, change: 2 },
				screened: () => ({ close: 345.15 })
			})
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		expect(store.price('S2')).toMatchObject({ px: 100, closeDate: '2026-11-06' });
		expect(store.price('S2')!.pct).toBeUndefined();
	});

	it('does not rest on a capture that left most names without a move', async () => {
		// 6 November 2026 after the close: a close for every name, dated to the
		// calendar's last session, and a move for none. Before the guard that
		// capture was settled and nothing read it again until Monday.
		let prevClose: number | undefined;
		let at = IN_SESSION;
		let minutes = 15 * 60 + 59;
		const f = fakes({
			now: running(() => at),
			clock: () => ({ weekday: 5, minutes }),
			quoteBatch: async (asked) =>
				asked.map((a) =>
					minutes < 16 * 60
						? { symbol: a.symbol, px: 100, pct: 2.04, change: 2, session: 'regular' as const }
						: {
								symbol: a.symbol,
								px: 101,
								pct: 0.5,
								change: 1,
								session: 'post' as const,
								lastClose: 100,
								closeDate: '2026-11-06',
								...(prevClose !== undefined ? { prevClose } : {})
							}
				),
			join: async () => ({
				date: '2026-11-06',
				last: '2026-11-06',
				anchor: { date: '2026-11-06', symbol: 'S0', close: 100, change: 2 },
				screened: () => ({ close: 345.15 })
			})
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		at = EVENING;
		minutes = 16 * 60 + 20;
		const first = await store.sweep('fast');
		expect(store.price('S2')!.pct).toBeUndefined();
		expect(first.settled).toBe(false);
		expect(store.status().tiers.fast.next).toBe(first.startedAt + 15 * 60_000);
		expect(f.logs.at(-1)).toMatch(/not settled: re-read in 15 min/);

		// The rows catch up: confirmed by the anchor, every name moves and the store rests.
		prevClose = 98;
		const second = await store.sweep('fast');
		expect(store.price('S2')!.pct).toBeCloseTo((100 / 98 - 1) * 100, 9);
		expect(second.settled).toBe(true);
		expect(store.status().tiers.fast.next).toBeUndefined();
	});
});

describe('the process store', () => {
	it('is not built under Vitest, so nothing reaches an upstream', async () => {
		setPriceStore(undefined);
		expect(price('AAPL')).toBeUndefined();
		expect(status()).toBeUndefined();
		promote('AAPL');
		await ready();
	});

	it('answers from an installed store, and ready() waits for the first fast sweep', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		setPriceStore(store);
		let done = false;
		const waiting = ready().then(() => (done = true));
		await Promise.resolve();
		expect(done).toBe(false);
		await store.sweep('fast');
		await waiting;
		expect(done).toBe(true);
		expect(price('S1')).toMatchObject({ basis: 'live', tier: 'fast' });
		expect(status()?.held).toBe(47);
		setPriceStore(undefined);
	});

	it('ready() resolves after a refused first sweep too', async () => {
		const f = fakes({
			quoteBatch: async () => {
				throw new GateClosed({ status: 429, message: 'Too Many Requests', until: Date.now() + 1000 });
			}
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		await store.ready();
		expect(store.price('S1')).toBeUndefined();
	});
});

describe('PriceStore in the Night Session (10–11 December 2026)', () => {
	/** Thursday 10 December 2026, 20:30 ET, then the night. */
	const PAUSE = Date.UTC(2026, 11, 11, 1, 30);
	const NIGHT = Date.UTC(2026, 11, 11, 2, 42);
	const AFTER_MIDNIGHT = Date.UTC(2026, 11, 11, 6, 32);

	function nightStore(first: 'pause' | 'night') {
		let rows = first === 'pause' ? PAUSE_2030 : NIGHT_2142;
		let at = first === 'pause' ? PAUSE : NIGHT;
		let clock =
			first === 'pause'
				? { weekday: 4, minutes: 20 * 60 + 30 }
				: { weekday: 4, minutes: 21 * 60 + 42 };
		const f = fakes({
			roster: async () => NIGHT_SYMBOLS.filter((s) => s !== 'SPY' && s !== 'QQQ'),
			members: async () => ['AAPL', 'NVDA', 'TSLA'],
			funds: ['SPY', 'QQQ'],
			// Running from `at`, as the store's lane paces by its clock.
			now: (() => {
				const t0 = Date.now();
				return () => at + (Date.now() - t0);
			})(),
			clock: () => clock,
			quoteBatch: async (asked) => {
				f.calls.push(asked);
				return parseWatchlist(
					asked.map((a) => a.symbol),
					rows.filter((r) => asked.some((a) => a.symbol === r.symbol))
				);
			},
			join: async () => ({
				date: '2026-12-10',
				last: '2026-12-10',
				screened: () => undefined
			})
		});
		const store = new PriceStore({ ...config }, f.deps);
		const night = (r: typeof rows, ms: number, minutes: number, weekday = 4) => {
			rows = r;
			at = ms;
			clock = { weekday, minutes };
		};
		return { store, f, night };
	}

	it('keeps the close it captured through a night sweep, and rests', async () => {
		const { store, f, night } = nightStore('pause');
		const capture = await store.sweep('fast');
		expect(capture).toMatchObject({ session: 'closed', settled: true });
		expect(store.status().tiers.fast.next).toBeUndefined();
		const captured = store.price('AAPL')!;
		expect(captured).toMatchObject({
			px: 341.39,
			basis: 'close',
			closeDate: '2026-12-10',
			pct: -3.09
		});

		// A restart's first read, or the 15-minute re-read, landing at 21:42.
		night(NIGHT_2142, NIGHT, 21 * 60 + 42);
		const report = await store.sweep('fast');
		expect(report).toMatchObject({ session: 'night', priced: 0, kept: 8 });
		expect(f.logs.at(-1)).toMatch(/session night, .*kept 8 closes over night rows/);
		// Every name keeps Thursday's close, its date and its move — the thin
		// ones too, whose night rows hold no close at all.
		// The entry keeps its time, as a close answered behind the held one does.
		const { ageMs: _age, stale: _stale, ...held } = captured;
		expect(store.price('AAPL')).toMatchObject(held);
		expect(store.price('KRUS')).toMatchObject({
			px: 19.41,
			basis: 'close',
			closeDate: '2026-12-10',
			pct: -4.67
		});
		expect(store.price('SPY')).toMatchObject({
			px: 703.43,
			basis: 'close',
			closeDate: '2026-12-10'
		});
		// And nothing is due: the store rests until the window opens.
		expect(store.status().tiers.fast.next).toBeUndefined();

		// After midnight, the same.
		night(NIGHT_0132, AFTER_MIDNIGHT, 60 + 32, 5);
		await store.sweep('fast');
		expect(store.price('AAPL')).toMatchObject(held);
		expect(store.status().tiers.fast.next).toBeUndefined();
	});

	it('started in the night, holds the official close the night rows state and rests', async () => {
		const { store } = nightStore('night');
		const report = await store.sweep('fast');
		expect(report).toMatchObject({ session: 'night', priced: 8 });
		for (const [symbol, close] of Object.entries(THURSDAY_CLOSE)) {
			const p = store.price(symbol)!;
			expect(p).toMatchObject({
				basis: 'close',
				closeDate: '2026-12-10',
				session: 'night'
			});
			// Never the night print.
			expect(p.px).toBeCloseTo(close, 6);
		}
		// A thin name whose night row states no close of Thursday's has no headline
		// rather than Wednesday's close (the snapshot then reads its quote page).
		expect(store.price('KRUS')).toBeUndefined();
		expect(store.status().tiers.fast.next).not.toBe(report.startedAt + config.fastMs);
	});
});

describe('PriceStore hot lane & broadcaster', () => {
	const runningClock = (from: () => number) => {
		const t0 = Date.now();
		return () => from() + (Date.now() - t0);
	};

	afterEach(() => {
		setPriceStore(undefined);
		setSplits([]);
	});

	it('packs mixed-class hot symbols into <= 2 requests (1 for <=20, 2 for 21–40)', async () => {
		const f = fakes({
			funds: ['SPY', 'QQQ', 'DIA', 'IWM'],
			roster: async () => Array.from({ length: 40 }, (_, i) => `S${i}`)
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		f.calls.length = 0;

		// 16 stocks + 4 ETFs = 20 mixed-class symbols -> exactly 1 quoteBatch call.
		const twenty = [...Array.from({ length: 16 }, (_, i) => `S${i}`), 'SPY', 'QQQ', 'DIA', 'IWM'];
		const unsub20 = store.subscribe({ symbols: twenty, hot: twenty, onTick: () => {} });
		const r1 = await store.sweepHot();
		expect(r1).toMatchObject({ batches: 1, priced: 20, failed: 0, refused: 0 });
		expect(f.calls).toHaveLength(1);
		expect(f.calls[0]).toHaveLength(20);
		expect(f.calls[0].some((x) => x.klass === 'etf')).toBe(true);
		expect(f.calls[0].some((x) => x.klass === 'stocks')).toBe(true);
		// Normal hot ticks do not spam per-tick logs.
		expect(f.logs.filter((l) => l.includes('hot sweep'))).toHaveLength(0);

		// Add 10 more stocks (30 total mixed-class) -> exactly 2 quoteBatch calls (20 + 10).
		f.calls.length = 0;
		const more10 = Array.from({ length: 10 }, (_, i) => `S${16 + i}`);
		const unsub10 = store.subscribe({ symbols: more10, hot: more10, onTick: () => {} });
		const r2 = await store.sweepHot();
		expect(r2).toMatchObject({ batches: 2, priced: 30, failed: 0, refused: 0 });
		expect(f.calls).toHaveLength(2);
		expect(f.calls.map((c) => c.length).sort((a, b) => b - a)).toEqual([20, 10]);

		unsub20();
		unsub10();
	});

	it('rotates >40 hot symbols oldest-checked first and updates effective cadenceMs', async () => {
		let clockNow = Date.UTC(2026, 10, 4, 16, 0, 0);
		const roster = Array.from({ length: 45 }, (_, i) => `S${String(i).padStart(2, '0')}`);
		const f = fakes({
			roster: async () => roster,
			members: async () => [],
			funds: [],
			now: runningClock(() => clockNow)
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		f.calls.length = 0;

		const unsubFirst40 = store.subscribe({
			symbols: roster.slice(0, 40),
			hot: roster.slice(0, 40),
			onTick: () => {}
		});
		expect(store.price('S00')!.cadenceMs).toBe(4_000);
		expect(store.ticksFor(['S00'])[0].refreshMs).toBe(4_000);
		expect(store.status().hot).toMatchObject({ pool: 40, cadenceMs: 4_000 });

		// Crossing HOT_MAX (40 -> 45) bumps effective cadence immediately to 8_000 ms.
		const unsubExtra5 = store.subscribe({
			symbols: roster.slice(40),
			hot: roster.slice(40),
			onTick: () => {}
		});
		expect(store.price('S00')!.cadenceMs).toBe(8_000);
		expect(store.ticksFor(['S00'])[0].refreshMs).toBe(8_000);
		expect(store.status().hot).toMatchObject({ pool: 45, cadenceMs: 8_000 });

		// Tick 1: sweeps S00..S39 (40 symbols in 2 batches).
		clockNow += 5_000;
		const r1 = await store.sweepHot();
		expect(r1).toMatchObject({ batches: 2, priced: 40 });
		const firstSwept = f.calls.flat().map((a) => a.symbol).sort();
		expect(firstSwept).toEqual(roster.slice(0, 40));

		// Tick 2: rotates to include unchecked S40..S44 first, plus 35 oldest.
		f.calls.length = 0;
		clockNow += 5_000;
		const r2 = await store.sweepHot();
		expect(r2).toMatchObject({ batches: 2, priced: 40 });
		const secondSwept = new Set(f.calls.flat().map((a) => a.symbol));
		for (const s of roster.slice(40)) expect(secondSwept.has(s)).toBe(true);

		// Dropping back to <= 40 restores 4_000 ms; unsubscribing all restores tier cadence (25_000 ms).
		unsubExtra5();
		expect(store.price('S00')!.cadenceMs).toBe(4_000);
		unsubFirst40();
		expect(store.status().hot.pool).toBe(0);
		expect(store.price('S00')!.cadenceMs).toBe(25_000);
	});

	it('sends zero hot requests when idle, during the 20:00–21:00 ET pause, or on weekends', async () => {
		let nowMs = Date.UTC(2026, 10, 4, 16, 0, 0);
		let weekday = 3;
		let minutes = 11 * 60;
		const f = fakes({
			now: runningClock(() => nowMs),
			clock: () => ({ weekday, minutes })
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		await store.sweep('slow');
		f.calls.length = 0;

		// Idle in regular session: zero hot requests.
		nowMs += 5_000;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(0);
		expect(f.calls).toHaveLength(0);

		// Idle in extended hours (18:00 ET): zero hot requests.
		minutes = 18 * 60;
		nowMs += 5_000;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(0);
		expect(f.calls).toHaveLength(0);

		// 20:00–21:00 ET pause with hot symbols subscribed: zero hot requests.
		minutes = 20 * 60 + 30;
		const unsub = store.subscribe({ symbols: ['S0', 'SPY'], hot: ['S0', 'SPY'], onTick: () => {} });
		nowMs += 5_000;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(0);
		expect(f.calls).toHaveLength(0);
		// Outside regular session, live is false so regular-headline cadenceMs stays the tier cadence.
		expect(store.price('S0')!.cadenceMs).toBe(25_000);

		// Weekend (Saturday 14:00 ET) with hot symbols subscribed: zero hot requests.
		weekday = 6;
		minutes = 14 * 60;
		nowMs += 5_000;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(0);
		expect(f.calls).toHaveLength(0);
		unsub();
	});

	it('ref-counts hot symbols across subscribers, keeps unsubscribe idempotent, and primes unheld hot symbols', async () => {
		const f = fakes();
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		f.calls.length = 0;

		const received: ApiPriceTick[][] = [];
		const u1 = store.subscribe({ symbols: ['S0', 'ARKK'], hot: ['S0', 'ARKK'], onTick: (t) => received.push(t) });
		const u2 = store.subscribe({ symbols: ['S0'], hot: ['S0'], onTick: () => {} });

		// Wait for #prime('ARKK') to resolve and emit its initial tick.
		await new Promise((r) => setTimeout(r, 150));
		expect(store.price('ARKK')).toMatchObject({ px: 100, basis: 'live' });
		expect(received.flat().map((t) => t.symbol)).toContain('ARKK');
		expect(store.status().hot.pool).toBe(2);

		// Calling u1 twice must not double-decrement S0.
		u1();
		u1();
		expect(store.status().hot.pool).toBe(1);
		expect(store.price('S0')!.cadenceMs).toBe(4_000);

		u2();
		expect(store.status().hot.pool).toBe(0);
		expect(store.price('S0')!.cadenceMs).toBe(25_000);
	});

	it('pauses hot sweeps during GateClosed cool-down and never splits hot batches on failure', async () => {
		let nowMs = Date.UTC(2026, 10, 4, 16, 0, 0);
		const f = fakes({ now: runningClock(() => nowMs) });
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		await store.sweep('slow');
		f.calls.length = 0;

		const unsub = store.subscribe({ symbols: ['S0', 'S1', 'S2', 'S3'], hot: ['S0', 'S1', 'S2', 'S3'], onTick: () => {} });

		// Transient 502 error in hot lane: no split retry (single call).
		let hotCalls = 0;
		f.deps.quoteBatch = async (asked) => {
			hotCalls++;
			f.calls.push(asked);
			throw new UpstreamError('nasdaq/watchlist', 502, 'vendor fault');
		};
		const failed = await store.sweepHot();
		expect(hotCalls).toBe(1);
		expect(failed).toMatchObject({ failed: 4, refused: 0, priced: 0 });
		expect(f.logs.at(-1)).toMatch(/hot sweep:.*failed 4/);

		// GateClosed refusal pauses tick() hot sweeps until refusal.until.
		const until = nowMs + 60_000;
		f.deps.quoteBatch = async () => {
			hotCalls++;
			f.refuse({ status: 429, message: 'Too Many Requests', until });
			throw new GateClosed({ status: 429, message: 'Too Many Requests', until });
		};
		const refused = await store.sweepHot();
		expect(refused).toMatchObject({ refused: 4, failed: 0, priced: 0 });

		const callsBefore = hotCalls;
		nowMs += 10_000; // still inside cool-down
		store.tick();
		await Promise.resolve();
		expect(hotCalls).toBe(callsBefore);

		// Once cool-down ends, hot sweeps resume.
		f.refuse(undefined);
		f.deps.quoteBatch = async (asked) => {
			hotCalls++;
			return asked.map((a) => ({ symbol: a.symbol, px: 120, pct: 2, session: 'regular' as const }));
		};
		nowMs = until + 1_000;
		store.tick();
		await new Promise((r) => setTimeout(r, 50));
		expect(hotCalls).toBeGreaterThan(callsBefore);
		unsub();
	});

	it('broadcasts only changed ticks with dot spelling across hot/fast/slow and session transitions, isolating throwing listeners', async () => {
		let nowMs = Date.UTC(2026, 10, 4, 16, 0, 0);
		let minutes = 15 * 60 + 58;
		let mode: 'live1' | 'live2' | 'close' | 'reopen' = 'live1';
		const f = fakes({
			roster: async () => ['S0', 'S1', 'S2'],
			members: async () => ['BRK/B'],
			funds: ['SPY'],
			now: runningClock(() => nowMs),
			clock: () => ({ weekday: 3, minutes }),
			quoteBatch: async (asked) =>
				asked.map((a) => {
					if (mode === 'live1') {
						return { symbol: a.symbol, px: 100, pct: 1, change: 1, volume: 1_000, session: 'regular' as const };
					}
					if (mode === 'live2') {
						return {
							symbol: a.symbol,
							px: a.symbol === 'BRK/B' ? 505 : 100,
							pct: a.symbol === 'BRK/B' ? 2 : 1,
							change: a.symbol === 'BRK/B' ? 10 : 1,
							volume: a.symbol === 'BRK/B' ? 2_000 : 1_000,
							session: 'regular' as const
						};
					}
					if (mode === 'close') {
						return {
							symbol: a.symbol,
							px: 510,
							pct: 1,
							change: 5,
							session: 'post' as const,
							lastClose: 505,
							closeDate: '2026-11-04',
							closeMove: 2
						};
					}
					return {
						symbol: a.symbol,
						px: 512,
						pct: 1.3861,
						change: 7,
						volume: 50_000,
						session: 'regular' as const
					};
				}),
			join: async () => ({
				basis: 'previous',
				date: '2026-11-04',
				last: '2026-11-04',
				screened: (s) => (s === 'BRK/B' ? { close: 495.1 } : { close: 99 })
			})
		});
		const store = new PriceStore({ ...config }, f.deps, 1); // S0 fast, S1 & S2 slow
		await store.sweep('fast');
		await store.sweep('slow');

		const seen: ApiPriceTick[][] = [];
		const slowSeen: ApiPriceTick[][] = [];
		const uMain = store.subscribe({
			symbols: ['BRK.B', 'S0'],
			hot: ['BRK.B'],
			onTick: (ticks) => seen.push(ticks)
		});
		const uBad = store.subscribe({
			symbols: ['BRK.B'],
			onTick: () => {
				throw new Error('broken listener');
			}
		});
		const uSlow = store.subscribe({
			symbols: ['S2'],
			onTick: (ticks) => slowSeen.push(ticks)
		});

		// Initial ticksFor uses dot spelling and reflects hot vs tier refreshMs.
		const seed = store.ticksFor(['BRK/B', 'S0', 'S2', 'MISSING']);
		expect(seed.map((t) => [t.symbol, t.refreshMs, t.prevClose])).toEqual([
			['BRK.B', 4_000, 99],
			['S0', 25_000, 99],
			['S2', 300_000, 99]
		]);

		// Unchanged sweep (same fields, newer `at`): zero emissions.
		nowMs += 4_000;
		await store.sweepHot();
		expect(seen).toHaveLength(0);

		// Changed price on BRK/B: emits dot-spelled BRK.B despite throwing sibling listener.
		mode = 'live2';
		nowMs += 4_000;
		await store.sweepHot();
		expect(seen).toHaveLength(1);
		expect(seen[0]).toEqual([
			expect.objectContaining({
				symbol: 'BRK.B',
				px: 505,
				pct: 2,
				prevClose: 495,
				volume: 2_000,
				basis: 'live',
				refreshMs: 4_000
			})
		]);

		// Live -> close transition on fast/slow sweep clears refreshMs and sets closeDate.
		mode = 'close';
		minutes = 16 * 60 + 15;
		nowMs += 30_000;
		await store.sweep('fast');
		await store.sweep('slow');
		const closedBrk = seen.at(-1)!.find((t) => t.symbol === 'BRK.B')!;
		expect(closedBrk).toMatchObject({
			symbol: 'BRK.B',
			px: 505,
			basis: 'close',
			closeDate: '2026-11-04'
		});
		expect('refreshMs' in closedBrk).toBe(false);
		expect(slowSeen.flat().some((t) => t.symbol === 'S2' && t.basis === 'close')).toBe(true);

		// Close -> live transition at next session open restores live basis, new prevClose, volume, refreshMs.
		mode = 'reopen';
		minutes = 9 * 60 + 31;
		nowMs += 60_000;
		await store.sweep('fast');
		const reopened = seen.at(-1)!.find((t) => t.symbol === 'BRK.B')!;
		expect(reopened).toMatchObject({
			symbol: 'BRK.B',
			px: 512,
			prevClose: 505,
			volume: 50_000,
			basis: 'live',
			refreshMs: 4_000
		});
		expect('closeDate' in reopened).toBe(false);

		uBad();
		uMain();
		uSlow();
	});

	it('applies split-day adjustment on close ticks in ticksFor and subscribe', async () => {
		const f = fakes({
			roster: async () => ['SNDK'],
			members: async () => [],
			funds: [],
			clock: () => ({ weekday: 5, minutes: 18 * 60 }),
			quoteBatch: async () => [
				{
					symbol: 'SNDK',
					px: 94.395,
					pct: -87.5,
					change: -660.765,
					session: 'post' as const,
					lastClose: 94.395,
					closeDate: '2026-11-20'
				}
			],
			join: async () => ({
				basis: 'previous',
				date: '2026-11-20',
				last: '2026-11-20',
				screened: () => ({ close: 755.16 }) // old-share close (8:1 split -> 94.395)
			})
		});
		setSplits([{ symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' }]);
		const store = new PriceStore({ ...config }, f.deps);
		const pushed: ApiPriceTick[][] = [];
		const unsub = store.subscribe({ symbols: ['SNDK'], onTick: (t) => pushed.push(t) });
		await store.sweep('fast');

		const [seed] = store.ticksFor(['SNDK']);
		expect(seed.px).toBe(94.395);
		expect(seed.pct).toBeCloseTo(0, 6);
		expect(seed.prevClose).toBeCloseTo(94.395, 4);
		expect(pushed).toHaveLength(1);
		expect(pushed[0][0].pct).toBeCloseTo(0, 6);
		unsub();
	});

	it('runs 4s hot sweeps during pre/post/night windows while keeping #held on the regular close', async () => {
		// Friday 6 Nov 2026 16:40 ET (EST = UTC-5 -> 21:40 UTC)
		let nowMs = Date.UTC(2026, 10, 6, 21, 40, 0);
		let weekday = 5;
		let minutes = 16 * 60 + 40;
		let mode: 'post1' | 'post2' | 'pre' | 'night' = 'post1';

		const f = fakes({
			roster: async () => ['AAPL'],
			members: async () => [],
			funds: [],
			now: runningClock(() => nowMs),
			clock: () => ({ weekday, minutes }),
			quoteBatch: async (asked) => {
				f.calls.push(asked);
				return asked.map((a) => {
					if (mode === 'post1') {
						return {
							symbol: a.symbol,
							px: 341.9,
							pct: -0.14,
							change: -0.47,
							session: 'post' as const,
							lastClose: 342.37,
							closeDate: '2026-11-06',
							tradedAt: stampInstant('Nov 6, 2026 4:38 PM ET')
						};
					}
					if (mode === 'post2') {
						return {
							symbol: a.symbol,
							px: 343.0,
							pct: 0.18,
							change: 0.63,
							session: 'post' as const,
							lastClose: 342.37,
							closeDate: '2026-11-06',
							tradedAt: stampInstant('Nov 6, 2026 4:39 PM ET')
						};
					}
					if (mode === 'pre') {
						return {
							symbol: a.symbol,
							px: 345.0,
							pct: 0.77,
							change: 2.63,
							session: 'pre' as const,
							lastClose: 342.37,
							tradedAt: stampInstant('Nov 9, 2026 7:02 AM ET')
						};
					}
					return {
						symbol: a.symbol,
						px: 344.5,
						pct: 0.62,
						change: 2.13,
						session: 'night' as const,
						lastClose: 342.37,
						closeDate: '2026-11-09',
						tradedAt: stampInstant('Nov 9, 2026 9:15 PM ET')
					};
				});
			},
			join: async () => ({
				basis: 'previous',
				date: '2026-11-06',
				last: '2026-11-06',
				screened: () => ({ close: 344.17 })
			})
		});

		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		f.calls.length = 0;

		// Regular headline stays locked to the official close, never the after-hours print.
		expect(store.price('AAPL')).toMatchObject({
			px: 342.37,
			basis: 'close',
			closeDate: '2026-11-06',
			cadenceMs: 25_000
		});

		const tickUpdates: ApiPriceTick[][] = [];
		const extUpdates: ApiExtended[][] = [];
		const unsub = store.subscribe({
			symbols: ['AAPL'],
			hot: ['AAPL'],
			onTick: (t) => tickUpdates.push(t),
			onExtended: (e) => extUpdates.push(e)
		});

		// Seeded extendedTicksFor carries hot refreshMs (4s) and close-based move.
		expect(store.extendedTicksFor(['AAPL'])).toEqual([
			expect.objectContaining({
				symbol: 'AAPL',
				session: 'post',
				px: 341.9,
				change: -0.47,
				pct: -0.14,
				tradedAt: stampInstant('Nov 6, 2026 4:38 PM ET'),
				refreshMs: 4_000
			})
		]);

		// Tick 1 (unchanged print): hot sweep runs in post window, emits neither tick nor duplicate extended.
		nowMs += 200;
		store.tick();
		await new Promise((r) => setTimeout(r, 40));
		expect(store.status().hot.sweeps).toBe(1);
		expect(tickUpdates).toHaveLength(0);
		expect(extUpdates).toHaveLength(0);

		// Before 4s elapses: no second hot sweep yet.
		nowMs += 3_000;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(1);

		// At +4s with a new after-hours print: broadcasts onExtended, leaves regular close untouched.
		mode = 'post2';
		nowMs += 1_500;
		store.tick();
		await new Promise((r) => setTimeout(r, 40));
		expect(store.status().hot.sweeps).toBe(2);
		expect(tickUpdates).toHaveLength(0);
		expect(extUpdates).toHaveLength(1);
		expect(extUpdates[0][0]).toMatchObject({
			symbol: 'AAPL',
			session: 'post',
			px: 343.0,
			change: 0.63,
			pct: 0.18,
			tradedAt: stampInstant('Nov 6, 2026 4:39 PM ET'),
			refreshMs: 4_000
		});
		expect(store.price('AAPL')).toMatchObject({ px: 342.37, basis: 'close', closeDate: '2026-11-06' });

		// Pre-market window (Mon 9 Nov 2026 07:05 ET): hot sweep fires on tick().
		mode = 'pre';
		nowMs = Date.UTC(2026, 10, 9, 12, 5, 0);
		weekday = 1;
		minutes = 7 * 60 + 5;
		store.tick();
		await new Promise((r) => setTimeout(r, 40));
		expect(store.status().hot.sweeps).toBe(3);
		expect(extUpdates.at(-1)![0]).toMatchObject({
			symbol: 'AAPL',
			session: 'pre',
			px: 345.0,
			change: 2.63,
			pct: 0.77,
			refreshMs: 4_000
		});

		// Night window (Mon 9 Nov 2026 21:20 ET): hot sweep fires on tick().
		mode = 'night';
		nowMs = Date.UTC(2026, 10, 10, 2, 20, 0);
		weekday = 1;
		minutes = 21 * 60 + 20;
		store.tick();
		await new Promise((r) => setTimeout(r, 40));
		expect(store.status().hot.sweeps).toBe(4);
		expect(extUpdates.at(-1)![0]).toMatchObject({
			symbol: 'AAPL',
			session: 'night',
			px: 344.5,
			refreshMs: 4_000
		});
		expect(store.price('AAPL')!.basis).toBe('close');

		unsub();
	});

	it('backs off extended hot sweeps to 5 minutes when Nasdaq answers closed on a holiday', async () => {
		// Thursday 26 Nov 2026 07:00 ET (Thanksgiving holiday, inside pre-market clock window)
		let nowMs = Date.UTC(2026, 10, 26, 12, 0, 0);
		const f = fakes({
			roster: async () => ['S0'],
			members: async () => [],
			funds: [],
			now: runningClock(() => nowMs),
			clock: () => ({ weekday: 4, minutes: 7 * 60 }),
			quoteBatch: async (asked) => {
				f.calls.push(asked);
				return asked.map((a) => ({
					symbol: a.symbol,
					px: 100,
					pct: 0.5,
					session: 'closed' as const,
					lastClose: 100,
					closeDate: '2026-11-25'
				}));
			}
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');
		f.calls.length = 0;

		const unsub = store.subscribe({ symbols: ['S0'], hot: ['S0'], onTick: () => {} });

		// Initial extended-window probe runs immediately and sees session: 'closed'.
		nowMs += 200;
		store.tick();
		await new Promise((r) => setTimeout(r, 40));
		expect(store.status().hot.sweeps).toBe(1);
		expect(store.status().hot.last?.session).toBe('closed');

		// 4 s and 4m59s later: still backed off (no extra probes).
		nowMs += 4_500;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(1);

		nowMs += EXTENDED_CLOSED_PROBE_MS - 10_000;
		store.tick();
		await Promise.resolve();
		expect(store.status().hot.sweeps).toBe(1);

		// Past EXTENDED_CLOSED_PROBE_MS (5 min): probe runs again.
		nowMs += 10_000;
		store.tick();
		await new Promise((r) => setTimeout(r, 40));
		expect(store.status().hot.sweeps).toBe(2);

		unsub();
	});

	it('keeps regular close in #held via keepsClose while extracting live Night Session prints into #extended', async () => {
		let nowMs = Date.UTC(2026, 11, 11, 1, 30, 0); // Thu 10 Dec 2026 20:30 ET
		let minutes = 20 * 60 + 30;
		let rows = PAUSE_2030;

		const f = fakes({
			roster: async () => [...NIGHT_SYMBOLS],
			members: async () => [],
			funds: [],
			now: runningClock(() => nowMs),
			clock: () => ({ weekday: 4, minutes }),
			quoteBatch: async (asked) => parseWatchlist(asked.map((a) => a.symbol), rows),
			join: async () => ({
				basis: 'last',
				date: '2026-12-10',
				last: '2026-12-10',
				screened: (s) => (THURSDAY_CLOSE[s] ? { close: THURSDAY_CLOSE[s], pct: -3.09 } : undefined)
			})
		});
		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');

		expect(store.price('AAPL')).toMatchObject({
			px: 341.39,
			basis: 'close',
			closeDate: '2026-12-10'
		});
		expect(store.extendedTicksFor(['AAPL', 'KRUS'])).toEqual([]);

		const extSeen: ApiExtended[][] = [];
		const tickSeen: ApiPriceTick[][] = [];
		const unsub = store.subscribe({
			symbols: ['AAPL', 'KRUS'],
			hot: ['AAPL', 'KRUS'],
			onTick: (t) => tickSeen.push(t),
			onExtended: (e) => extSeen.push(e)
		});

		// Enter Night Session at 21:42 ET (Thu 10 Dec 2026 21:42 ET = 11 Dec 02:42 UTC).
		rows = NIGHT_2142;
		nowMs = Date.UTC(2026, 11, 11, 2, 42, 0);
		minutes = 21 * 60 + 42;
		await store.sweepHot();

		// Regular close in #held is 100% preserved by keepsClose (zero onTick churn).
		expect(store.price('AAPL')).toMatchObject({
			px: 341.39,
			basis: 'close',
			closeDate: '2026-12-10'
		});
		expect(tickSeen).toHaveLength(0);

		// AAPL traded at 9:42 PM ET -> extracted into #extended and broadcast with move vs 341.39 close.
		// KRUS last traded at 7:30 PM ET (outside night) -> rejected and absent.
		expect(extSeen).toHaveLength(1);
		expect(extSeen[0]).toEqual([
			expect.objectContaining({
				symbol: 'AAPL',
				session: 'night',
				px: 340.55,
				change: -0.84,
				pct: -0.25,
				tradedAt: stampInstant('Dec 10, 2026 9:42 PM ET'),
				refreshMs: 4_000
			})
		]);
		expect(store.extendedTicksFor(['AAPL', 'KRUS']).map((e) => e.symbol)).toEqual(['AAPL']);

		unsub();
	});

	it('emits session: closed on extended -> regular transition and drops expired prints in extendedTicksFor', async () => {
		// Mon 9 Nov 2026 09:28 ET (pre-market)
		let nowMs = Date.UTC(2026, 10, 9, 14, 28, 0);
		let minutes = 9 * 60 + 28;
		let isRegular = false;

		const f = fakes({
			roster: async () => ['AAPL'],
			members: async () => ['BRK/B'],
			funds: [],
			now: runningClock(() => nowMs),
			clock: () => ({ weekday: 1, minutes }),
			quoteBatch: async (asked) =>
				asked.map((a) =>
					isRegular
						? {
								symbol: a.symbol,
								px: 505,
								pct: 1,
								change: 5,
								volume: 10_000,
								session: 'regular' as const
							}
						: {
								symbol: a.symbol,
								px: 503,
								pct: 0.6,
								change: 3,
								session: 'pre' as const,
								lastClose: 500,
								closeDate: '2026-11-06',
								tradedAt: stampInstant('Nov 9, 2026 9:27 AM ET')
							}
				),
			join: async () => ({
				basis: 'previous',
				date: '2026-11-06',
				last: '2026-11-06',
				screened: () => ({ close: 495 })
			})
		});

		const store = new PriceStore({ ...config }, f.deps);
		await store.sweep('fast');

		const extSeen: ApiExtended[][] = [];
		const uGood = store.subscribe({
			symbols: ['BRK.B'],
			hot: ['BRK.B'],
			onTick: () => {},
			onExtended: (e) => extSeen.push(e)
		});
		const uBad = store.subscribe({
			symbols: ['BRK.B'],
			onTick: () => {},
			onExtended: () => {
				throw new Error('broken extended listener');
			}
		});

		expect(store.extendedTicksFor(['BRK.B', 'AAPL']).map((e) => e.symbol)).toEqual(['BRK.B', 'AAPL']);

		// Transition to regular session at 09:31 ET -> emits session: 'closed' once for BRK.B (despite throwing sibling).
		isRegular = true;
		nowMs = Date.UTC(2026, 10, 9, 14, 31, 0);
		minutes = 9 * 60 + 31;
		await store.sweepHot();
		expect(extSeen).toHaveLength(1);
		expect(extSeen[0]).toEqual([expect.objectContaining({ symbol: 'BRK.B', session: 'closed' })]);
		expect(extSeen[0][0].at).toBeGreaterThanOrEqual(nowMs);
		expect(store.extendedTicksFor(['BRK.B'])).toEqual([]);

		// Subsequent regular hot sweep does not emit a duplicate session: 'closed'.
		nowMs += 4_000;
		await store.sweepHot();
		expect(extSeen).toHaveLength(1);

		// AAPL was not in the hot sweep so it still holds Nov 9's pre print; advancing to next day drops it on read.
		nowMs = Date.UTC(2026, 10, 10, 12, 5, 0); // Tue 10 Nov 2026 07:05 ET
		expect(store.extendedTicksFor(['AAPL'])).toEqual([]);

		uBad();
		uGood();
	});

	it('module ticksFor, extendedTicksFor, and subscribe are safe no-ops under Vitest without an installed store', () => {
		setPriceStore(undefined);
		expect(ticksFor(['AAPL', 'SPY'])).toEqual([]);
		expect(extendedTicksFor(['AAPL', 'SPY'])).toEqual([]);
		const unsub = subscribe({ symbols: ['AAPL'], hot: ['AAPL'], onTick: () => {}, onExtended: () => {} });
		expect(() => unsub()).not.toThrow();
	});
});


