/**
 * Where a check's verdict sits on the meter: the meridian, as a table.
 *
 * The brand mark is a line through a circle, and the meter takes the line
 * (#196, owner, 14 November 2026). A bullish check is a bar above it, a
 * bearish check a bar below it, a neutral check a short pill on it, and a
 * check with no data the same pill hollow. Direction is position, and colour
 * only repeats it, so the meter no longer depends on telling red from green —
 * at the rail's size that difference was a few pixels of hue.
 *
 * Every meter draws from this file: the band's (`ConvictionMeter.svelte`), the
 * rail's mini meter (`ui/MiniMeter.svelte`, drawn by
 * `shell/watchlist/RowMeter.svelte`) and the condensed bar's
 * (`CondensedBar.svelte`), and the sign-in card's (`auth/BrandPanel.svelte`). The place comes from `placeOf`; the box from
 * `cellBox` at the meter's `MeterScale`. So the four places cannot be drawn
 * two ways, and a bar above the line in the band is a bar above the middle in
 * the rail.
 *
 * Absent is not neutral (rule 1): `hollow` is its own place, the same size as
 * `on` and never filled.
 */

import type { CheckVerdict } from './checks';

/** Above the line, below it, on it, or hollow on it. */
export type MeterPlace = 'above' | 'below' | 'on' | 'hollow';

const PLACES: Record<CheckVerdict, MeterPlace> = {
	BULLISH: 'above',
	BEARISH: 'below',
	NEUTRAL: 'on',
	ABSENT: 'hollow'
};

/** The verdict's place on the meter. */
export function placeOf(verdict: CheckVerdict): MeterPlace {
	return PLACES[verdict];
}

/** A bar (above or below) rather than a pill on the line. */
export function isBar(place: MeterPlace): boolean {
	return place === 'above' || place === 'below';
}

/**
 * One meter's dimensions, in CSS pixels.
 *
 * - `height` is the meter's box; the line is its middle.
 * - `bar` is a bullish or bearish bar's height; `offset` is the clear space
 *   between the line's middle and the bar's near end.
 * - `pill` is a neutral cell's height, centred on the line.
 * - `hollow` is a no-data cell's box when it is not the pill's (the rail's
 *   5×3 outline in a 6px cell); otherwise it is the pill.
 * - `cell` fixes each cell's width (the rail); without it the cells share the
 *   meter's width equally (the band). `gap` is between two cells.
 * - `group` is between two cells that close one group of checks and open the
 *   next (`CHECK_GROUPS` in `domain/checkNames.ts`, #199); without it the
 *   meter is not grouped (the rail's 86px meter, which keeps its even pitch).
 */
export interface MeterScale {
	height: number;
	bar: number;
	offset: number;
	pill: number;
	gap: number;
	cell?: number;
	group?: number;
	hollow?: { width: number; height: number };
}

/** The band's meter from 768: 56px, 22px bars 2px off the line, 4px apart, groups 8px apart. */
export const BAND: MeterScale = { height: 56, bar: 22, offset: 2, pill: 6, gap: 4, group: 8 };

/** The band's meter below 768: 40px, 15px bars, 3px apart, groups 7px apart. */
export const BAND_COMPACT: MeterScale = {
	height: 40,
	bar: 15,
	offset: 2,
	pill: 6,
	gap: 3,
	group: 7
};

/**
 * The rail's mini meter, and the condensed bar's: 86×11, cells 6px wide and
 * 2px apart; a bar is 4.5px above or below a 2px neutral at the middle, and a
 * no-data cell a 5×3 outline. No line is drawn at this size; the middle is
 * where it would be.
 */
export const MINI: MeterScale = {
	height: 11,
	bar: 4.5,
	offset: 1,
	pill: 2,
	gap: 2,
	cell: 6,
	hollow: { width: 5, height: 3 }
};

/**
 * One check's cell drawn alone, as the first cell of its Signal Board row
 * (#201): 14×28, the line across the whole 14px and the cell 8px wide in the
 * middle of it; a bar is 10px, 2px off the line, and a neutral or no-data
 * pill 5px on it. The board's rows are 50px, so this is the band's cell at
 * half its height — the same four shapes, so a row is matched to its bar on
 * the meter by shape. `SignalPill` draws it beside the word in the screener.
 */
export const GLYPH: MeterScale = { height: 28, bar: 10, offset: 2, pill: 5, gap: 0, cell: 8 };

/**
 * The sign-in screen's live card (#207): 36px, 14px bars 2px off the line, a
 * 5px pill on it, 3px apart and 9px between groups, the cells sharing the
 * card's width as the band's do. The band's meter at two-thirds, drawn at
 * the size `project/SignIn.dc.html` drew it.
 */
export const CARD: MeterScale = { height: 36, bar: 14, offset: 2, pill: 5, gap: 3, group: 9 };

/**
 * The share cards' meter (#291, #290): 92px, 36px bars 2px off the line, a
 * 6px pill on it, 8px apart and 28px between groups, the cells sharing the
 * column's width as the band's do — `project/Share-Company-X.dc.html`'s
 * measurements, at the size a phone's feed can still read (a quarter).
 */
export const SHARE: MeterScale = { height: 92, bar: 36, offset: 2, pill: 6, gap: 8, group: 28 };

