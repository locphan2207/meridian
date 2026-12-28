import { describe, expect, it } from 'vitest';

import type { ApiOverview } from '$lib/data/api';
import {
	HEAT_BOUND,
	HEAT_FLAT,
	HEAT_FLAT_LIGHT,
	HEAT_HUE,
	cardPlacement,
	cardWindow,
	heatColor,
	heatGroups,
	heatSwatches,
	heatTone,
	mapLayout,
	MIN_LABEL,
	SECTOR_GAP,
	SECTOR_HEADER,
	SECTOR_MOVE_MIN,
	mapSentence,
	breadthRemainder,
	overlayMoves,
	sectorHeader,
	reduceTape,
	tapeRows,
	tileLabel,
	type HeatTile,
	type Oklch,
	type TapeRow
} from './heat';
import { ratio, type Rgba } from './contrast';
import type { Rect } from './treemap';

const name = (
	symbol: string,
	industry: string,
	weight: number,
	pct: number
): ApiOverview['sectors'][number]['names'][number] => ({
	symbol,
	name: `${symbol} Inc`,
	industry,
	weight,
	pct
});

const TAPE: ApiOverview = {
	status: 'Open',
	unpriced: 0,
	unchanged: 0,
	advancing: 3200,
	declining: 1800,
	at: 0,
	sectors: [
		{
			name: 'Technology',
			fund: 'XLK',
			weight: 20e12,
			pct: 1.2,
			names: [
				name('AAPL', 'Consumer Electronics', 4e12, 1.5),
				name('NVDA', 'Semiconductors', 3e12, -2.4),
				name('AMD', 'Semiconductors', 3e11, 0.4)
			]
		},
		{
			name: 'Energy',
			fund: 'XLE',
			weight: 3e12,
			pct: -0.8,
			names: [name('XOM', 'Oil & Gas Integrated', 5e11, -0.9), name('CVX', '', 3e11, -0.5)]
		}
	]
};

/**
 * OKLCH to sRGB, clipped to the gamut as Chromium paints it — Björn Ottosson's
 * published matrices. Here only to measure the scale; the browser does this
 * for the page, and `contrast()` in `scripts/ui-check.mjs` reads what it drew.
 */
const srgb = ({ l: L, c: C, h }: Oklch): Rgba => {
	const a = C * Math.cos((h * Math.PI) / 180);
	const b = C * Math.sin((h * Math.PI) / 180);
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const encode = (x: number) => {
		const v = Math.min(1, Math.max(0, x));
		return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
	};
	return {
		r: encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		g: encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		b: encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
		a: 1
	};
};

const hex = (c: Rgba) => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

/** `--ink` on dark and on Daylight Broadsheet, which every tile label is set in at full strength. */
const INK: Rgba = { r: 240, g: 237, b: 230, a: 1 };
const INK_LIGHT: Rgba = { r: 23, g: 21, b: 19, a: 1 };

