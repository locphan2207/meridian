import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiExtended, ApiPriceTick } from '$lib/data/api';
import { stampInstant } from '$lib/domain/extendedPrint';
import { STREAM_COALESCE_MS, STREAM_HEARTBEAT_MS } from '$lib/domain/priceStream';
import { PriceStore, setPriceStore, type StoreDeps } from '$lib/server/prices';
import { GET, _MAX_STREAMS_PER_IP, _resetStreamCountsForTest } from './+server';

const decoder = new TextDecoder();

function makeStore(
	quotes: Record<string, { px: number; pct: number; change?: number; volume?: number }>,
	overrides: Partial<StoreDeps> = {}
) {
	const liveQuotes = { ...quotes };
	const deps: StoreDeps = {
		roster: async () => Object.keys(liveQuotes).filter((s) => s !== 'SPY'),
		members: async () => ['BRK/B'],
		funds: ['SPY'],
		quoteBatch: async (asked) =>
			asked
				.filter((a) => liveQuotes[a.symbol])
				.map((a) => ({
					symbol: a.symbol,
					...liveQuotes[a.symbol],
					session: 'regular' as const
				})),
		assetClass: async () => 'stocks',
		join: async () => ({ screened: () => undefined }),
		refusal: () => undefined,
		refuses: () => false,
		now: () => Date.now(),
		clock: () => ({ weekday: 3, minutes: 11 * 60 }),
		log: () => {},
		...overrides
	};
	const store = new PriceStore(
		{ hotMs: 4_000, fastMs: 25_000, slowMs: 300_000, outsideMs: 0, share: 1 },
		deps
	);
	return { store, liveQuotes };
}

interface CallOpts {
	query?: string;
	ip?: string | (() => string);
	signal?: AbortSignal;
}

function callGet(opts: CallOpts = {}): Promise<Response> {
	const url = new URL(`https://meridianstock.app/api/stream${opts.query ? `?${opts.query}` : ''}`);
	const request = new Request(url, { method: 'GET', signal: opts.signal });
	const event = {
		request,
		url,
		getClientAddress:
			typeof opts.ip === 'function' ? opts.ip : () => opts.ip ?? '203.0.113.10'
	} as unknown as Parameters<typeof GET>[0];
	return Promise.resolve(GET(event));
}

async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string | null> {
	const { done, value } = await reader.read();
	if (done || !value) return null;
	return decoder.decode(value);
}

beforeEach(() => {
	_resetStreamCountsForTest();
	setPriceStore(undefined);
});

afterEach(() => {
	vi.useRealTimers();
	_resetStreamCountsForTest();
	setPriceStore(undefined);
});

