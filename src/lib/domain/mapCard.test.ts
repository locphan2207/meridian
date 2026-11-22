import { describe, expect, it } from 'vitest';
import {
	CAP_EM,
	HEADER_FUNDS,
	LABEL_CLEAR,
	MAP_LINK,
	MOVE_MIN,
	MOVE_RATIO,
	STRIP_GAP,
	STRIP_PAD,
	STRIP_PX,
	STRIP_SMALL_PX,
	TICKER_MAX,
	TICKER_MIN,
	drawnTile,
	mapCardTitle,
	mapTileLabel,
	sectorStrip,
	sessionLong,
	sessionShort
} from './mapCard';
import type { Rect } from './treemap';

/* Widths at 1px, near what the faces measure: Onest 600 capitals ~0.68em, Geist Mono 0.6em. */
const tickerEm = (sym: string) => sym.length * 0.68;
const moveEm = (move: string) => move.length * 0.6;

const cell = (w: number, h: number, x = 0, y = 0): Rect => ({ x, y, w, h });

/** Every line of a label inside its drawn tile, with the clearance, on both axes. */
function inside(label: NonNullable<ReturnType<typeof mapTileLabel>>) {
	const { tile, x } = label;
	const lines = [label.ticker, ...(label.move ? [label.move] : [])];
	for (const line of lines) {
		expect(x - line.width / 2).toBeGreaterThanOrEqual(tile.x + LABEL_CLEAR - 1e-9);
		expect(x + line.width / 2).toBeLessThanOrEqual(tile.x + tile.w - LABEL_CLEAR + 1e-9);
		expect(line.y).toBeLessThanOrEqual(tile.y + tile.h);
		expect(line.y - CAP_EM * line.size).toBeGreaterThanOrEqual(tile.y);
	}
}