describe('heatColor', () => {
	it('writes both light and dark tones as CSS light-dark(oklch(...), oklch(...)) to three places', () => {
		expect(heatColor(-3)).toBe('light-dark(oklch(0.73 0.14 25), oklch(0.48 0.15 25))');
		expect(heatColor(1)).toBe('light-dark(oklch(0.843 0.067 158), oklch(0.36 0.07 158))');
		expect(heatColor(0.5)).toBe('light-dark(oklch(0.872 0.048 158), oklch(0.33 0.05 158))');
	});

	it('is its own flat colour at exactly zero, either sign of zero', () => {
		expect(heatColor(0)).toBe('light-dark(oklch(0.88 0.012 85), oklch(0.27 0.005 100))');
		expect(heatColor(-0)).toBe(heatColor(0));
		expect(heatTone(0)).toEqual(HEAT_FLAT);
		expect(heatTone(0, 'light')).toEqual(HEAT_FLAT_LIGHT);
	});

	it('keeps the smallest move off flat, and on its own side', () => {
		expect(heatColor(0.001)).not.toBe(heatColor(0));
		expect(heatColor(-0.001)).not.toBe(heatColor(0));
		expect(heatTone(0.001).h).not.toBe(heatTone(-0.001).h);
	});

	it('rises strictly in lightness with the size of the move, on both arms', () => {
		for (const sign of [1, -1]) {
			let last = heatTone(0).l;
			for (let p = 0.05; p <= HEAT_BOUND + 1e-9; p += 0.05) {
				const { l } = heatTone(sign * p);
				expect(l).toBeGreaterThan(last);
				last = l;
			}
		}
	});

	it('is as light for a loss as for the same gain', () => {
		for (const p of [0.1, 0.7, 1.5, 2.9, 3]) {
			expect(heatTone(-p).l).toBe(heatTone(p).l);
			expect(heatTone(-p).c).toBe(heatTone(p).c);
		}
	});

	it('takes its hue from the sign alone', () => {
		for (const p of [0.01, 0.5, 1, 2.5, 3, 12]) {
			expect(heatTone(p).h).toBe(HEAT_HUE.gain);
			expect(heatTone(-p).h).toBe(HEAT_HUE.loss);
		}
	});

	it('saturates at the bound rather than running off the end of the scale', () => {
		expect(heatColor(HEAT_BOUND)).toBe(heatColor(40));
		expect(heatColor(-HEAT_BOUND)).toBe(heatColor(-40));
		expect(heatColor(HEAT_BOUND)).not.toBe(heatColor(-HEAT_BOUND));
	});

	it('answers flat for a figure that is not a number, and clamps an infinity to its own end', () => {
		expect(heatColor(NaN)).toBe(heatColor(0));
		expect(heatColor(Infinity)).toBe(heatColor(HEAT_BOUND));
		expect(heatColor(-Infinity)).toBe(heatColor(-HEAT_BOUND));
	});

	it("lands on the board's reference steps", () => {
		// Proposed · Market map, #194. One unit a channel is rounding.
		const reference: [number, string][] = [
			[-3, '#A12F2F'],
			[-2, '#7F302D'],
			[-1, '#5C2D2A'],
			[0, '#272624'],
			[1, '#15482F'],
			[2, '#005E35'],
			[3, '#00753A']
		];
		for (const [p, want] of reference) {
			const got = srgb(heatTone(p));
			const [r, g, b] = [1, 3, 5].map((i) => parseInt(want.slice(i, i + 2), 16));
			expect(Math.abs(got.r - r), `${p}% ${hex(got)} vs ${want}`).toBeLessThanOrEqual(1);
			expect(Math.abs(got.g - g), `${p}% ${hex(got)} vs ${want}`).toBeLessThanOrEqual(1);
			expect(Math.abs(got.b - b), `${p}% ${hex(got)} vs ${want}`).toBeLessThanOrEqual(1);
		}
	});

	it('carries the full ink at 4.5:1 or better on every step', () => {
		let worst = Infinity;
		for (let p = -4; p <= 4 + 1e-9; p += 0.01) {
			worst = Math.min(worst, ratio(INK, srgb(heatTone(p))));
		}
		expect(worst).toBeGreaterThanOrEqual(4.5);
		// The brightest step decides it: +3%, 4.98:1 on the board.
		expect(ratio(INK, srgb(heatTone(HEAT_BOUND)))).toBeCloseTo(4.98, 1);
	});

	it('keeps flat apart from the gap between tiles and from the panel', () => {
		// Since #206 the gap between tiles is the sector island, `--raised`; a
		// name with no move is drawn on `--panel`.
		const flat = srgb(HEAT_FLAT);
		const raised: Rgba = { r: 0x1e, g: 0x1e, b: 0x1b, a: 1 };
		const panel: Rgba = { r: 0x15, g: 0x15, b: 0x13, a: 1 };
		expect(ratio(flat, raised)).toBeGreaterThan(1.1);
		expect(ratio(flat, panel)).toBeGreaterThan(1.1);
		expect(ratio(raised, panel)).toBeGreaterThan(1.05);
	});

	it('carries Daylight Broadsheet dark ink at >= 4.5:1 on every step, deepening monotonically with move size', () => {
		let worst = Infinity;
		for (let p = -4; p <= 4 + 1e-9; p += 0.01) {
			worst = Math.min(worst, ratio(INK_LIGHT, srgb(heatTone(p, 'light'))));
		}
		expect(worst).toBeGreaterThanOrEqual(7);

		for (const sign of [1, -1]) {
			let last = 1;
			for (let p = 0.05; p <= HEAT_BOUND + 1e-9; p += 0.05) {
				const tone = heatTone(sign * p, 'light');
				expect(tone.l).toBeLessThan(last);
				last = tone.l;
			}
		}

		// Light flat stone stands apart from light --panel (#faf6ee) and --raised (#fffdf8).
		const flatLight = srgb(HEAT_FLAT_LIGHT);
		const panelLight: Rgba = { r: 0xfa, g: 0xf6, b: 0xee, a: 1 };
		const raisedLight: Rgba = { r: 0xff, g: 0xfd, b: 0xf8, a: 1 };
		expect(ratio(flatLight, panelLight)).toBeGreaterThan(1.2);
		expect(ratio(flatLight, raisedLight)).toBeGreaterThan(1.2);
	});
});

