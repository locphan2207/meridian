import { describe, expect, it } from 'vitest';
import { wholeInside, type Box } from './stripFit';

const strip: Box = { left: 600, right: 1000, top: 10, bottom: 34 };
const at = (left: number, width: number, top = 10): Box => ({ left, right: left + width, top, bottom: top + 24 });

describe('wholeInside', () => {
	it('counts every item when all four sit on the line', () => {
		const items = [at(640, 80), at(736, 80), at(832, 72), at(920, 80)];
		expect(wholeInside(items, strip)).toBe(4);
	});

	it('drops the items that wrapped below the line, from the end', () => {
		const items = [at(760, 80), at(856, 80), at(920, 72, 58), at(912, 80, 58)];
		expect(wholeInside(items, strip)).toBe(2);
	});

	it('drops the first item too when it runs past the left edge', () => {
		expect(wholeInside([at(560, 80), at(920, 80, 58)], strip)).toBe(0);
	});

	it('is a prefix: an item after a dropped one is dropped even if it lands inside', () => {
		const items = [at(700, 80), at(800, 80, 58), at(900, 80)];
		expect(wholeInside(items, strip)).toBe(1);
	});

	it('allows half a pixel for subpixel layout, and no more', () => {
		expect(wholeInside([{ left: 599.6, right: 1000.4, top: 9.6, bottom: 34.4 }], strip)).toBe(1);
		expect(wholeInside([{ left: 599.4, right: 700, top: 10, bottom: 34 }], strip)).toBe(0);
	});

	it('is zero for an empty strip', () => {
		expect(wholeInside([], strip)).toBe(0);
	});
});
