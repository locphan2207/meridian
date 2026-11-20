import { describe, expect, it } from 'vitest';
import { extendedTick } from './extendedTick';

const post = (px?: number) => ({ session: 'post', px });

describe('extendedTick', () => {
	it('flashes a new price in the same session, up or down, with a new seq', () => {
		expect(extendedTick(post(10), post(10.5), undefined)).toEqual({ dir: 'up', seq: 1 });
		expect(extendedTick(post(10.5), post(10.25), { dir: 'up', seq: 1 })).toEqual({ dir: 'down', seq: 2 });
	});

	it('does not flash the same answer written twice — the early landing, then the whole pass', () => {
		const landed = extendedTick(post(10), post(10.5), undefined);
		expect(extendedTick(post(10.5), post(10.5), landed)).toBe(landed);
	});

	it('keeps the tick it had for a first print, a changed session or an answer with no price', () => {
		const prev = { dir: 'up' as const, seq: 3 };
		expect(extendedTick(undefined, post(10), prev)).toBe(prev);
		expect(extendedTick(post(10), { session: 'pre', px: 11 }, prev)).toBe(prev);
		expect(extendedTick(post(10), post(undefined), prev)).toBe(prev);
		expect(extendedTick(post(10), { session: 'closed' }, undefined)).toBeUndefined();
	});
});
