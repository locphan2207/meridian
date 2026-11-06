import { describe, expect, it } from 'vitest';

import type { ApiOverview } from '$lib/data/api';
import {
	HEAT_BOUND,
	cardPlacement,
	cardWindow,
	heatColor,
	heatGroups,
	mapLayout,
	mapSentence,
	overlayMoves,
	reduceTape,
	tapeRows,
	tileLabel,
	type HeatTile,
	type TapeRow
} from './heat';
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
		expect(reduceTape(rows)).toMatchObject({ advancing: 1, declining: 1, unpriced: 1 });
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
