import { describe, expect, it } from 'vitest';
import { capAt, sharesOf } from './marketCap';

describe('sharesOf', () => {
	it('recovers Nasdaq share count from a cap and the price it was stated at', () => {
		// The screener feed's AAPL row, 15 Dec 2026 close (#405).
		expect(sharesOf(4_761_178_788_660, 327.63)).toBe(14_532_182_000);
		// The quote summary's, at a pre-market trade: the same count.
		expect(sharesOf(4_754_203_341_300, 327.15)).toBe(14_532_182_000);
	});

	it('is absent without a positive cap and price', () => {
		expect(sharesOf(undefined, 327.63)).toBeUndefined();
		expect(sharesOf(4e12, undefined)).toBeUndefined();
		expect(sharesOf(0, 327.63)).toBeUndefined();
		expect(sharesOf(4e12, 0)).toBeUndefined();
		expect(sharesOf(4e12, Number.NaN)).toBeUndefined();
		expect(sharesOf(-1, 2)).toBeUndefined();
	});
});

describe('capAt', () => {
	it('prices the share count at the price on screen', () => {
		expect(capAt(14_532_182_000, 327.68)).toBe(4_761_905_397_760);
	});

	it('agrees with the feed at the feed’s own close', () => {
		const shares = sharesOf(4_761_178_788_660, 327.63);
		expect(capAt(shares, 327.63)).toBe(4_761_178_788_660);
	});

	it('is absent without shares or a price — never a stale figure or a zero', () => {
		expect(capAt(undefined, 327.68)).toBeUndefined();
		expect(capAt(14_532_182_000, undefined)).toBeUndefined();
		expect(capAt(0, 327.68)).toBeUndefined();
		expect(capAt(14_532_182_000, 0)).toBeUndefined();
	});
});
