import { describe, expect, it } from 'vitest';
import { GateClosed } from './gate';
import { UpstreamError } from './http';
import { parseWatchlist } from './sources/nasdaq';
import { NIGHT_0132, NIGHT_2142, NIGHT_SYMBOLS, PAUSE_2030, THURSDAY_CLOSE } from './sources/nasdaqNight.fixture';
import {
	Lane,
	PriceStore,
	price,
	promote,
	ready,
	setPriceStore,
	status,
	storeConfig,
	type StoreDeps
} from './prices';

describe('storeConfig', () => {
	it('takes the default cadences with nothing set', () => {
		expect(storeConfig({})).toEqual({
			fastMs: 20_000,
			slowMs: 300_000,
			outsideMs: 0,
			share: 0.5
		});
	});

	it('reads the cadences', () => {
		expect(
			storeConfig({
				PRICE_STORE_FAST_MS: '15000',
				PRICE_STORE_SLOW_MS: '600000',
				PRICE_STORE_GATE_SHARE: '0.4'
			})
		).toMatchObject({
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
					PRICE_STORE_FAST_MS: '20s',
					PRICE_STORE_SLOW_MS: '100',
					PRICE_STORE_GATE_SHARE: '2',
					PRICE_STORE_OUTSIDE_MS: '10'
				},
				warn
			)
		).toEqual({ fastMs: 20_000, slowMs: 300_000, outsideMs: 0, share: 0.5 });
		expect(warnings).toHaveLength(4);
		expect(warnings).toContainEqual(
			expect.stringMatching(/^PRICE_STORE_FAST_MS must be .* not "20s"; using 20000$/)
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
	fastMs: 20_000,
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

