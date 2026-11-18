import { describe, expect, it } from 'vitest';
import {
	CAP_EM,
	LABEL_CLEAR,
	MAP_LINK,
	MOVE_MIN,
	TICKER_MAX,
	TICKER_MIN,
	drawnTile,
	mapCardTitle,
	mapTileLabel,
	sectorStrip,
	sessionLong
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
	it('sets a large tile at 30px with its move at 0.74 of it', () => {
		const label = mapTileLabel({ cell: cell(300, 274), tickerEm: tickerEm('AAPL'), moveEm: moveEm('+0.39%') });
		expect(label?.ticker.size).toBe(TICKER_MAX);
		expect(label?.move?.size).toBeCloseTo(22.2, 5);
		inside(label!);
	});

	it('takes the smallest of width ÷ 3.4, height ÷ 2.2 and the fitting width', () => {
		// The board's TJX: 59.4 × 37.7 is height-bound at 17.1.
		expect(mapTileLabel({ cell: cell(59.4, 37.7), tickerEm: tickerEm('TJX') })?.ticker.size).toBeCloseTo(37.7 / 2.2, 5);
		// The board's TEL: 34.4 wide is width-bound at 10.1.
		expect(mapTileLabel({ cell: cell(34.4, 29.5), tickerEm: tickerEm('TEL') })?.ticker.size).toBeCloseTo(34.4 / 3.4, 5);
		// A long ticker in a wide-enough tile is bound by its own width with 3px clear.
		const sym = 'GOOGL';
		const fit = mapTileLabel({ cell: cell(60, 200), tickerEm: 1 })!;
		expect(fit.ticker.size).toBeCloseTo(Math.min(60 / 3.4, 58 - 6), 5);
		const wide = mapTileLabel({ cell: cell(60, 200), tickerEm: tickerEm(sym) })!;
		expect(wide.ticker.size).toBeCloseTo((58 - 2 * LABEL_CLEAR) / tickerEm(sym), 5);
		inside(wide);
	});

	it('draws no ticker under 8.5px', () => {
		// 28.9 wide is 8.5 exactly; a hair under is nothing.
		expect(mapTileLabel({ cell: cell(28.9, 40), tickerEm: tickerEm('A') })?.ticker.size).toBeCloseTo(TICKER_MIN, 5);
		expect(mapTileLabel({ cell: cell(28.8, 40), tickerEm: tickerEm('A') })).toBeUndefined();
		expect(mapTileLabel({ cell: cell(60, 18.6), tickerEm: tickerEm('A') })).toBeUndefined();
		expect(mapTileLabel({ cell: cell(3, 3), tickerEm: tickerEm('A') })).toBeUndefined();
	});

	it('drops the move under 8px, keeping the ticker', () => {
		// Ticker 10.8 → move 7.99: under the floor.
		const ticker = 8 / 0.74 - 0.01;
		const under = mapTileLabel({ cell: cell(ticker * 3.4, 100), tickerEm: tickerEm('MPWR') * 0.5, moveEm: moveEm('+1.00%') * 0.5 });
		expect(under?.ticker.size).toBeCloseTo(ticker, 5);
		expect(under?.move).toBeUndefined();
		// Ticker 10.82 → move 8.0: drawn.
		const at = 8 / 0.74 + 0.001;
		const over = mapTileLabel({ cell: cell(at * 3.4, 100), tickerEm: tickerEm('MPWR') * 0.5, moveEm: moveEm('+1.00%') * 0.5 });
		expect(over?.move?.size).toBeGreaterThanOrEqual(MOVE_MIN);
		inside(over!);
	});

	it('drops a move that would not fit across, keeping the ticker', () => {
		const label = mapTileLabel({ cell: cell(50, 60), tickerEm: tickerEm('A'), moveEm: moveEm('−13.03%') });
		// 14.7px ticker, 10.9px move: "−13.03%" is 45.6px against 42px of room.
		expect(label?.ticker.size).toBeCloseTo(50 / 3.4, 5);
		expect(label?.move).toBeUndefined();
		inside(label!);
	});

	it('draws no move for a tile with none', () => {
		expect(mapTileLabel({ cell: cell(300, 274), tickerEm: tickerEm('AAPL') })?.move).toBeUndefined();
	});

	it('never lets a label past its tile, across a sweep of shapes', () => {
		for (let w = 8; w <= 320; w += 7.3) {
			for (let h = 8; h <= 300; h += 9.1) {
				for (const [sym, move] of [
					['A', '+0.12%'],
					['GOOGL', '−13.03%'],
					['WMB', '+104.00%'],
					['BRK.B', '—']
				]) {
					const label = mapTileLabel({ cell: cell(w, h, 11, 17), tickerEm: tickerEm(sym), moveEm: moveEm(move) });
					if (!label) continue;
					expect(label.ticker.size).toBeGreaterThanOrEqual(TICKER_MIN);
					expect(label.ticker.size).toBeLessThanOrEqual(TICKER_MAX);
					if (label.move) expect(label.move.size).toBeGreaterThanOrEqual(MOVE_MIN);
					inside(label);
				}
			}
		}
	});

	it('draws the tile its cell less the 1px seam each side', () => {
		expect(drawnTile(cell(10, 20, 5, 6))).toEqual({ x: 6, y: 7, w: 8, h: 18 });
	});
});