describe('mapTileLabel', () => {
	it('sets a large tile at 54px with its move at 0.74 of it', () => {
		const label = mapTileLabel({ cell: cell(300, 274), tickerEm: tickerEm('AAPL'), moveEm: moveEm('+0.39%') });
		expect(label?.ticker.size).toBe(TICKER_MAX);
		expect(TICKER_MAX).toBe(54);
		expect(label?.move?.size).toBeCloseTo(54 * MOVE_RATIO, 5);
		inside(label!);
	});

	it('takes the smallest of width ÷ 3.4, height ÷ 2.2 and the fitting width', () => {
		// The board's AMD: a 168 × 89 cell is height-bound at 40.5.
		expect(mapTileLabel({ cell: cell(168.2, 89), tickerEm: tickerEm('AMD') })?.ticker.size).toBeCloseTo(89 / 2.2, 5);
		// The board's CSCO: 93.8 wide is width-bound at 27.6.
		expect(mapTileLabel({ cell: cell(93.8, 67.3), tickerEm: tickerEm('CSCO') })?.ticker.size).toBeCloseTo(93.8 / 3.4, 5);
		// A long ticker in a wide-enough tile is bound by its own width with 5px clear.
		const wide = mapTileLabel({ cell: cell(160, 300), tickerEm: tickerEm('GOOGL') })!;
		expect(wide.ticker.size).toBeCloseTo((158 - 2 * LABEL_CLEAR) / tickerEm('GOOGL'), 5);
		inside(wide);
	});

	it('clears each side by 5px', () => {
		expect(LABEL_CLEAR).toBe(5);
	});

	it('draws no ticker under 26px', () => {
		expect(TICKER_MIN).toBe(26);
		// 88.4 wide is 26 exactly; a hair under is nothing.
		expect(mapTileLabel({ cell: cell(88.4, 100), tickerEm: tickerEm('A') })?.ticker.size).toBeCloseTo(TICKER_MIN, 5);
		expect(mapTileLabel({ cell: cell(88.3, 100), tickerEm: tickerEm('A') })).toBeUndefined();
		// 57.2 tall is 26 exactly.
		expect(mapTileLabel({ cell: cell(200, 57.2), tickerEm: tickerEm('A') })?.ticker.size).toBeCloseTo(TICKER_MIN, 5);
		expect(mapTileLabel({ cell: cell(200, 57.1), tickerEm: tickerEm('A') })).toBeUndefined();
		// What #271 labelled at 8.5–25px is now unlabelled.
		expect(mapTileLabel({ cell: cell(59.4, 37.7), tickerEm: tickerEm('TJX') })).toBeUndefined();
		expect(mapTileLabel({ cell: cell(3, 3), tickerEm: tickerEm('A') })).toBeUndefined();
	});

	it('drops the move under 22px, keeping the ticker', () => {
		expect(MOVE_MIN).toBe(22);
		// Ticker 29.7 → move 21.99: under the floor.
		const ticker = 22 / MOVE_RATIO - 0.01;
		const under = mapTileLabel({ cell: cell(ticker * 3.4, 300), tickerEm: tickerEm('MU'), moveEm: moveEm('+1.00%') * 0.5 });
		expect(under?.ticker.size).toBeCloseTo(ticker, 5);
		expect(under?.move).toBeUndefined();
		// Ticker 29.73 → move 22.0: drawn.
		const at = 22 / MOVE_RATIO + 0.001;
		const over = mapTileLabel({ cell: cell(at * 3.4, 300), tickerEm: tickerEm('MU'), moveEm: moveEm('+1.00%') * 0.5 });
		expect(over?.move?.size).toBeGreaterThanOrEqual(MOVE_MIN);
		inside(over!);
	});

	it('drops a move that would not fit across, keeping the ticker', () => {
		const label = mapTileLabel({ cell: cell(102, 200), tickerEm: tickerEm('A'), moveEm: moveEm('−13.03%') });
		// 30px ticker, 22.2px move: "−13.03%" is 93.2px against 90px of room.
		expect(label?.ticker.size).toBeCloseTo(102 / 3.4, 5);
		expect(label?.move).toBeUndefined();
		inside(label!);
	});

	it('drops a move that would not fit below, keeping the ticker', () => {
		// Height-bound at 30px: the pair needs (0.956 + 0.187 + 0.74) × 30 + 10 ≈ 66.5px, the tile has 64.
		const label = mapTileLabel({ cell: cell(300, 66), tickerEm: tickerEm('A'), moveEm: moveEm('+1%') });
		expect(label?.ticker.size).toBeCloseTo(30, 5);
		expect(label?.move).toBeUndefined();
		inside(label!);
	});

	it('draws no move for a tile with none', () => {
		expect(mapTileLabel({ cell: cell(300, 274), tickerEm: tickerEm('AAPL') })?.move).toBeUndefined();
	});

	it('never lets a label past its tile, nor under its floors, across a sweep of shapes', () => {
		let labelled = 0;
		for (let w = 8; w <= 420; w += 7.3) {
			for (let h = 8; h <= 320; h += 9.1) {
				for (const [sym, move] of [
					['A', '+0.12%'],
					['GOOGL', '−13.03%'],
					['WMB', '+104.00%'],
					['BRK.B', '—']
				]) {
					const label = mapTileLabel({ cell: cell(w, h, 11, 17), tickerEm: tickerEm(sym), moveEm: moveEm(move) });
					if (!label) continue;
					labelled++;
					expect(label.ticker.size).toBeGreaterThanOrEqual(TICKER_MIN);
					expect(label.ticker.size).toBeLessThanOrEqual(TICKER_MAX);
					if (label.move) expect(label.move.size).toBeGreaterThanOrEqual(MOVE_MIN);
					inside(label);
				}
			}
		}
		expect(labelled).toBeGreaterThan(0);
	});

	it('draws the tile its cell less the 1px seam each side', () => {
		expect(drawnTile(cell(10, 20, 5, 6))).toEqual({ x: 6, y: 7, w: 8, h: 18 });
	});
});

