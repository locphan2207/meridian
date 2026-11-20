import { describe, expect, it } from 'vitest';
import { PARTIAL_BASE_MS, partialRetryDelay } from './partialBackoff';

const CAP = 15 * 60_000;

describe('partialRetryDelay', () => {
	it('keeps the first retry as quick as the base', () => {
		expect(partialRetryDelay(1, CAP)).toBe(PARTIAL_BASE_MS);
	});
	it('doubles with each further consecutive partial', () => {
		expect([1, 2, 3, 4, 5].map((n) => partialRetryDelay(n, CAP) / 60_000)).toEqual([1, 2, 4, 8, 15]);
	});
	it('never exceeds the cap, however long the outage', () => {
		expect(partialRetryDelay(6, CAP)).toBe(CAP);
		expect(partialRetryDelay(1000, CAP)).toBe(CAP);
	});
	it('treats a count below one as the first', () => {
		expect(partialRetryDelay(0, CAP)).toBe(PARTIAL_BASE_MS);
		expect(partialRetryDelay(-3, CAP)).toBe(PARTIAL_BASE_MS);
	});
});