describe('sectorStrip', () => {
	const name = (t: string) => t.length * 7.4; // 11px Onest 600 capitals, tracked
	const move = (t: string) => t.length * 6.6; // 11px Geist Mono

	it('carries the full name and the move where both fit', () => {
		expect(sectorStrip({ name: 'Information Technology', move: '−1.70%' }, 300, name, move)).toEqual({
			name: 'INFORMATION TECHNOLOGY',
			move: '−1.70%'
		});
	});

	it('takes the short form, with the move, where the full name and move do not fit', () => {
		expect(sectorStrip({ name: 'Information Technology', move: '−1.70%' }, 160, name, move)).toEqual({
			name: 'TECHNOLOGY',
			move: '−1.70%'
		});
		for (const [full, short] of [
			['Consumer Discretionary', 'CONSUMER DISC.'],
			['Communication Services', 'COMMUNICATION'],
			['Consumer Staples', 'STAPLES'],
			['Real Estate', 'REAL EST.']
		]) {
			expect(sectorStrip({ name: full, move: '+0.26%' }, 16 + name(short) + 7 + move('+0.26%'), name, move)).toEqual({
				name: short,
				move: '+0.26%'
			});
		}
	});

	it('drops the move where no name fits beside it', () => {
		expect(sectorStrip({ name: 'Utilities', move: '+0.21%' }, 16 + name('UTILITIES') + 2, name, move)).toEqual({
			name: 'UTILITIES'
		});
		expect(sectorStrip({ name: 'Real Estate', move: '+0.21%' }, 16 + name('REAL EST.') + 2, name, move)).toEqual({
			name: 'REAL EST.'
		});
	});

	it('cuts a name with an ellipsis, then says nothing, never running past its island', () => {
		const cut = sectorStrip({ name: 'Materials', move: '+0.1%' }, 16 + name('MATE…'), name, move);
		expect(cut).toEqual({ name: 'MATE…' });
		expect(sectorStrip({ name: 'Materials', move: '+0.1%' }, 20, name, move)).toBeUndefined();
		for (let w = 0; w < 400; w += 3) {
			const strip = sectorStrip({ name: 'Communication Services', move: '−0.44%' }, w, name, move);
			if (!strip) continue;
			const used = name(strip.name) + (strip.move ? 7 + move(strip.move) : 0);
			expect(used).toBeLessThanOrEqual(w - 16);
		}
	});

	it('says a dash for a sector with no average', () => {
		expect(sectorStrip({ name: 'Energy', move: '' }, 300, name, move)).toEqual({ name: 'ENERGY', move: '—' });
	});
});

describe('mapCardTitle', () => {
	it('names the close and its session after the close', () => {
		expect(mapCardTitle('closed', '2026-11-13', '5:02 PM PST')).toEqual({
			title: 'The S&P 500 at the close',
			date: 'Friday, November 13 2026'
		});
		expect(mapCardTitle('pre', '2026-11-13', undefined).date).toBe('Friday, November 13 2026');
	});

	it('names the time on the reader’s clock in the session', () => {
		expect(mapCardTitle('regular', undefined, '11:32 AM PST')).toEqual({ title: 'The S&P 500 at 11:32 AM PST' });
	});

	it('states no date or time it does not have', () => {
		expect(mapCardTitle('closed', undefined, undefined)).toEqual({ title: 'The S&P 500 at the close', date: undefined });
		expect(mapCardTitle('regular', undefined, undefined)).toEqual({ title: 'The S&P 500' });
	});

	it('reads a session date without a zone', () => {
		expect(sessionLong('2026-11-13')).toBe('Friday, November 13 2026');
		expect(sessionLong('2026-13-01')).toBeUndefined();
		expect(sessionLong(undefined)).toBeUndefined();
	});

	it('links to the map', () => {
		expect(MAP_LINK).toBe('https://meridianstock.app/map');
	});
});