describe('heatSwatches', () => {
	it('samples the function, flat in the middle and the ends at the bound', () => {
		const swatches = heatSwatches(13);
		expect(swatches).toHaveLength(13);
		expect(swatches[0]).toBe(heatColor(-HEAT_BOUND));
		expect(swatches[6]).toBe(heatColor(0));
		expect(swatches[12]).toBe(heatColor(HEAT_BOUND));
		expect(swatches[7]).toBe(heatColor(0.5));
	});
});

describe('heatGroups', () => {
	it('answers nothing before the tape has landed', () => {
		expect(heatGroups(undefined)).toEqual([]);
	});

	it('nests sector → industry → ticker', () => {
		const [tech, energy] = heatGroups(TAPE);

		expect(tech.name).toBe('Technology');
		expect(tech.industries.map((i) => i.name)).toEqual(['Consumer Electronics', 'Semiconductors']);
		expect(tech.industries[1].tiles.map((t) => t.sym)).toEqual(['NVDA', 'AMD']);
		expect(energy.name).toBe('Energy');
	});

	it('files an unclassified name under its own sector rather than a blank group', () => {
		const energy = heatGroups(TAPE)[1];
		expect(energy.industries.map((i) => i.name)).toContain('Energy');
	});

	it("keeps Nasdaq's own industry apart from that fallback, for the card to name as Nasdaq's", () => {
		const [tech, energy] = heatGroups(TAPE);
		const tile = (s: typeof tech, sym: string) =>
			s.industries.flatMap((i) => i.tiles).find((t) => t.sym === sym)!;
		expect(tile(tech, 'NVDA').nasdaqIndustry).toBe('Semiconductors');
		expect(tile(energy, 'CVX').industry).toBe('Energy');
		expect(tile(energy, 'CVX').nasdaqIndustry).toBeUndefined();
	});

	it('weights every group by the tiles actually drawn, not the whole sector', () => {
		const [tech] = heatGroups(TAPE);
		expect(tech.weight).toBe(4e12 + 3e12 + 3e11);
		expect(tech.count).toBe(3);

		// Weighted, so NVDA's −2.4% counts ten times AMD's +0.4%.
		const semis = tech.industries[1];
		expect(semis.pct).toBeCloseTo((3e12 * -2.4 + 3e11 * 0.4) / semis.weight, 10);
	});

	it('sorts sectors, industries and tiles by size', () => {
		const groups = heatGroups(TAPE);
		expect(groups.map((g) => g.weight)).toEqual([...groups.map((g) => g.weight)].sort((a, b) => b - a));
		for (const group of groups) {
			const weights = group.industries.map((i) => i.weight);
			expect(weights).toEqual([...weights].sort((a, b) => b - a));
		}
	});

	it('takes the limit off one global ranking, not the same count per sector', () => {
		// Two names, and both of the largest two are technology.
		const groups = heatGroups(TAPE, 2);
		expect(groups).toHaveLength(1);
		expect(groups[0].name).toBe('Technology');
		expect(groups[0].count).toBe(2);
	});

	it('drops a name with no weight, which has no area to occupy', () => {
		const tape: ApiOverview = {
			...TAPE,
			sectors: [{ name: 'Utilities', fund: 'XLU', weight: 1, pct: 0, names: [name('ZZZ', 'Utilities', 0, 3)] }]
		};
		expect(heatGroups(tape)).toEqual([]);
	});
});