describe('GET /api/stream', () => {
	it('rejects missing, malformed, oversized, or non-subset hot queries with 404 JSON', async () => {
		const eightyOne = Array.from({ length: 81 }, (_, i) => {
			const a = String.fromCharCode(65 + Math.floor(i / 26));
			const b = String.fromCharCode(65 + (i % 26));
			return `${a}${b}`;
		}).join(',');
		const ten = 'AA,BB,CC,DD,EE,FF,GG,HH,II,JJ';
		const nineHot = 'AA,BB,CC,DD,EE,FF,GG,HH,II';

		for (const query of [
			'',
			'symbols=',
			'symbols=BAD!!',
			'symbols=NVDA&hot=SPY',
			`symbols=${eightyOne}`,
			`symbols=${ten}&hot=${nineHot}`
		]) {
			const res = await callGet({ query });
			expect(res.status, `query=${query}`).toBe(404);
			const body = await res.json();
			expect(typeof body.error).toBe('string');
		}
	});

	it('returns SSE headers and immediately pushes initial seed ticks with hot refreshMs', async () => {
		const { store } = makeStore({
			NVDA: { px: 140.5, pct: 2.1, change: 2.89, volume: 20_000_000 },
			SPY: { px: 600, pct: 0.5, change: 3, volume: 40_000_000 },
			'BRK/B': { px: 500, pct: 1, change: 5, volume: 1_000_000 }
		});
		await store.sweep('fast');
		setPriceStore(store);

		const res = await callGet({ query: 'symbols=NVDA,SPY,BRK.B&hot=NVDA,SPY' });
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
		expect(res.headers.get('cache-control')).toBe('private, no-cache, no-store, no-transform');
		expect(res.headers.get('x-accel-buffering')).toBe('no');

		// Hot pool is registered immediately on connect.
		expect(store.status().hot.pool).toBe(2);

		const reader = res.body!.getReader();
		const first = await readChunk(reader);
		expect(first).toMatch(/^event: tick\ndata: \[.*\]\n\n$/);
		const ticks = JSON.parse(first!.split('\n')[1].slice('data: '.length)) as ApiPriceTick[];
		expect(ticks.map((t) => [t.symbol, t.px, t.refreshMs])).toEqual([
			['NVDA', 140.5, 4_000],
			['SPY', 600, 4_000],
			['BRK.B', 500, 25_000]
		]);

		await reader.cancel();
		expect(store.status().hot.pool).toBe(0);
	});

	it('flushes SSE headers immediately with a keepalive comment when no requested symbols are held yet', async () => {
		const { store } = makeStore({});
		await store.sweep('fast');
		setPriceStore(store);

		const res = await callGet({ query: 'symbols=ZZZZ' });
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');

		const reader = res.body!.getReader();
		const first = await readChunk(reader);
		expect(first).toBe(': ping\n\n');
		await reader.cancel();
	});

	it('coalesces burst updates within 500 ms (latest per symbol wins) and sends 20 s heartbeats', async () => {
		const { store, liveQuotes } = makeStore({
			NVDA: { px: 140, pct: 1, change: 1.4 },
			SPY: { px: 600, pct: 0.5, change: 3 }
		});
		await store.sweep('fast');
		setPriceStore(store);

		vi.useFakeTimers();
		vi.advanceTimersByTime(1_000);

		const res = await callGet({ query: 'symbols=NVDA,SPY&hot=NVDA,SPY' });
		const reader = res.body!.getReader();

		// Drain initial seed frame.
		const seed = await readChunk(reader);
		expect(seed).toContain('"symbol":"NVDA"');

		// Trigger two hot updates within the 500 ms coalesce window:
		// NVDA moves twice (141 then 142), SPY moves once (601).
		liveQuotes.NVDA = { px: 141, pct: 1.7, change: 2.4 };
		await store.sweepHot();
		vi.advanceTimersByTime(200);
		liveQuotes.NVDA = { px: 142, pct: 2.4, change: 3.4 };
		liveQuotes.SPY = { px: 601, pct: 0.67, change: 4 };
		await store.sweepHot();

		// Still inside the 500 ms window -> advance remaining 300 ms to flush one coalesced frame.
		const nextFramePromise = readChunk(reader);
		vi.advanceTimersByTime(STREAM_COALESCE_MS - 200);
		const coalesced = await nextFramePromise;
		expect(coalesced).toMatch(/^event: tick\n/);
		const ticks = JSON.parse(coalesced!.split('\n')[1].slice('data: '.length)) as ApiPriceTick[];
		expect(ticks).toHaveLength(2);
		expect(ticks.find((t) => t.symbol === 'NVDA')?.px).toBe(142);
		expect(ticks.find((t) => t.symbol === 'SPY')?.px).toBe(601);

		// Advance to the 20 s heartbeat.
		const pingPromise = readChunk(reader);
		vi.advanceTimersByTime(STREAM_HEARTBEAT_MS);
		expect(await pingPromise).toBe(': ping\n\n');

		await reader.cancel();
	});

	it('enforces per-IP stream cap (429), isolates other IPs, tolerates getClientAddress errors, and releases slots on abort/cancel', async () => {
		const { store } = makeStore({ NVDA: { px: 140, pct: 1 } });
		await store.sweep('fast');
		setPriceStore(store);

		const open: { res: Response; ac: AbortController }[] = [];
		for (let i = 0; i < _MAX_STREAMS_PER_IP; i++) {
			const ac = new AbortController();
			const res = await callGet({ query: 'symbols=NVDA&hot=NVDA', ip: '198.51.100.5', signal: ac.signal });
			expect(res.status).toBe(200);
			open.push({ res, ac });
		}

		// 13th stream from same IP is rejected with 429 rate_limited.
		const limited = await callGet({ query: 'symbols=NVDA&hot=NVDA', ip: '198.51.100.5' });
		expect(limited.status).toBe(429);
		expect(limited.headers.get('cache-control')).toBe('no-store');
		expect(await limited.json()).toEqual({ error: 'too many open streams', code: 'rate_limited' });

		// A different IP is still allowed.
		const other = await callGet({ query: 'symbols=NVDA', ip: '198.51.100.99' });
		expect(other.status).toBe(200);
		await other.body!.cancel();

		// Missing / throwing getClientAddress falls back cleanly to 'unknown'.
		const fallback = await callGet({
			query: 'symbols=NVDA',
			ip: () => {
				throw new Error('no client address');
			}
		});
		expect(fallback.status).toBe(200);
		await fallback.body!.cancel();

		// Aborting one stream (and also cancelling its body — idempotent) frees exactly one slot.
		open[0].ac.abort();
		await open[0].res.body!.cancel().catch(() => {});

		const replacement = await callGet({ query: 'symbols=NVDA&hot=NVDA', ip: '198.51.100.5' });
		expect(replacement.status).toBe(200);
		const stillLimited = await callGet({ query: 'symbols=NVDA', ip: '198.51.100.5' });
		expect(stillLimited.status).toBe(429);

		// Clean up all remaining streams and verify hot pool returns to 0.
		await replacement.body!.cancel();
		for (const item of open.slice(1)) {
			item.ac.abort();
			await item.res.body!.cancel().catch(() => {});
		}
		expect(store.status().hot.pool).toBe(0);
	});

	it('releases the per-IP slot and does not subscribe if the client aborts while waiting for prices.ready()', async () => {
		const { store } = makeStore({ NVDA: { px: 140, pct: 1 } });
		// Note: fast sweep has NOT run yet, so store.ready() is still pending.
		setPriceStore(store);

		const ac = new AbortController();
		const pendingReq = callGet({ query: 'symbols=NVDA&hot=NVDA', ip: '198.51.100.77', signal: ac.signal });
		await Promise.resolve();
		ac.abort();

		const abortedRes = await pendingReq;
		expect(abortedRes.status).toBe(499);
		expect(store.status().hot.pool).toBe(0);

		// Now finish boot and verify all MAX_STREAMS_PER_IP slots are still free for that IP.
		await store.sweep('fast');
		const streams: Response[] = [];
		for (let i = 0; i < _MAX_STREAMS_PER_IP; i++) {
			const res = await callGet({ query: 'symbols=NVDA', ip: '198.51.100.77' });
			expect(res.status).toBe(200);
			streams.push(res);
		}
		for (const res of streams) await res.body!.cancel();
	});

	it('seeds initial event: extended alongside event: tick and coalesces extended bursts in 500 ms', async () => {
		// Friday 6 Nov 2026 16:40 ET
		vi.useFakeTimers();
		vi.setSystemTime(Date.UTC(2026, 10, 6, 21, 40, 0));
		let phase: 'seed' | 'move1' | 'move2' | 'open' = 'seed';

		const deps: StoreDeps = {
			roster: async () => ['NVDA'],
			members: async () => ['BRK/B'],
			funds: ['SPY'],
			quoteBatch: async (asked) =>
				asked.map((a) => {
					if (phase === 'open') {
						return {
							symbol: a.symbol,
							px: a.symbol === 'NVDA' ? 145 : 602,
							pct: 1.5,
							change: 2,
							volume: 500_000,
							session: 'regular' as const
						};
					}
					if (a.symbol === 'NVDA') {
						const px = phase === 'seed' ? 141.5 : phase === 'move1' ? 142.0 : 142.75;
						const stamp =
							phase === 'seed'
								? 'Nov 6, 2026 4:38 PM ET'
								: phase === 'move1'
									? 'Nov 6, 2026 4:39 PM ET'
									: 'Nov 6, 2026 4:40 PM ET';
						return {
							symbol: 'NVDA',
							px,
							pct: ((px - 140) / 140) * 100,
							change: px - 140,
							session: 'post' as const,
							lastClose: 140,
							closeDate: '2026-11-06',
							tradedAt: stampInstant(stamp)
						};
					}
					if (a.symbol === 'SPY') {
						const px = phase === 'move2' ? 601.25 : 600.5;
						return {
							symbol: 'SPY',
							px,
							pct: ((px - 600) / 600) * 100,
							change: px - 600,
							session: 'post' as const,
							lastClose: 600,
							closeDate: '2026-11-06',
							tradedAt: stampInstant('Nov 6, 2026 4:39 PM ET')
						};
					}
					return {
						symbol: 'BRK/B',
						px: 501.5,
						pct: 0.3,
						change: 1.5,
						session: 'post' as const,
						lastClose: 500,
						closeDate: '2026-11-06',
						tradedAt: stampInstant('Nov 6, 2026 4:38 PM ET')
					};
				}),
			assetClass: async () => 'stocks',
			join: async () => ({
				basis: 'previous',
				date: '2026-11-06',
				last: '2026-11-06',
				screened: (s) => (s === 'NVDA' ? { close: 138 } : { close: 495 })
			}),
			refusal: () => undefined,
			refuses: () => false,
			now: () => Date.now(),
			clock: () => ({ weekday: 5, minutes: phase === 'open' ? 9 * 60 + 31 : 16 * 60 + 40 }),
			log: () => {}
		};

		const store = new PriceStore(
			{ hotMs: 4_000, fastMs: 25_000, slowMs: 300_000, outsideMs: 0, share: 1 },
			deps
		);
		const fastSweep = store.sweep('fast');
		await vi.advanceTimersByTimeAsync(500);
		await fastSweep;
		setPriceStore(store);

		const res = await callGet({ query: 'symbols=NVDA,SPY,BRK.B&hot=NVDA,SPY' });
		expect(res.status).toBe(200);
		const reader = res.body!.getReader();

		// First frame: event: tick (regular closes)
		const tickSeed = await readChunk(reader);
		expect(tickSeed).toMatch(/^event: tick\ndata: \[.*\]\n\n$/);
		const seedTicks = JSON.parse(tickSeed!.split('\n')[1].slice('data: '.length)) as ApiPriceTick[];
		expect(seedTicks.map((t) => [t.symbol, t.px, t.basis])).toEqual([
			['NVDA', 140, 'close'],
			['SPY', 600, 'close'],
			['BRK.B', 500, 'close']
		]);

		// Second frame: event: extended (hot symbols get 4s refreshMs, non-hot fast gets 25s)
		const extSeed = await readChunk(reader);
		expect(extSeed).toMatch(/^event: extended\ndata: \[.*\]\n\n$/);
		const seedExt = JSON.parse(extSeed!.split('\n')[1].slice('data: '.length)) as ApiExtended[];
		expect(seedExt.map((e) => [e.symbol, e.session, e.px, e.refreshMs])).toEqual([
			['NVDA', 'post', 141.5, 4_000],
			['SPY', 'post', 600.5, 4_000],
			['BRK.B', 'post', 501.5, 25_000]
		]);

		// Two extended hot updates within 500 ms -> coalesced into one event: extended frame (latest wins).
		phase = 'move1';
		await store.sweepHot();
		vi.advanceTimersByTime(200);
		phase = 'move2';
		await store.sweepHot();

		const coalescedPromise = readChunk(reader);
		vi.advanceTimersByTime(STREAM_COALESCE_MS - 200);
		const coalesced = await coalescedPromise;
		expect(coalesced).toMatch(/^event: extended\ndata: \[.*\]\n\n$/);
		const extBatch = JSON.parse(coalesced!.split('\n')[1].slice('data: '.length)) as ApiExtended[];
		expect(extBatch).toHaveLength(2);
		expect(extBatch.find((e) => e.symbol === 'NVDA')?.px).toBe(142.75);
		expect(extBatch.find((e) => e.symbol === 'SPY')?.px).toBe(601.25);

		// Transition to regular open -> flushes both event: tick (live) and event: extended (closed).
		phase = 'open';
		await store.sweepHot();

		const tickFramePromise = readChunk(reader);
		vi.advanceTimersByTime(STREAM_COALESCE_MS);
		const openTickFrame = await tickFramePromise;
		expect(openTickFrame).toMatch(/^event: tick\n/);
		const openExtFrame = await readChunk(reader);
		expect(openExtFrame).toMatch(/^event: extended\n/);
		const closedBatch = JSON.parse(openExtFrame!.split('\n')[1].slice('data: '.length)) as ApiExtended[];
		expect(closedBatch.map((e) => [e.symbol, e.session])).toEqual([
			['NVDA', 'closed'],
			['SPY', 'closed']
		]);

		await reader.cancel();
		expect(store.status().hot.pool).toBe(0);
	});
});
