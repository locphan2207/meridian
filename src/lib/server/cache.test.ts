import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cached, clearCache, held } from './cache';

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