describe('tileLabel', () => {
	const box = (w: number, h: number): Rect => ({ x: 0, y: 0, w, h });
	const tile = (sym: string, pct = -1.2) => ({ sym, pct });

	it('drops the ticker rather than clipping it when there is no room', () => {
		expect(tileLabel(box(8, 8), tile('AAPL'))).toBeUndefined();
	});

	it('sets a large tile large and a small one small', () => {
		const big = tileLabel(box(220, 160), tile('AAPL'))!;
		const small = tileLabel(box(46, 30), tile('AAPL'))!;
		expect(big.size).toBeGreaterThan(small.size);
		expect(big.moveSize).toBeDefined();
	});

	it('caps the size, so one $4tn tile does not set its ticker in 90px', () => {
		expect(tileLabel(box(600, 400), tile('AAPL'))!.size).toBe(30);
	});

	it('keeps a long ticker inside its own width, hairlines included', () => {
		const rect = box(60, 60);
		const label = tileLabel(rect, tile('GOOGL'))!;
		// 0.719em a character is what GOOGL actually measures in the UI face.
		expect(label.size * 'GOOGL'.length * 0.719).toBeLessThanOrEqual(rect.w - 2 + 1e-6);
	});

	it('keeps the move inside it too — a half-read move is worse than none', () => {
		const rect = box(150, 96);
		const label = tileLabel(rect, tile('AMD', -13.03))!;
		expect(label.moveSize).toBeDefined();
		expect('−13.03%'.length * 0.63 * label.moveSize!).toBeLessThanOrEqual(rect.w - 2 + 1e-6);
		expect(label.size * 1.04 + label.moveSize! * 1.04 + 1).toBeLessThanOrEqual(rect.h - 2 + 1e-6);
	});

	it('shrinks the ticker to fit the move, rather than dropping the move', () => {
		// A tile only tall enough for one line at its ticker-filling size can
		// never fit two. Sizing for both is what puts a number on a mid-size tile.
		const label = tileLabel(box(70, 44), tile('WFC'))!;
		expect(label.moveSize).toBeDefined();
		expect(label.size).toBeLessThan((44 - 2) / 1.25);
	});

	it('gives up the move once it cannot be set at 11px', () => {
		const label = tileLabel(box(34, 16), tile('AMD'))!;
		expect(label.moveSize).toBeUndefined();
		expect(label.size).toBeGreaterThanOrEqual(MIN_LABEL);
	});

	it('sets nothing under 11px, on any tile from a sliver to a $4tn name', () => {
		for (let w = 4; w <= 240; w += 3) {
			for (let h = 4; h <= 180; h += 3) {
				for (const t of [tile('A'), tile('GOOGL', -13.03), { sym: 'NVDA' }]) {
					const label = tileLabel(box(w, h), t);
					if (!label) continue;
					expect(label.size).toBeGreaterThanOrEqual(MIN_LABEL);
					if (label.moveSize !== undefined) {
						expect(label.moveSize).toBeGreaterThanOrEqual(MIN_LABEL);
						expect(label.moveSize).toBeLessThanOrEqual(label.size);
						expect(label.size * 1.04 + label.moveSize * 1.04 + 1).toBeLessThanOrEqual(h - 2 + 1e-6);
					}
				}
			}
		}
	});

	it('draws no ticker on a tile that cannot hold one at 11px', () => {
		// AAPL at 11px is 4 × 0.72 × 11 = 31.7px across, plus the two hairlines.
		expect(tileLabel(box(33, 40), tile('AAPL'))).toBeUndefined();
		expect(tileLabel(box(34, 40), tile('AAPL'))?.size).toBeGreaterThanOrEqual(MIN_LABEL);
		// And 11px of height at 1.25 leading.
		expect(tileLabel(box(80, 15), tile('AAPL'))).toBeUndefined();
	});

	it('holds the move at the floor and gives the ticker the rest, rather than dropping it', () => {
		// In proportion the move would be 0.68 of a 14px ticker: 9.5px, too small.
		const label = tileLabel(box(46, 30), tile('AAPL'))!;
		expect(label.moveSize).toBe(MIN_LABEL);
		expect(label.size).toBeGreaterThanOrEqual(MIN_LABEL);
	});

	it('gives W and M the room they take, so "PANW" is not cut at both ends', () => {
		const panw = tileLabel(box(60, 40), tile('PANW'))!;
		const pana = tileLabel(box(60, 40), tile('PANA'))!;
		expect(panw.size).toBeLessThan(pana.size);
		// PANW measures 0.72 × 3 + 0.93 em at 600 weight.
		expect(panw.size * (0.72 * 3 + 0.93)).toBeLessThanOrEqual(58 + 1e-6);
	});

	it('gives G, O and Q wider advance so "GOOG" does not clip at narrow tile edges', () => {
		const goog = tileLabel(box(50, 40), tile('GOOG'))!;
		const aapl = tileLabel(box(50, 40), tile('AAPL'))!;
		expect(goog.size).toBeLessThan(aapl.size);
		expect(goog.size * (0.78 * 4)).toBeLessThanOrEqual(48 + 1e-6);
	});

	it('makes room for a wider move on a name that has one', () => {
		const calm = tileLabel(box(62, 90), tile('AMD', -1.2))!;
		const wild = tileLabel(box(62, 90), tile('AMD', -13.03))!;
		expect(wild.size).toBeLessThan(calm.size);
	});
});

