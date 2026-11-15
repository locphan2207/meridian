import { describe, expect, it } from 'vitest';

import { barScale, fromBound, MIN_SIDE } from './overview';

const close = (a: number | undefined, b: number) => expect(a).toBeCloseTo(b, 2);

describe('barScale', () => {
	it('draws the board’s AAPL: zero at 12%, a year 88%, every row on one scale', () => {
		const s = barScale([0.97, 3.11, 3.48, 16, 19, 28.93, -0.18]);
		close(s.zero, 12);
		const year = s.place(28.93)!;
		close(year.left, 12);
		close(year.width, 88);
		close(s.place(0.97)!.width, 2.95);
		close(s.place(16)!.width, 48.67);
		const rel = s.place(-0.18)!;
		expect(rel.side).toBe('down');
		close(rel.width, 0.55);
		// A fall ends at zero and extends left of it.
		close(rel.left + rel.width, 12);
	});

	it('measures a point the same length on both sides', () => {
		const s = barScale([10, -10]);
		close(s.zero, 50);
		close(s.place(10)!.width, 50);
		close(s.place(-5)!.width, 25);
		close(s.place(-5)!.left, 25);
	});

	it('places zero by the largest fall’s share of the span', () => {
		const s = barScale([30, -10]);
		close(s.zero, 25);
		close(s.place(30)!.width, 75);
		close(s.place(-10)!.width, 25);
		close(s.place(-10)!.left, 0);
	});

	it('keeps room on the quiet side, and sets the scale by the side that needs it', () => {
		const falling = barScale([-40, -2, 1]);
		close(falling.zero, (1 - MIN_SIDE) * 100);
		close(falling.place(-40)!.width, 88);
		close(falling.place(-40)!.left, 0);
		close(falling.place(1)!.width, 2.2);

		const flat = barScale([2, 3]);
		close(flat.zero, MIN_SIDE * 100);
		close(flat.place(3)!.width, 88);
	});

	it('gives a row with no value no bar, and leaves it out of the scale', () => {
		const s = barScale([undefined, 5, Number.NaN]);
		expect(s.place(undefined)).toBeUndefined();
		expect(s.place(Number.NaN)).toBeUndefined();
		close(s.place(5)!.width, 88);
	});

	it('scales nothing when nothing moved or nothing answered', () => {
		expect(barScale([]).place(undefined)).toBeUndefined();
		expect(barScale([undefined]).place(0)).toEqual({ left: 12, width: 0, side: 'up' });
		expect(barScale([0, 0]).place(0)!.width).toBe(0);
	});
});

describe('fromBound', () => {
	it('is the price’s distance from the bound, in percent of the bound', () => {
		close(fromBound(358.33, 243.42), 47.21);
		close(fromBound(358.33, 359.37), -0.29);
		expect(fromBound(100, 100)).toBe(0);
	});

	it('is absent when either side is, or the bound is no price', () => {
		expect(fromBound(undefined, 100)).toBeUndefined();
		expect(fromBound(100, undefined)).toBeUndefined();
		expect(fromBound(100, 0)).toBeUndefined();
		expect(fromBound(100, -3)).toBeUndefined();
		expect(fromBound(Number.NaN, 100)).toBeUndefined();
	});
});
