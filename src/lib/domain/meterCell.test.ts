import { describe, expect, it } from 'vitest';

import type { CheckVerdict } from './checks';
import { BAND, BAND_COMPACT, MINI, cellBox, isBar, meterWidth, placeOf } from './meterCell';

const VERDICTS: CheckVerdict[] = ['BULLISH', 'BEARISH', 'NEUTRAL', 'ABSENT'];

describe('a verdict’s place', () => {
	it('is above for bullish, below for bearish, on the line for neutral, hollow for no data', () => {
		expect(VERDICTS.map(placeOf)).toEqual(['above', 'below', 'on', 'hollow']);
	});

	it('never draws no data as neutral', () => {
		expect(placeOf('ABSENT')).not.toBe(placeOf('NEUTRAL'));
	});

	it('is a bar only for a reading that takes a side', () => {
		expect(VERDICTS.map((v) => isBar(placeOf(v)))).toEqual([true, true, false, false]);
	});
});

describe('the band’s cells from 768', () => {
	const mid = BAND.height / 2;

	it('is 56px with 22px bars 4px apart', () => {
		expect([BAND.height, BAND.bar, BAND.gap]).toEqual([56, 22, 4]);
	});

	it('ends a bullish bar 2px above the line and starts a bearish bar 2px below it', () => {
		const up = cellBox('above', BAND);
		const down = cellBox('below', BAND);
		expect(up).toEqual({ top: 4, height: 22, inset: 0, origin: 'bottom' });
		expect(down).toEqual({ top: 30, height: 22, inset: 0, origin: 'top' });
		expect(mid - (up.top + up.height)).toBe(2);
		expect(down.top - mid).toBe(2);
	});

	it('centres a 6px pill on the line, filled or hollow', () => {
		expect(cellBox('on', BAND)).toEqual({ top: 25, height: 6, inset: 0, origin: 'center' });
		expect(cellBox('hollow', BAND)).toEqual(cellBox('on', BAND));
	});

	it('mirrors a bullish bar and a bearish bar about the line', () => {
		const up = cellBox('above', BAND);
		const down = cellBox('below', BAND);
		expect(mid - up.top).toBe(down.top + down.height - mid);
	});

	it('keeps every cell inside the meter at rest', () => {
		for (const v of VERDICTS) {
			const box = cellBox(placeOf(v), BAND);
			expect(box.top).toBeGreaterThanOrEqual(0);
			expect(box.top + box.height).toBeLessThanOrEqual(BAND.height);
		}
	});
});

describe('the band’s cells below 768', () => {
	it('is 40px with 15px bars 3px apart, the same 2px off the line', () => {
		expect([BAND_COMPACT.height, BAND_COMPACT.bar, BAND_COMPACT.gap]).toEqual([40, 15, 3]);
		expect(cellBox('above', BAND_COMPACT)).toEqual({ top: 3, height: 15, inset: 0, origin: 'bottom' });
		expect(cellBox('below', BAND_COMPACT)).toEqual({ top: 22, height: 15, inset: 0, origin: 'top' });
		expect(cellBox('on', BAND_COMPACT).top).toBe(17);
	});
});

describe('the rail’s mini meter', () => {
	it('is 86 by 11: eleven 6px cells 2px apart', () => {
		expect(meterWidth(MINI, 11)).toBe(86);
		expect(MINI.height).toBe(11);
	});

	it('puts a bar 4.5px above or below a 2px neutral at the middle', () => {
		expect(cellBox('above', MINI)).toEqual({ top: 0, height: 4.5, inset: 0, origin: 'bottom' });
		expect(cellBox('on', MINI)).toEqual({ top: 4.5, height: 2, inset: 0, origin: 'center' });
		expect(cellBox('below', MINI)).toEqual({ top: 6.5, height: 4.5, inset: 0, origin: 'top' });
	});

	it('draws no data as a 5×3 outline centred in its cell', () => {
		const box = cellBox('hollow', MINI);
		expect(box).toEqual({ top: 4, height: 3, inset: 0.5, origin: 'center' });
		expect((MINI.cell ?? 0) - 2 * box.inset).toBe(5);
	});

	it('has no fixed width where the cells share the meter', () => {
		expect(meterWidth(BAND, 11)).toBeUndefined();
		expect(meterWidth(MINI, 0)).toBe(0);
	});
});
