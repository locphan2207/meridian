import { describe, expect, it } from 'vitest';

import { rangePosition, rangePositionLabel } from './weekRange';

describe('rangePosition', () => {
	it('is the price’s fraction of the way from low to high', () => {
		expect(rangePosition(301, 243, 359)).toBeCloseTo(0.5);
		expect(rangePosition(243, 243, 359)).toBe(0);
		expect(rangePosition(359, 243, 359)).toBe(1);
		expect(rangePosition(358.32, 243.42, 359.37)).toBeCloseTo(0.991, 3);
	});

	it('clamps a price that has broken out of the range to its ends', () => {
		expect(rangePosition(380, 243, 359)).toBe(1);
		expect(rangePosition(200, 243, 359)).toBe(0);
	});

	it('is absent when any input is, never the middle of the bar', () => {
		expect(rangePosition(undefined, 243, 359)).toBeUndefined();
		expect(rangePosition(300, undefined, 359)).toBeUndefined();
		expect(rangePosition(300, 243, undefined)).toBeUndefined();
	});

	it('is absent for a range with no width or the wrong way round', () => {
		expect(rangePosition(10, 10, 10)).toBeUndefined();
		expect(rangePosition(10, 12, 9)).toBeUndefined();
		expect(rangePosition(Number.NaN, 9, 12)).toBeUndefined();
	});
});

describe('rangePositionLabel', () => {
	it('states the position as a whole percent with both ends', () => {
		expect(rangePositionLabel(0.991, '243.42', '359.37')).toBe(
			'The price is at 99% of its 52-week range, 243.42 to 359.37'
		);
	});

	it('names the range alone when there is no price to place', () => {
		expect(rangePositionLabel(undefined, '243.42', '359.37')).toBe('52-week range 243.42 to 359.37');
	});
});