/**
 * The company share card's meter once the stance scale left it (owner, 22
 * November 2026): `SHARE`'s cells, gaps and pill, its bars grown to 54px so
 * the meter fills the left column from the stance line to the tally, as
 * the five Performance rows fill the right one (`CompanyCard.svelte`).
 */
export const SHARE_COMPANY: MeterScale = { height: 128, bar: 54, offset: 2, pill: 6, gap: 8, group: 28 };

/**
 * The Signals share card's meter (#294): 104px, 41px bars 2px off the line,
 * a 6px pill on it, 9px apart and 31px between groups, the cells sharing its
 * 640px as `SHARE`'s do — `project/Share-Signals-X.dc.html`'s measurements.
 */
export const SHARE_SIGNALS: MeterScale = { height: 104, bar: 41, offset: 2, pill: 6, gap: 9, group: 31 };

/**
 * One check's cell beside its row on the Signals share card (#294): the
 * glyph at card size — 18×36, a 14px bar 3px off the line's middle, a 5px
 * pill on it, and a no-data cell an 18×9 outline. Its line runs 2px past the
 * cell each side (`SHARE_ROW_LINE`).
 */
export const SHARE_ROW: MeterScale = {
	height: 36,
	bar: 14,
	offset: 3,
	pill: 5,
	gap: 0,
	cell: 18,
	hollow: { width: 18, height: 9 }
};

/** The row cell's line on the Signals card: 22px, 2px past the 18px cell each side. */
export const SHARE_ROW_LINE = 22;

/** The glyph's line: wider than its cell by 3px each side, so the cell sits on a line, not a dash. */
export const GLYPH_LINE = 14;

/**
 * Which edge a cell grows from when it is scaled: a bar from its end nearest
 * the line, so it rises out of the line (or hangs from it); a pill from its
 * centre, so it swells about the line.
 */
export type CellOrigin = 'bottom' | 'top' | 'center';

/**
 * A cell's box within its slot: `top` and `height` against the meter's box,
 * `inset` from each side of the slot (0 but for a hollow narrower than its
 * cell), and the origin it scales from.
 */
export interface CellBox {
	top: number;
	height: number;
	inset: number;
	origin: CellOrigin;
}

/** The cell's box for a place at a scale. */
export function cellBox(place: MeterPlace, scale: MeterScale): CellBox {
	const mid = scale.height / 2;
	switch (place) {
		case 'above':
			return { top: mid - scale.offset - scale.bar, height: scale.bar, inset: 0, origin: 'bottom' };
		case 'below':
			return { top: mid + scale.offset, height: scale.bar, inset: 0, origin: 'top' };
		case 'on':
			return { top: mid - scale.pill / 2, height: scale.pill, inset: 0, origin: 'center' };
		case 'hollow': {
			const h = scale.hollow?.height ?? scale.pill;
			const inset = scale.hollow && scale.cell ? (scale.cell - scale.hollow.width) / 2 : 0;
			return { top: mid - h / 2, height: h, inset, origin: 'center' };
		}
	}
}

/** A fixed-cell meter's width: `count` cells and the gaps between them. */
export function meterWidth(scale: MeterScale, count: number): number | undefined {
	if (scale.cell === undefined) return undefined;
	return count <= 0 ? 0 : count * scale.cell + (count - 1) * scale.gap;
}

/**
 * The gap after cell `i` of a meter grouped as `runs` (sizes, in order —
 * `groupRuns` in `domain/checkNames.ts`): `group` where a group ends, `gap`
 * elsewhere, nothing after the last cell. An ungrouped scale has `gap`
 * everywhere.
 */
export function gapAfter(scale: MeterScale, runs: readonly number[], i: number): number {
	const count = runs.reduce((a, b) => a + b, 0);
	if (i < 0 || i >= count - 1) return 0;
	let end = 0;
	for (const run of runs) {
		end += run;
		if (i === end - 1) return scale.group ?? scale.gap;
		if (i < end) break;
	}
	return scale.gap;
}

/** The pixels a grouped meter spends between its cells. */
export function gapsTotal(scale: MeterScale, runs: readonly number[]): number {
	const count = runs.reduce((a, b) => a + b, 0);
	let px = 0;
	for (let i = 0; i < count - 1; i++) px += gapAfter(scale, runs, i);
	return px;
}

/**
 * Where a span of cells sits in a meter whose cells share its width (the
 * band), as the two terms CSS adds: so many cell widths plus so many pixels.
 * The cell width is the meter's width less `gapsTotal`, shared by the cells.
 */
export interface CellSpan {
	cells: number;
	px: number;
}

/**
 * One group's place under the meter: its first cell, its size, the left edge
 * of its first cell and the width from there to the right edge of its last.
 * The words under the band are aligned to their groups from this (#199), so a
 * word cannot sit under another group's bars.
 */
export interface GroupSpan {
	start: number;
	size: number;
	left: CellSpan;
	width: CellSpan;
}

export function groupSpans(scale: MeterScale, runs: readonly number[]): GroupSpan[] {
	const spans: GroupSpan[] = [];
	let start = 0;
	let px = 0;
	for (const size of runs) {
		spans.push({
			start,
			size,
			left: { cells: start, px },
			width: { cells: size, px: (size - 1) * scale.gap }
		});
		for (let i = start; i < start + size; i++) px += gapAfter(scale, runs, i);
		start += size;
	}
	return spans;
}