describe('mapLayout', () => {
	const FRAME: Rect = { x: 0, y: 0, w: 1200, h: 700 };
	const boxes = mapLayout(heatGroups(TAPE), FRAME);

	it('draws every tile the tree holds', () => {
		const drawn = boxes.flatMap((s) => s.industries.flatMap((i) => i.tiles.map((t) => t.tile.sym)));
		expect(drawn.sort()).toEqual(['AAPL', 'AMD', 'CVX', 'NVDA', 'XOM']);
	});

	it('keeps every child inside its parent', () => {
		const inside = (child: Rect, parent: Rect) =>
			child.x >= parent.x - 1e-6 &&
			child.y >= parent.y - 1e-6 &&
			child.x + child.w <= parent.x + parent.w + 1e-6 &&
			child.y + child.h <= parent.y + parent.h + 1e-6;

		for (const sector of boxes) {
			expect(inside(sector.rect, FRAME)).toBe(true);
			for (const industry of sector.industries) {
				expect(inside(industry.rect, sector.rect)).toBe(true);
				for (const tile of industry.tiles) expect(inside(tile.rect, industry.rect)).toBe(true);
			}
		}
	});

	it('never lets a header overlap the tiles under it', () => {
		for (const sector of boxes) {
			if (!sector.header) continue;
			const { rect } = sector.header;
			for (const industry of sector.industries) {
				expect(industry.rect.y).toBeGreaterThanOrEqual(rect.y + rect.h - 1e-6);
			}
		}
	});

	it('draws no industry strip: an industry is its tiles, from the header down', () => {
		for (const sector of boxes) {
			const top = sector.header ? sector.header.rect.y + sector.header.rect.h : sector.rect.y;
			const first = Math.min(...sector.industries.map((i) => i.rect.y));
			expect(first).toBeCloseTo(top, 6);
			for (const industry of sector.industries) expect('header' in industry).toBe(false);
		}
	});

	it('sets each sector on its own island, 6px of desk from the next', () => {
		expect(SECTOR_GAP).toBe(6);
		const [a, b] = boxes;
		const gapX = Math.max(b.rect.x - (a.rect.x + a.rect.w), a.rect.x - (b.rect.x + b.rect.w));
		const gapY = Math.max(b.rect.y - (a.rect.y + a.rect.h), a.rect.y - (b.rect.y + b.rect.h));
		expect(Math.max(gapX, gapY)).toBeCloseTo(SECTOR_GAP, 6);
		// And half of it at the map's own edge.
		expect(Math.min(...boxes.map((s) => s.rect.x))).toBeCloseTo(SECTOR_GAP / 2, 6);
	});

	it('spends no strip on a name in a block too small to read it', () => {
		const cramped = mapLayout(heatGroups(TAPE), { x: 0, y: 0, w: 60, h: 40 });
		expect(cramped.every((s) => s.header === undefined)).toBe(true);
	});

	it('answers nothing for a box with no area, rather than a stack of slivers', () => {
		expect(mapLayout(heatGroups(TAPE), { x: 0, y: 0, w: 0, h: 0 })).toEqual([]);
	});
});

describe('mapLayout — the industries still cluster', () => {
	/*
	 * Two industries whose names interleave by weight: a layout by weight alone,
	 * as the board's mock-up draws, would set them semis, software, semis,
	 * software… The nested layout keeps each one a single block.
	 */
	const INTERLEAVED: ApiOverview = {
		...TAPE,
		sectors: [
			{
				name: 'Information Technology',
				fund: 'XLK',
				weight: 40,
				pct: 0,
				names: [
					name('NVDA', 'Semiconductors', 8, -2),
					name('MSFT', 'Computer Software', 7.5, 1),
					name('AVGO', 'Semiconductors', 7, -3),
					name('ORCL', 'Computer Software', 6.5, 0.5),
					name('AMD', 'Semiconductors', 6, -4),
					name('CRM', 'Computer Software', 5.5, 0.2),
					name('MU', 'Semiconductors', 5, -1),
					name('ADBE', 'Computer Software', 4.5, 0.1),
					name('INTC', 'Semiconductors', 4, -2),
					name('NOW', 'Computer Software', 3.5, 1.2),
					name('AAPL', 'Computer Manufacturing', 9, 0.4)
				]
			},
			{
				name: 'Financials',
				fund: 'XLF',
				weight: 20,
				pct: 0,
				names: [
					name('JPM', 'Major Banks', 6, 0.3),
					name('V', 'Business Services', 5.5, 1),
					name('BAC', 'Major Banks', 5, 0.2),
					name('MA', 'Business Services', 4.5, 1.1),
					name('WFC', 'Major Banks', 4, -0.2)
				]
			}
		]
	};

	const overlaps = (a: Rect, b: Rect) =>
		a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

	const hull = (rects: Rect[]): Rect => {
		const x = Math.min(...rects.map((r) => r.x));
		const y = Math.min(...rects.map((r) => r.y));
		return {
			x,
			y,
			w: Math.max(...rects.map((r) => r.x + r.w)) - x,
			h: Math.max(...rects.map((r) => r.y + r.h)) - y
		};
	};

	for (const frame of [
		{ x: 0, y: 0, w: 1144, h: 620 },
		{ x: 0, y: 0, w: 366, h: 980 }
	]) {
		it(`keeps the tiles of one industry contiguous, at ${frame.w}×${frame.h}`, () => {
			const tiles = mapLayout(heatGroups(INTERLEAVED), frame).flatMap((s) =>
				s.industries.flatMap((i) => i.tiles.map((t) => ({ industry: i.industry.name, rect: t.rect })))
			);
			expect(tiles).toHaveLength(16);

			const industries = [...new Set(tiles.map((t) => t.industry))];
			expect(industries).toHaveLength(5);
			for (const industry of industries) {
				// The smallest box around one industry's tiles holds none of another's.
				const around = hull(tiles.filter((t) => t.industry === industry).map((t) => t.rect));
				const intruders = tiles.filter((t) => t.industry !== industry && overlaps(t.rect, around));
				expect(intruders.map((t) => t.industry)).toEqual([]);
			}
		});
	}
});

