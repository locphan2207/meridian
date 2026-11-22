import { describe, expect, it } from 'vitest';

import type { CheckVerdict } from './checks';
import {
	BAND,
	BAND_COMPACT,
	GLYPH,
	GLYPH_LINE,
	MINI,
	SHARE,
	SHARE_COMPANY,
	SHARE_ROW,
	SHARE_SIGNALS,
	cellBox,
	gapAfter,
	gapsTotal,
	groupSpans,
	isBar,
	meterWidth,
	placeOf
} from './meterCell';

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

describe('the band’s groups (#199)', () => {
	const runs = [5, 2, 3, 1];

	it('is 8px between groups where cells are 4px apart, 7 and 3 below 768', () => {
		expect([BAND.group, BAND.gap]).toEqual([8, 4]);
		expect([BAND_COMPACT.group, BAND_COMPACT.gap]).toEqual([7, 3]);
	});

	it('falls after the fifth, seventh and tenth cells at both sizes', () => {
		for (const scale of [BAND, BAND_COMPACT]) {
			const wide = [...Array(11).keys()].filter((i) => gapAfter(scale, runs, i) === scale.group);
			expect(wide).toEqual([4, 6, 9]);
			expect(gapAfter(scale, runs, 0)).toBe(scale.gap);
			expect(gapAfter(scale, runs, 10)).toBe(0);
		}
	});

	it('spends seven gaps and three group gaps between eleven cells', () => {
		expect(gapsTotal(BAND, runs)).toBe(7 * 4 + 3 * 8);
		expect(gapsTotal(BAND_COMPACT, runs)).toBe(7 * 3 + 3 * 7);
	});

	it('places each group from its first cell to its last', () => {
		expect(groupSpans(BAND, runs)).toEqual([
			{ start: 0, size: 5, left: { cells: 0, px: 0 }, width: { cells: 5, px: 16 } },
			{ start: 5, size: 2, left: { cells: 5, px: 24 }, width: { cells: 2, px: 4 } },
			{ start: 7, size: 3, left: { cells: 7, px: 36 }, width: { cells: 3, px: 8 } },
			{ start: 10, size: 1, left: { cells: 10, px: 52 }, width: { cells: 1, px: 0 } }
		]);
	});

	it('ends the last group at the meter’s right edge', () => {
		const last = groupSpans(BAND, runs).at(-1)!;
		expect(last.left.cells + last.width.cells).toBe(11);
		expect(last.left.px + last.width.px).toBe(gapsTotal(BAND, runs));
	});

	it('leaves the rail’s meter ungrouped, at its even pitch', () => {
		expect(MINI.group).toBeUndefined();
		expect(gapsTotal(MINI, runs)).toBe(10 * MINI.gap);
	});
});

describe('the Signal Board row’s glyph (#201)', () => {
	const mid = GLYPH.height / 2;

	it('is a 14px line through a 28px box, with an 8px cell on it', () => {
		expect([GLYPH_LINE, GLYPH.height, GLYPH.cell]).toEqual([14, 28, 8]);
		expect((GLYPH_LINE - (GLYPH.cell ?? 0)) / 2).toBe(3);
	});

	it('draws a 10px bar 2px above the line or 2px below it', () => {
		const up = cellBox('above', GLYPH);
		const down = cellBox('below', GLYPH);
		expect(up).toEqual({ top: 2, height: 10, inset: 0, origin: 'bottom' });
		expect(down).toEqual({ top: 16, height: 10, inset: 0, origin: 'top' });
		expect(mid - (up.top + up.height)).toBe(2);
		expect(down.top - mid).toBe(2);
	});

	it('centres a 5px pill on the line, and the hollow one the same size', () => {
		expect(cellBox('on', GLYPH)).toEqual({ top: 11.5, height: 5, inset: 0, origin: 'center' });
		expect(cellBox('hollow', GLYPH)).toEqual(cellBox('on', GLYPH));
	});

	it('keeps every cell inside the box', () => {
		for (const v of VERDICTS) {
			const box = cellBox(placeOf(v), GLYPH);
			expect(box.top).toBeGreaterThanOrEqual(0);
			expect(box.top + box.height).toBeLessThanOrEqual(GLYPH.height);
		}
	});
});

describe('the Signals share card’s cells (#294)', () => {
	it('draws the meter as the board does: 41px bars 2px off the line of a 104px box', () => {
		expect(cellBox('above', SHARE_SIGNALS)).toMatchObject({ top: 9, height: 41 });
		expect(cellBox('below', SHARE_SIGNALS)).toMatchObject({ top: 54, height: 41 });
		expect(cellBox('on', SHARE_SIGNALS)).toMatchObject({ top: 49, height: 6 });
		// Five, two, three and one in 640px: 7 gaps of 9 and 3 of 31, so each cell is 44px.
		expect((640 - gapsTotal(SHARE_SIGNALS, [5, 2, 3, 1])) / 11).toBe(44);
	});

	it('draws the company card’s meter at 128px: 54px bars 2px off its line, SHARE’s pill and gaps', () => {
		expect(cellBox('above', SHARE_COMPANY)).toMatchObject({ top: 8, height: 54 });
		expect(cellBox('below', SHARE_COMPANY)).toMatchObject({ top: 66, height: 54 });
		expect(cellBox('on', SHARE_COMPANY)).toMatchObject({ top: 61, height: 6 });
		expect(gapsTotal(SHARE_COMPANY, [5, 2, 3, 1])).toBe(gapsTotal(SHARE, [5, 2, 3, 1]));
	});

	it('draws a row’s cell as the board does: a 14px bar from y 1 or 21, a 5px pill, an 18×9 outline', () => {
		expect(cellBox('above', SHARE_ROW)).toMatchObject({ top: 1, height: 14 });
		expect(cellBox('below', SHARE_ROW)).toMatchObject({ top: 21, height: 14 });
		expect(cellBox('on', SHARE_ROW)).toMatchObject({ top: 15.5, height: 5 });
		expect(cellBox('hollow', SHARE_ROW)).toMatchObject({ top: 13.5, height: 9, inset: 0 });
	});
});
