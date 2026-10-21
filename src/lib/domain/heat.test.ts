import { describe, expect, it } from 'vitest';

import type { ApiOverview } from '$lib/data/api';
import { HEAT_BOUND, heatColor, heatGroups, mapLayout, mapSentence, tileLabel } from './heat';
import type { Rect } from './treemap';

const name = (
	symbol: string,
	industry: string,
	cap: number,
	pct: number
): ApiOverview['sectors'][number]['names'][number] => ({
	symbol,
	name: `${symbol} Inc`,
	industry,
	cap,
	pct
});

const TAPE: ApiOverview = {
	status: 'Open',
	unpriced: 0,
	advancing: 3200,
	declining: 1800,
	at: 0,
	sectors: [
		{
			name: 'Technology',
			cap: 20e12,
			pct: 1.2,
			names: [
				name('AAPL', 'Consumer Electronics', 4e12, 1.5),
				name('NVDA', 'Semiconductors', 3e12, -2.4),
				name('AMD', 'Semiconductors', 3e11, 0.4)
			]
		},
		{
			name: 'Energy',
			cap: 3e12,
			pct: -0.8,
			names: [name('XOM', 'Oil & Gas Integrated', 5e11, -0.9), name('CVX', '', 3e11, -0.5)]
		}
	]
};

describe('heatColor', () => {
	it('is neutral at a flat move, and the same colour either side of zero', () => {
		expect(heatColor(0)).toBe(heatColor(-0));
		expect(heatColor(0)).toBe('#414554');
	});

	it('saturates at the bound rather than running off the end of the scale', () => {
		expect(heatColor(HEAT_BOUND)).toBe(heatColor(40));
		expect(heatColor(-HEAT_BOUND)).toBe(heatColor(-40));
		expect(heatColor(HEAT_BOUND)).not.toBe(heatColor(-HEAT_BOUND));
	});

	it('is monotone: a bigger move is never a step back down the scale', () => {
		const seen = new Map<string, number>();
		for (let p = -4; p <= 4; p += 0.05) {
			const colour = heatColor(p);
			if (!seen.has(colour)) seen.set(colour, seen.size);
		}
		expect([...seen.values()]).toEqual([...seen.values()].sort((a, b) => a - b));
	});

	it('answers the neutral step for a figure that is not a number', () => {
		expect(heatColor(NaN)).toBe(heatColor(0));
		expect(heatColor(Infinity)).toBe(heatColor(HEAT_BOUND));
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

	it('weights every group by the tiles actually drawn, not the whole sector', () => {
		const [tech] = heatGroups(TAPE);
		expect(tech.cap).toBe(4e12 + 3e12 + 3e11);
		expect(tech.count).toBe(3);

		// Cap-weighted, so NVDA's −2.4% counts ten times AMD's +0.4%.
		const semis = tech.industries[1];
		expect(semis.pct).toBeCloseTo((3e12 * -2.4 + 3e11 * 0.4) / semis.cap, 10);
	});

	it('sorts sectors, industries and tiles by size', () => {
		const groups = heatGroups(TAPE);
		expect(groups.map((g) => g.cap)).toEqual([...groups.map((g) => g.cap)].sort((a, b) => b - a));
		for (const group of groups) {
			const caps = group.industries.map((i) => i.cap);
			expect(caps).toEqual([...caps].sort((a, b) => b - a));
		}
	});

	it('takes the limit off one global ranking, not the same count per sector', () => {
		// Two names, and both of the largest two are technology.
		const groups = heatGroups(TAPE, 2);
		expect(groups).toHaveLength(1);
		expect(groups[0].name).toBe('Technology');
		expect(groups[0].count).toBe(2);
	});

	it('drops a name with no market cap, which has no area to occupy', () => {
		const tape: ApiOverview = {
			...TAPE,
			sectors: [{ name: 'Utilities', cap: 1, pct: 0, names: [name('ZZZ', 'Utilities', 0, 3)] }]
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

	it('gives up the move once two lines would both be unreadable', () => {
		const label = tileLabel(box(34, 16), tile('AMD'))!;
		expect(label.moveSize).toBeUndefined();
		expect(label.size).toBeGreaterThanOrEqual(6.2);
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
			for (const industry of sector.industries) {
				expect(industry.rect.y).toBeGreaterThanOrEqual(sector.header.y + sector.header.h - 1e-6);
			}
		}
	});

	it('spends no strip on a name in a block too small to read it', () => {
		const cramped = mapLayout(heatGroups(TAPE), { x: 0, y: 0, w: 60, h: 40 });
		expect(cramped.every((s) => s.header === undefined)).toBe(true);
	});

	it('answers nothing for a box with no area, rather than a stack of slivers', () => {
		expect(mapLayout(heatGroups(TAPE), { x: 0, y: 0, w: 0, h: 0 })).toEqual([]);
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
				cap: 20,
				pct: 1,
				names: [
					name('AAPL', 'Computer Manufacturing', 8, 1),
					{ symbol: 'NVDA', name: 'NVIDIA', industry: 'Semiconductors', cap: 8 }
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