describe('sectorHeader', () => {
	const island = (w: number, h: number): Rect => ({ x: 10, y: 20, w, h });

	it("is a 23px strip across the island's top", () => {
		expect(sectorHeader(island(400, 300))?.rect).toEqual({ x: 10, y: 20, w: 400, h: SECTOR_HEADER });
	});

	it('carries the move from about 150px across, and the name alone under it', () => {
		expect(sectorHeader(island(SECTOR_MOVE_MIN, 300))?.move).toBe(true);
		expect(sectorHeader(island(SECTOR_MOVE_MIN - 1, 300))?.move).toBe(false);
		expect(sectorHeader(island(60, 300))).toBeDefined();
	});

	it('gives up the move before it cuts the name short', () => {
		// Communication Services beside "+0.21%" is about 210px at 12px, 228 at 13.
		const comms = { name: 'Communication Services', pct: 0.21 };
		expect(sectorHeader(island(190, 300), comms)?.move).toBe(false);
		expect(sectorHeader(island(216, 300), comms)?.move).toBe(true);
		expect(sectorHeader(island(216, 300), comms, 13)?.move).toBe(false);
		expect(sectorHeader(island(190, 300), { name: 'Energy', pct: -1 })?.move).toBe(true);
	});

	it('spends no strip on an island too small to have a body under it, or a name in it', () => {
		expect(sectorHeader(island(400, SECTOR_HEADER + 10))).toBeUndefined();
		expect(sectorHeader(island(30, 300))).toBeUndefined();
	});
});

describe('mapSentence', () => {
	it('says what it is waiting for before the tape lands', () => {
		expect(mapSentence(undefined)).toBe('Reading the tape…');
	});

	it('reads breadth off the tape, not the drawn tiles', () => {
		expect(mapSentence(TAPE)).toContain('3,200 of 5,000 names green');
		expect(mapSentence(TAPE)).toContain('broadly higher');
	});

	it('names the leading and lagging sector', () => {
		expect(mapSentence(TAPE)).toContain('technology leads');
		expect(mapSentence(TAPE)).toContain('energy lags');
	});

	it('says so when the tape carries no sectors at all', () => {
		expect(mapSentence({ ...TAPE, sectors: [] })).toBe('No sector data on the tape right now.');
	});
});

describe('names without a move', () => {
	const PARTIAL: ApiOverview = {
		...TAPE,
		unpriced: 1,
		sectors: [
			{
				name: 'Information Technology',
				fund: 'XLK',
				weight: 20,
				pct: 1,
				names: [
					name('AAPL', 'Computer Manufacturing', 8, 1),
					{ symbol: 'NVDA', name: 'NVIDIA', industry: 'Semiconductors', weight: 8 }
				]
			}
		]
	};

	it('weights a group over the tiles that have a move, not as if the rest were flat', () => {
		const [tech] = heatGroups(PARTIAL);
		expect(tech.pct).toBe(1);
		expect(tech.industries.find((i) => i.name === 'Semiconductors')?.pct).toBeUndefined();
	});

	it('still draws the tile, sized by its weight', () => {
		const [tech] = heatGroups(PARTIAL);
		expect(tech.count).toBe(2);
	});

	it('says so when most of the index has no move', () => {
		const most = { ...PARTIAL, unpriced: 2 };
		expect(mapSentence(most)).toMatch(/could not be established for 2 of 2 names/);
	});

	it('gives a tile with no move room for a dash, not a figure', () => {
		expect(tileLabel({ x: 0, y: 0, w: 60, h: 40 }, { sym: 'NVDA' })?.moveSize).toBeGreaterThan(0);
	});
});

