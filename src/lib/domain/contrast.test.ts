import { describe, expect, it } from 'vitest';
import { isLarge, over, ratio, required, seen, type Rgba } from './contrast';

const rgb = (r: number, g: number, b: number, a = 1): Rgba => ({ r, g, b, a });
const black = rgb(0, 0, 0);
const white = rgb(255, 255, 255);
const ink = (a: number) => rgb(240, 237, 230, a);
const panel = rgb(0x15, 0x15, 0x13);
const raised = rgb(0x1e, 0x1e, 0x1b);
const desk = rgb(0x0c, 0x0c, 0x0b);

describe('ratio', () => {
	it('is 21 for black on white and 1 for a colour on itself', () => {
		expect(ratio(black, white)).toBeCloseTo(21, 5);
		expect(ratio(white, black)).toBeCloseTo(21, 5);
		expect(ratio(panel, panel)).toBe(1);
	});

	it('reproduces the issue’s measurements of the old ink steps on the panel', () => {
		// #187: 45% ink 4.04:1, 42% 3.66:1, 40% 3.45:1, 38% 3.23:1 on --panel.
		const on = (a: number) => seen(desk, [{ background: panel, opacity: 1 }], ink(a)).ratio;
		expect(on(0.45)).toBeCloseTo(4.04, 1);
		expect(on(0.42)).toBeCloseTo(3.66, 1);
		expect(on(0.4)).toBeCloseTo(3.45, 1);
		expect(on(0.38)).toBeCloseTo(3.23, 1);
		// The new floor: 60% clears AA with room.
		expect(on(0.6)).toBeGreaterThan(6);
	});

	it('measures 50% ink on the raised surface at 4.56:1, not the 3.98:1 #187 states', () => {
		const r = seen(desk, [{ background: panel, opacity: 1 }, { background: raised, opacity: 1 }], ink(0.5));
		expect(r.ratio).toBeCloseTo(4.56, 1);
	});
});

describe('over', () => {
	it('mixes a translucent colour into an opaque one by its alpha', () => {
		expect(over(rgb(255, 255, 255, 0.5), black)).toEqual(rgb(127.5, 127.5, 127.5));
	});

	it('leaves the backdrop alone under a transparent layer', () => {
		expect(over(rgb(255, 0, 0, 0), panel)).toEqual(panel);
	});
});

describe('seen', () => {
	it('composites the text over every background from the page down', () => {
		const wash = rgb(79, 214, 232, 0.12);
		const r = seen(desk, [{ background: panel, opacity: 1 }, { background: wash, opacity: 1 }], ink(1));
		expect(r.background.r).toBeCloseTo(0x15 * 0.88 + 79 * 0.12, 5);
		expect(r.foreground).toEqual({ ...ink(1), a: 1 });
	});

	it('treats opacity as a group: the text and its own background both fade to the backdrop', () => {
		const card = rgb(255, 255, 255);
		const r = seen(white, [{ background: card, opacity: 0.5 }], black);
		// Black text on a white card at half opacity over white: grey on white.
		expect(r.foreground.r).toBeCloseTo(127.5, 5);
		expect(r.background.r).toBeCloseTo(255, 5);
		expect(r.ratio).toBeCloseTo(ratio(rgb(127.5, 127.5, 127.5), white), 5);
	});

	it('dims text under an ancestor’s opacity but not under a sibling’s', () => {
		const full = seen(desk, [{ background: panel, opacity: 1 }], ink(1)).ratio;
		const dim = seen(desk, [{ background: panel, opacity: 1 }, { background: rgb(0, 0, 0, 0), opacity: 0.35 }], ink(1)).ratio;
		expect(dim).toBeLessThan(full);
		expect(dim).toBeLessThan(4.5);
	});
});

describe('required', () => {
	it('owes 3:1 to 24px text, or 18.66px bold, and 4.5:1 to the rest', () => {
		expect(required(24, 400)).toBe(3);
		expect(required(23.9, 400)).toBe(4.5);
		expect(required(18.66, 700)).toBe(3);
		expect(required(18.66, 600)).toBe(4.5);
		expect(required(12, 700)).toBe(4.5);
		expect(isLarge(32, 400)).toBe(true);
	});
});
