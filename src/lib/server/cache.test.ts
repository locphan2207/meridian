import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	cached,
	cacheStats,
	clearCache,
	createCache,
	estimateBytes,
	held,
	MAX_BYTES,
	MAX_ENTRIES
} from './cache';

beforeEach(() => {
	clearCache();
	vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => vi.useRealTimers());

describe('cached: a ttl that depends on the answer', () => {
	const ttl = (v: { partial: boolean }) => (v.partial ? 1_000 : 60_000);

	it('holds a partial answer briefly and a whole one for its full span', async () => {
		let calls = 0;
		const load = (partial: boolean) => async () => (calls++, { partial });

		await cached('a', { ttl }, load(true));
		vi.advanceTimersByTime(999);
		await cached('a', { ttl }, load(false));
		expect(calls).toBe(1);

		vi.advanceTimersByTime(1);
		await cached('a', { ttl }, load(false));
		expect(calls).toBe(2);

		vi.advanceTimersByTime(59_999);
		await cached('a', { ttl }, load(false));
		expect(calls).toBe(2);
	});

	it('does not store a failure, and serves the last good value through one', async () => {
		await cached('b', { ttl: 1_000 }, async () => 'good');
		vi.advanceTimersByTime(1_000);
		await expect(cached('b', { ttl: 1_000 }, () => Promise.reject(new Error('403')))).resolves.toBe(
			'good'
		);
		await expect(cached('c', { ttl: 1_000 }, () => Promise.reject(new Error('403')))).rejects.toThrow(
			'403'
		);
		await expect(cached('c', { ttl: 1_000 }, async () => 'answered')).resolves.toBe('answered');
	});
});

describe('held: what is there, or nothing, never a read', () => {
	beforeEach(() => clearCache());

	it('answers nothing before a read and the value after, stale included', async () => {
		vi.useFakeTimers();
		expect(held('h')).toBeUndefined();
		await cached('h', { ttl: 1_000 }, async () => ['roster']);
		vi.advanceTimersByTime(60_000);
		expect(held('h')).toEqual(['roster']);
		vi.useRealTimers();
	});
});

describe('estimateBytes', () => {
	it('scales with string length, typed arrays, and large sampled arrays/objects', () => {
		expect(estimateBytes('x'.repeat(1000))).toBeGreaterThan(estimateBytes('x'.repeat(10)));
		expect(estimateBytes(new Uint8Array(4096))).toBeGreaterThanOrEqual(4096);
		expect(estimateBytes(new ArrayBuffer(2048))).toBeGreaterThanOrEqual(2048);

		const bars400 = Array.from({ length: 400 }, (_, i) => ({
			date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
			open: 100 + i,
			high: 105 + i,
			low: 95 + i,
			close: 102 + i,
			volume: 1_000_000
		}));
		const bars40 = bars400.slice(0, 40);
		expect(estimateBytes(bars400)).toBeGreaterThan(estimateBytes(bars40) * 8);

		const bigMap: Record<string, number> = {};
		for (let i = 0; i < 200; i++) bigMap[`SYM${i}`] = i;
		expect(estimateBytes(bigMap)).toBeGreaterThan(estimateBytes({ SYM0: 0 }) * 20);
	});

	it('handles circular references, Maps, Sets, Dates, and RegExps safely', () => {
		const cycle: Record<string, unknown> = { label: 'self' };
		cycle.self = cycle;
		expect(estimateBytes(cycle)).toBeGreaterThan(0);

		const m = new Map<string, number>([
			['a', 1],
			['b', 2]
		]);
		const s = new Set(['alpha', 'beta']);
		expect(estimateBytes(m)).toBeGreaterThan(48);
		expect(estimateBytes(s)).toBeGreaterThan(48);
		expect(estimateBytes(new Date())).toBe(48);
		expect(estimateBytes(/abc/i)).toBeGreaterThan(64);
	});
});

describe('bounds: MAX_ENTRIES and MAX_BYTES', () => {
	it('defaults to 600 entries and 48 MiB', () => {
		expect(MAX_ENTRIES).toBe(600);
		expect(MAX_BYTES).toBe(48 * 1024 * 1024);
		expect(cacheStats()).toEqual({
			entries: 0,
			bytes: 0,
			maxEntries: 600,
			maxBytes: 48 * 1024 * 1024
		});
	});

	it('evicts the oldest entry once MAX_ENTRIES (600) is exceeded', async () => {
		for (let i = 0; i < MAX_ENTRIES + 5; i++) {
			await cached(`k${i}`, { ttl: 60_000 }, async () => i);
		}
		expect(cacheStats().entries).toBe(MAX_ENTRIES);
		expect(held('k0')).toBeUndefined();
		expect(held('k4')).toBeUndefined();
		expect(held('k5')).toBe(5);
		expect(held(`k${MAX_ENTRIES + 4}`)).toBe(MAX_ENTRIES + 4);
	});

	it('evicts least-recently-written entries when refreshing moves a key to the tail', async () => {
		const c = createCache({ maxEntries: 3, maxBytes: 1_000_000 });
		await c.cached('a', { ttl: 1_000 }, async () => 1);
		await c.cached('b', { ttl: 1_000 }, async () => 2);
		await c.cached('c', { ttl: 1_000 }, async () => 3);

		// Expire and rewrite 'a' so 'b' becomes the oldest.
		vi.advanceTimersByTime(1_000);
		await c.cached('a', { ttl: 1_000 }, async () => 10);
		await c.cached('d', { ttl: 1_000 }, async () => 4);

		expect(c.stats().entries).toBe(3);
		expect(c.held('b')).toBeUndefined();
		expect(c.held('a')).toBe(10);
		expect(c.held('c')).toBe(3);
		expect(c.held('d')).toBe(4);
	});

	it('evicts oldest entries when the byte budget is exceeded even below maxEntries', async () => {
		const c = createCache({ maxEntries: 100, maxBytes: 2_500 });
		// Each ~500-char string is ~1,100 bytes with entry overhead.
		const chunk = 'x'.repeat(500);
		await c.cached('first', { ttl: 60_000 }, async () => chunk);
		await c.cached('second', { ttl: 60_000 }, async () => chunk);
		expect(c.stats().entries).toBe(2);
		expect(c.stats().bytes).toBeLessThanOrEqual(2_500);

		await c.cached('third', { ttl: 60_000 }, async () => chunk);
		expect(c.held('first')).toBeUndefined();
		expect(c.held('second')).toBe(chunk);
		expect(c.held('third')).toBe(chunk);
		expect(c.stats().entries).toBe(2);
		expect(c.stats().bytes).toBeLessThanOrEqual(2_500);
	});

	it('keeps a single oversized entry on arrival, then evicts it once another entry arrives', async () => {
		const c = createCache({ maxEntries: 100, maxBytes: 1_000 });
		const big = 'b'.repeat(2_000);
		await c.cached('huge', { ttl: 60_000 }, async () => big);

		expect(c.stats().entries).toBe(1);
		expect(c.held('huge')).toBe(big);
		expect(c.stats().bytes).toBeGreaterThan(1_000);

		await c.cached('small', { ttl: 60_000 }, async () => 'ok');
		expect(c.held('huge')).toBeUndefined();
		expect(c.held('small')).toBe('ok');
		expect(c.stats().entries).toBe(1);
		expect(c.stats().bytes).toBeLessThanOrEqual(1_000);
	});

	it('updates totalBytes accurately when replacing an existing key without leaking bytes', async () => {
		const c = createCache({ maxEntries: 100, maxBytes: 100_000 });
		await c.cached('k', { ttl: 1_000 }, async () => 'a'.repeat(500));
		const afterLarge = c.stats().bytes;
		expect(afterLarge).toBeGreaterThan(1_000);

		vi.advanceTimersByTime(1_000);
		await c.cached('k', { ttl: 1_000 }, async () => 'tiny');
		const afterSmall = c.stats().bytes;
		expect(afterSmall).toBeLessThan(200);

		// Repeated identical refreshes must not drift totalBytes.
		for (let i = 0; i < 10; i++) {
			vi.advanceTimersByTime(1_000);
			await c.cached('k', { ttl: 1_000 }, async () => 'tiny');
		}
		expect(c.stats().entries).toBe(1);
		expect(c.stats().bytes).toBe(afterSmall);
	});

	it('resets entries and bytes to zero on clearCache()', async () => {
		await cached('x', { ttl: 60_000 }, async () => 'payload'.repeat(100));
		expect(cacheStats().entries).toBe(1);
		expect(cacheStats().bytes).toBeGreaterThan(0);

		clearCache();
		expect(cacheStats().entries).toBe(0);
		expect(cacheStats().bytes).toBe(0);
	});
});