describe('cardWindow', () => {
	const tiles: HeatTile[] = Array.from({ length: 30 }, (_, i) => ({
		sym: `T${i}`,
		name: `Tile ${i}`,
		industry: 'Semiconductors',
		weight: 1000 - i,
		pct: 0
	}));
	const syms = (w: { tiles: HeatTile[] }) => w.tiles.map((t) => t.sym);

	it('lists a short industry whole, with nothing hidden', () => {
		const w = cardWindow(tiles.slice(0, 5), 3);
		expect(syms(w)).toEqual(['T0', 'T1', 'T2', 'T3', 'T4']);
		expect(w).toMatchObject({ start: 0, before: 0, after: 0 });
	});

	it('starts at the top while the hovered name is among the first twelve', () => {
		const w = cardWindow(tiles, 11);
		expect(w.tiles).toHaveLength(12);
		expect(w).toMatchObject({ start: 0, before: 0, after: 18 });
		expect(syms(w)).toContain('T11');
	});

	it('centres on a name in the tail', () => {
		const w = cardWindow(tiles, 18);
		expect(w.tiles).toHaveLength(12);
		expect(w.start).toBe(13);
		expect(syms(w)).toContain('T18');
		expect(w.before + w.tiles.length + w.after).toBe(30);
	});

	it('clamps to the end of the industry rather than drawing a short window', () => {
		const w = cardWindow(tiles, 29);
		expect(w.tiles).toHaveLength(12);
		expect(w).toMatchObject({ start: 18, before: 18, after: 0 });
		expect(syms(w).at(-1)).toBe('T29');
	});

	it('always contains the hovered name', () => {
		for (let i = 0; i < tiles.length; i++) {
			expect(syms(cardWindow(tiles, i))).toContain(`T${i}`);
		}
	});

	it('falls back to the top for a name it cannot find', () => {
		expect(cardWindow(tiles, -1)).toMatchObject({ start: 0, after: 18 });
	});
});

describe('cardPlacement', () => {
	const box: Rect = { x: 0, y: 0, w: 1000, h: 600 };
	const card = { w: 200, h: 150 };
	const overlaps = (a: Rect, b: Rect) =>
		a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
	const inside = (p: { x: number; y: number }) =>
		p.x >= box.x && p.y >= box.y && p.x + card.w <= box.x + box.w && p.y + card.h <= box.y + box.h;

	it('sits right of the tile, tops aligned, a gap away', () => {
		expect(cardPlacement({ x: 100, y: 50, w: 40, h: 30 }, card, box, 6)).toEqual({ x: 146, y: 50 });
	});

	it('flips to the left at the right edge', () => {
		const tile = { x: 900, y: 50, w: 40, h: 30 };
		expect(cardPlacement(tile, card, box, 6)).toEqual({ x: 694, y: 50 });
	});

	it('flips to bottom-aligned at the floor', () => {
		const tile = { x: 100, y: 520, w: 40, h: 60 };
		expect(cardPlacement(tile, card, box, 6)).toEqual({ x: 146, y: 430 });
	});

	it('clamps inside the box when bottom-aligning would cross the top', () => {
		const short = { x: 0, y: 0, w: 1000, h: 120 };
		const p = cardPlacement({ x: 10, y: 10, w: 20, h: 20 }, { w: 200, h: 110 }, short, 6);
		expect(p).toEqual({ x: 36, y: 10 });
	});

	it('goes below a tile too wide to sit beside', () => {
		const tile = { x: 50, y: 40, w: 900, h: 200 };
		expect(cardPlacement(tile, card, box, 6)).toEqual({ x: 50, y: 246 });
	});

	it('goes above a wide tile at the floor', () => {
		const tile = { x: 50, y: 400, w: 900, h: 200 };
		expect(cardPlacement(tile, card, box, 6)).toEqual({ x: 50, y: 244 });
	});

	it('never covers the tile and never leaves the box, across the whole map', () => {
		for (let x = 0; x <= 960; x += 40) {
			for (let y = 0; y <= 570; y += 30) {
				const tile = { x, y, w: 40, h: 30 };
				const p = cardPlacement(tile, card, box);
				expect(inside(p)).toBe(true);
				expect(overlaps(tile, { ...p, ...card })).toBe(false);
			}
		}
	});

	it('stays inside the box when nothing fits without covering the tile', () => {
		const tile = { x: 100, y: 50, w: 850, h: 500 };
		const p = cardPlacement(tile, card, box, 6);
		expect(inside(p)).toBe(true);
	});
});