describe('sectorStrip', () => {
	// Onest 600 capitals, tracked 0.06em: ~0.74em a character; Geist Mono 0.6em.
	const name = (t: string, size: number) => t.length * 0.74 * size;
	const move = (t: string, size: number) => t.length * 0.6 * size;
	const pad = 2 * STRIP_PAD;

	it('carries the full name at 22px and the move where both fit', () => {
		expect(sectorStrip({ name: 'Information Technology', move: '−1.70%' }, 540, name, move)).toEqual({
			name: 'INFORMATION TECHNOLOGY',
			size: STRIP_PX,
			move: '−1.70%'
		});
		expect(STRIP_PX).toBe(22);
	});

	it('keeps the full name and drops the move where only the name fits', () => {
		// The board's Consumer Staples: the full name alone, never the short form for the move's sake.
		const w = pad + name('CONSUMER STAPLES', 22) + 4;
		expect(sectorStrip({ name: 'Consumer Staples', move: '+0.26%' }, w, name, move)).toEqual({
			name: 'CONSUMER STAPLES',
			size: 22
		});
	});

	it('takes the short form at 22px where the full name does not fit', () => {
		for (const [full, short] of [
			['Information Technology', 'TECHNOLOGY'],
			['Consumer Discretionary', 'CONSUMER DISC.'],
			['Communication Services', 'COMMUNICATION'],
			['Consumer Staples', 'STAPLES'],
			['Real Estate', 'REAL EST.']
		]) {
			expect(sectorStrip({ name: full, move: '+0.26%' }, pad + name(short, 22), name, move)).toEqual({ name: short, size: 22 });
			// The move follows the short form where both fit and the full name still does not.
			const both = name(short, 22) + STRIP_GAP + move('+0.26%', 22);
			if (both < name(full.toUpperCase(), 22))
				expect(sectorStrip({ name: full, move: '+0.26%' }, pad + both, name, move)).toEqual({ name: short, size: 22, move: '+0.26%' });
		}
	});

	it('steps down to 18px only where no form fits at 22px', () => {
		// The board's Utilities, which has no short form.
		const w = pad + name('UTILITIES', 18) + 1;
		expect(sectorStrip({ name: 'Utilities', move: '+0.21%' }, w, name, move)).toEqual({ name: 'UTILITIES', size: STRIP_SMALL_PX });
		expect(sectorStrip({ name: 'Real Estate', move: '+0.21%' }, pad + name('REAL EST.', 18), name, move)).toEqual({
			name: 'REAL EST.',
			size: 18
		});
	});

	it('says nothing where no form fits, and never cuts a name', () => {
		expect(sectorStrip({ name: 'Real Estate', move: '+0.1%' }, pad + name('REAL EST.', 18) - 1, name, move)).toBeUndefined();
		expect(sectorStrip({ name: 'Materials', move: '+0.1%' }, 20, name, move)).toBeUndefined();
	});

	it('never runs past its own island, so never over a neighbour’s strip', () => {
		for (const sector of ['Information Technology', 'Communication Services', 'Utilities', 'Real Estate', 'Energy']) {
			for (let w = 0; w < 600; w += 3) {
				const strip = sectorStrip({ name: sector, move: '−0.44%' }, w, name, move);
				if (!strip) continue;
				expect([STRIP_PX, STRIP_SMALL_PX]).toContain(strip.size);
				const used = name(strip.name, strip.size) + (strip.move ? STRIP_GAP + move(strip.move, strip.size) : 0);
				expect(used).toBeLessThanOrEqual(w - pad);
			}
		}
	});

	it('says a dash for a sector with no average', () => {
		expect(sectorStrip({ name: 'Energy', move: '' }, 300, name, move)).toEqual({ name: 'ENERGY', size: 22, move: '—' });
	});
});

describe('mapCardTitle', () => {
	it('names the close and its session after the close', () => {
		expect(mapCardTitle('closed', '2026-11-13', '5:02 PM PST')).toEqual({
			title: 'S&P 500',
			when: 'at the close · Nov 13 2026',
			date: 'Friday, November 13 2026'
		});
		expect(mapCardTitle('pre', '2026-11-13', undefined).when).toBe('at the close · Nov 13 2026');
	});

	it('names the time on the reader’s clock in the session', () => {
		expect(mapCardTitle('regular', undefined, '11:32 AM PST')).toEqual({ title: 'S&P 500', when: 'at 11:32 AM PST' });
	});

	it('states no date or time it does not have', () => {
		expect(mapCardTitle('closed', undefined, undefined)).toEqual({ title: 'S&P 500', when: 'at the close', date: undefined });
		expect(mapCardTitle('regular', undefined, undefined)).toEqual({ title: 'S&P 500' });
	});

	it('reads a session date without a zone', () => {
		expect(sessionLong('2026-11-13')).toBe('Friday, November 13 2026');
		expect(sessionShort('2026-11-13')).toBe('Nov 13 2026');
		expect(sessionShort('2026-01-02')).toBe('Jan 2 2026');
		expect(sessionLong('2026-13-01')).toBeUndefined();
		expect(sessionShort('2026-13-01')).toBeUndefined();
		expect(sessionLong(undefined)).toBeUndefined();
	});

	it('names SPY and QQQ in the header, not DIA or IWM', () => {
		expect([...HEADER_FUNDS]).toEqual(['SPY', 'QQQ']);
	});

	it('links to the map', () => {
		expect(MAP_LINK).toBe('https://meridianstock.app/map');
	});
});
