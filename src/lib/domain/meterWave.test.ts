import { describe, expect, it } from 'vitest';

import { NAME_AT, WAVE_FALLOFF, WAVE_RAISE, crestAt, liftAt, nearness, scaleAt } from './meterWave';

/**
 * The meter's hover wave. Eleven bars; the centres here are 10px apart from
 * x = 5, so bar i's centre is 5 + 10i and the last is at 105.
 */
describe('the crest', () => {
	const even = [...Array(11).keys()].map((i) => 5 + 10 * i);
	const at = (x: number) => crestAt(x, even);

	it('is the bar under the pointer', () => {
		expect(at(5)).toBe(0);
		expect(at(55)).toBe(5);
		expect(at(105)).toBe(10);
	});

	it('splits the gap between two bars at its middle', () => {
		expect(at(9.9)).toBe(0);
		expect(at(10.1)).toBe(1);
	});

	it('is the end bar past either end of the meter', () => {
		expect(at(-40)).toBe(0);
		expect(at(400)).toBe(10);
	});

	it('is the only bar when there is one', () => {
		expect(crestAt(50, [5])).toBe(0);
	});

	it('splits a group’s wider gap at its middle too (#199)', () => {
		// Five bars 10px apart, then 14px to the sixth: the gap after the fifth is wider.
		const grouped = [5, 15, 25, 35, 45, 59, 69];
		expect(crestAt(51.9, grouped)).toBe(4);
		expect(crestAt(52.1, grouped)).toBe(5);
	});
});

describe('how near the pointer is', () => {
	// The bars at 100–106, the zone 26px either side.
	const core = { top: 100, bottom: 106 };
	const zone = { top: 74, bottom: 132 };

	it('is full height level with the bars', () => {
		expect(nearness(100, core, zone)).toBe(1);
		expect(nearness(103, core, zone)).toBe(1);
		expect(nearness(106, core, zone)).toBe(1);
	});

	it('falls off linearly to nothing at the zone edge, above and below', () => {
		expect(nearness(87, core, zone)).toBeCloseTo(0.5);
		expect(nearness(74, core, zone)).toBe(0);
		expect(nearness(119, core, zone)).toBeCloseTo(0.5);
		expect(nearness(132, core, zone)).toBe(0);
	});

	it('is nothing outside the zone', () => {
		expect(nearness(60, core, zone)).toBe(0);
		expect(nearness(150, core, zone)).toBe(0);
	});

	it('measures each side against its own room', () => {
		const lopsided = { top: 90, bottom: 146 };
		expect(nearness(95, core, lopsided)).toBeCloseTo(0.5);
		expect(nearness(126, core, lopsided)).toBeCloseTo(0.5);
	});

	it('is nothing on a side the zone leaves no room on', () => {
		expect(nearness(99, core, { top: 100, bottom: 120 })).toBe(0);
	});
});

describe('the plateau', () => {
	const core = { top: 100, bottom: 130 };
	const zone = { top: 60, bottom: 140 };

	it('holds full height that far above the bars', () => {
		expect(nearness(84, core, zone, 16)).toBe(1);
		expect(nearness(92, core, zone, 16)).toBe(1);
		expect(nearness(130, core, zone, 16)).toBe(1);
	});

	it('fades from the plateau’s edge to nothing at the zone’s', () => {
		expect(nearness(72, core, zone, 16)).toBeCloseTo(0.5);
		expect(nearness(60, core, zone, 16)).toBe(0);
		expect(nearness(135, core, zone, 16)).toBeCloseTo(0.5);
	});

	it('is the old reach with no plateau', () => {
		expect(nearness(80, core, zone)).toBeCloseTo(0.5);
		expect(nearness(80, core, zone, 0)).toBe(nearness(80, core, zone));
	});

	it('is cut at the zone’s top when it would reach past it', () => {
		const shallow = { top: 94, bottom: 140 };
		expect(nearness(95, core, shallow, 16)).toBe(1);
		expect(nearness(93, core, shallow, 16)).toBe(0);
	});

	it('crosses NAME_AT inside the fade, not before the plateau ends', () => {
		expect(nearness(84, core, zone, 16)).toBeGreaterThanOrEqual(NAME_AT);
		expect(nearness(72, core, zone, 16)).toBeGreaterThanOrEqual(NAME_AT);
		expect(nearness(66, core, zone, 16)).toBeLessThan(NAME_AT);
	});
});

describe('each bar’s lift', () => {
	it('is the crest’s three-bar shape with a quarter beyond', () => {
		expect(Array.from({ length: 11 }, (_, i) => liftAt(i, 5, 1))).toEqual([
			0, 0, 0, 0.25, 0.5, 1, 0.5, 0.25, 0, 0, 0
		]);
	});

	it('has one side only at the ends', () => {
		expect(Array.from({ length: 11 }, (_, i) => liftAt(i, 0, 1)).slice(0, 4)).toEqual([
			1, 0.5, 0.25, 0
		]);
		expect(Array.from({ length: 11 }, (_, i) => liftAt(i, 10, 1)).slice(7)).toEqual([
			0, 0.25, 0.5, 1
		]);
	});

	it('scales with how near the pointer is, and is flat with it gone', () => {
		expect(liftAt(5, 5, 0.5)).toBe(0.5);
		expect(liftAt(6, 5, 0.5)).toBe(0.25);
		expect(liftAt(5, 5, 0)).toBe(0);
	});

	it('names the crest only once it has plainly risen', () => {
		expect(NAME_AT).toBeGreaterThan(0);
		expect(NAME_AT).toBeLessThan(WAVE_FALLOFF[0]);
	});
});

describe('the raise, in each cell’s own direction', () => {
	it('is no scale at all with no lift', () => {
		for (const place of ['above', 'below', 'on', 'hollow'] as const) {
			expect(scaleAt(place, 0)).toBe(1);
		}
	});

	it('takes a bar, above or below, to the same raise', () => {
		expect(scaleAt('above', 1)).toBe(WAVE_RAISE.bar);
		expect(scaleAt('below', 1)).toBe(WAVE_RAISE.bar);
		expect(scaleAt('above', 0.5)).toBeCloseTo(1 + (WAVE_RAISE.bar - 1) / 2);
	});

	it('swells a pill, filled or hollow, by its own raise', () => {
		expect(scaleAt('on', 1)).toBe(WAVE_RAISE.pill);
		expect(scaleAt('hollow', 1)).toBe(WAVE_RAISE.pill);
	});

	it('keeps a bar’s raise under the arrival’s 1.5× peak', () => {
		expect(WAVE_RAISE.bar).toBeLessThan(1.5);
	});

	it('keeps a raised pill shorter than a resting bar', () => {
		// 6px pill, 22px bar (domain/meterCell.ts BAND)
		expect(6 * WAVE_RAISE.pill).toBeLessThan(22);
	});

	it('clamps a lift outside 0 to 1', () => {
		expect(scaleAt('above', 2)).toBe(WAVE_RAISE.bar);
		expect(scaleAt('on', -1)).toBe(1);
	});

	it('follows the crest’s falloff along the meter', () => {
		const places = ['above', 'below', 'on', 'hollow', 'above'] as const;
		const scales = places.map((p, i) => scaleAt(p, liftAt(i, 0, 1)));
		expect(scales[0]).toBe(WAVE_RAISE.bar);
		expect(scales[1]).toBeCloseTo(1 + (WAVE_RAISE.bar - 1) * 0.5);
		expect(scales[2]).toBeCloseTo(1 + (WAVE_RAISE.pill - 1) * 0.25);
		expect(scales[3]).toBe(1);
	});
});