describe('reduceTape — one reduction for the live map and every replayed frame', () => {
	const rows: TapeRow[] = [
		{ symbol: 'AAPL', name: 'Apple', sector: 'IT', fund: 'XLK', industry: 'Hardware', weight: 6, pct: 1 },
		{ symbol: 'NVDA', name: 'NVIDIA', sector: 'IT', fund: 'XLK', industry: 'Semis', weight: 8, pct: -2 },
		{ symbol: 'MSFT', name: 'Microsoft', sector: 'IT', fund: 'XLK', industry: 'Software', weight: 6 },
		{ symbol: 'XOM', name: 'Exxon', sector: 'Energy', fund: 'XLE', industry: '', weight: 1, pct: 0 }
	];

	it('weights a sector over the members that have a move, and over every member for its size', () => {
		const { sectors } = reduceTape(rows);
		expect(sectors.map((s) => s.name)).toEqual(['IT', 'Energy']);
		expect(sectors[0].weight).toBe(20);
		expect(sectors[0].pct).toBeCloseTo((6 * 1 + 8 * -2) / 14);
		expect(sectors[0].names.map((n) => n.symbol)).toEqual(['NVDA', 'AAPL', 'MSFT']);
		expect(sectors[0].fund).toBe('XLK');
	});

	it('counts breadth over the index; a name with no move is neither green nor red, a flat one neither', () => {
		expect(reduceTape(rows)).toMatchObject({ advancing: 1, declining: 1, unpriced: 1, unchanged: 1 });
	});

	it('leaves a sector with no move at all without one, never zero', () => {
		const { sectors } = reduceTape([{ ...rows[2] }]);
		expect(sectors[0].pct).toBeUndefined();
	});

	it('round-trips an overview through its rows unchanged', () => {
		const overview: ApiOverview = { status: 'Closed', at: 0, ...reduceTape(rows) };
		expect(reduceTape(tapeRows(overview))).toEqual(reduceTape(rows));
	});

	it('overlays a frame: same members, weights and order, new moves and breadth', () => {
		const overview: ApiOverview = { status: 'Closed', at: 0, ...reduceTape(rows) };
		const frame = overlayMoves(overview, (s) => ({ AAPL: -1, NVDA: 1, MSFT: 2 })[s]);
		expect(frame.sectors.map((s) => s.names.map((n) => [n.symbol, n.weight]))).toEqual(
			overview.sectors.map((s) => s.names.map((n) => [n.symbol, n.weight]))
		);
		expect(frame.sectors[0].pct).toBeCloseTo((6 * -1 + 8 * 1 + 6 * 2) / 20);
		expect(frame).toMatchObject({ advancing: 2, declining: 1, unpriced: 1, status: 'Closed' });
		// The layout is the same tree either way, so a frame moves no tile.
		const box = { x: 0, y: 0, w: 400, h: 300 };
		const rects = (o: ApiOverview) =>
			mapLayout(heatGroups(o), box).flatMap((s) => s.industries.flatMap((i) => i.tiles.map((t) => [t.tile.sym, t.rect])));
		expect(rects(frame)).toEqual(rects(overview));
	});
});

describe('breadth remainder (#406)', () => {
	it('counts a name that did not move apart from one with no move', () => {
		const flat = reduceTape([
			{ symbol: 'A', name: 'A', sector: 'S', fund: 'X', industry: '', weight: 1, pct: 1 },
			{ symbol: 'B', name: 'B', sector: 'S', fund: 'X', industry: '', weight: 1, pct: 0 },
			{ symbol: 'C', name: 'C', sector: 'S', fund: 'X', industry: '', weight: 1 }
		]);
		expect(flat).toMatchObject({ advancing: 1, declining: 0, unchanged: 1, unpriced: 1 });
	});

	it('is silent at zero, singular and plural alike, in words', () => {
		expect(breadthRemainder({ unchanged: 0, unpriced: 0 })).toEqual([]);
		expect(breadthRemainder({})).toEqual([]);
		expect(breadthRemainder({ unchanged: 1 })).toEqual(['1 unchanged']);
		expect(breadthRemainder({ unpriced: 1 })).toEqual(['1 without a move']);
		expect(breadthRemainder({ unchanged: 1, unpriced: 12 })).toEqual(['1 unchanged', '12 without a move']);
		expect(breadthRemainder({ unchanged: 1200 })).toEqual(['1,200 unchanged']);
	});

	it('keeps the sentence over the names that moved and says the flat ones', () => {
		const o = { ...TAPE, advancing: 79, declining: 423, unchanged: 1 };
		expect(mapSentence(o)).toContain('79 of 502 names green (1 unchanged)');
		expect(mapSentence({ ...o, unchanged: 0 })).toContain('79 of 502 names green,');
	});
});
