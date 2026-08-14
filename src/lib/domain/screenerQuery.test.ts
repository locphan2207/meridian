import { describe, expect, it } from 'vitest';

import type { ApiRow, ApiUniverseRow } from '$lib/data/api';
import {
	HYDRATED_SORTS,
	loadedCount,
	screen,
	sectorsOf,
	toRow,
	type Filters,
	type ScreenerName
} from './screenerQuery';

const ALL: Filters = { sector: 'All', move: 'All', size: 'All', signal: 'All' };

function universeRow(over: Partial<ApiUniverseRow> = {}): ApiUniverseRow {
	return {
		symbol: 'AAA',
		name: 'A Company',
		px: 100,
		pct: 1,
		marketCap: 50e9,
		sector: 'Technology',
		industry: 'Software',
		...over
	};
}

const name = (over: Partial<ScreenerName> = {}): ScreenerName => ({
	sym: 'AAA',
	name: 'A Company',
	sector: 'Technology',
	cap: 50e9,
	pct: 1,
	px: 100,
	verdict: 'NEUTRAL',
	...over
});

describe('toRow', () => {
	/*
	 * The universe read carries price, move, cap and sector for thousands of
	 * names in one request; P/E, yield, RSI, IV rank and consensus are five
	 * reads *per symbol* and hydrate later. A row must be complete and usable
	 * with only the first half.
	 */
	it('builds a usable row from the bulk half alone', () => {
		const row = toRow(universeRow());
		expect(row.sym).toBe('AAA');
		expect(row.cap).toBe(50e9);
		expect(row.pe).toBeUndefined();
		expect(row.rsi).toBeUndefined();
		expect(row.verdict).toBeDefined();
	});

	it('joins the hydrated half when it arrives', () => {
		const detail: ApiRow = { symbol: 'AAA', peTTM: 22.5, rsi14: 61, consensus: 'Buy' };
		const row = toRow(universeRow(), detail);
		expect(row.pe).toBe(22.5);
		expect(row.rsi).toBe(61);
		expect(row.cons).toBe('Buy');
	});

	it('does not let an un-hydrated RSI veto a verdict', () => {
		// A strong day with no RSI yet is still readable; the check sharpens the
		// verdict when present and is simply not consulted when absent.
		expect(toRow(universeRow({ pct: 2.4 })).verdict).toBe('BULLISH');
	});
});

describe('screen sorting', () => {
	/*
	 * Absent sorts last in *either* direction. Treating it as zero would rank
	 * every un-hydrated row as the cheapest stock on the screen — a screener
	 * whose top result is an artefact of what happened to have loaded.
	 */
	it('puts rows with no value last, ascending and descending alike', () => {
		const rows = [
			name({ sym: 'NOPE' }),
			name({ sym: 'HIGH', pe: 90 }),
			name({ sym: 'LOW', pe: 5 })
		];

		expect(screen(rows, ALL, 'pe', 1).map((r) => r.sym)).toEqual(['LOW', 'HIGH', 'NOPE']);
		expect(screen(rows, ALL, 'pe', -1).map((r) => r.sym)).toEqual(['HIGH', 'LOW', 'NOPE']);
	});

	it('sorts strings and numbers by their own kind of comparison', () => {
		const rows = [name({ sym: 'ZZZ' }), name({ sym: 'AAA' }), name({ sym: 'MMM' })];
		expect(screen(rows, ALL, 'sym', 1).map((r) => r.sym)).toEqual(['AAA', 'MMM', 'ZZZ']);
	});

	it('keeps a zero as a real value rather than an absence', () => {
		const rows = [name({ sym: 'NOPE' }), name({ sym: 'ZERO', dy: 0 }), name({ sym: 'PAYS', dy: 3 })];
		// ZERO pays nothing, which is a reading; NOPE has not hydrated, which is not.
		expect(screen(rows, ALL, 'dy', 1).map((r) => r.sym)).toEqual(['ZERO', 'PAYS', 'NOPE']);
	});
});

describe('screen filtering', () => {
	it('filters by sector', () => {
		const rows = [name({ sym: 'T', sector: 'Technology' }), name({ sym: 'E', sector: 'Energy' })];
		const only = screen(rows, { ...ALL, sector: 'Energy' }, 'sym', 1);
		expect(only.map((r) => r.sym)).toEqual(['E']);
	});

	it('filters by direction of the day move', () => {
		const rows = [name({ sym: 'UP', pct: 2 }), name({ sym: 'DOWN', pct: -2 })];
		expect(screen(rows, { ...ALL, move: 'Up' }, 'sym', 1).map((r) => r.sym)).toEqual(['UP']);
		expect(screen(rows, { ...ALL, move: 'Down' }, 'sym', 1).map((r) => r.sym)).toEqual(['DOWN']);
	});
});

describe('sectorsOf', () => {
	/*
	 * Prepends exactly one "All". The filter bar rendered its own hard-coded
	 * "All" chip beside this list, so the sector row opened with two identical
	 * chips — the second of which was the live one.
	 */
	it('offers All exactly once, first', () => {
		const sectors = sectorsOf([
			name({ sector: 'Technology' }),
			name({ sector: 'Energy' }),
			name({ sector: 'Technology' })
		]);
		expect(sectors[0]).toBe('All');
		expect(sectors.filter((s) => s === 'All')).toHaveLength(1);
	});

	it('lists the rest alphabetically and without repeats', () => {
		const sectors = sectorsOf([
			name({ sector: 'Technology' }),
			name({ sector: 'Energy' }),
			name({ sector: 'Basic Materials' }),
			name({ sector: 'Energy' })
		]);
		expect(sectors).toEqual(['All', 'Basic Materials', 'Energy', 'Technology']);
	});
});

describe('loadedCount', () => {
	/*
	 * Backs the screener's disclosure that a sort over a per-row column only
	 * ordered the rows that have that column. Without it the table shows a
	 * truncated ranking that looks like a whole one.
	 */
	it('counts only the rows carrying a value for the key', () => {
		const rows = [name({ pe: 10 }), name({ pe: 20 }), name(), name()];
		expect(loadedCount(rows, 'pe')).toBe(2);
		expect(loadedCount(rows, 'cap')).toBe(4);
	});

	it('names every per-row column the screener can sort by', () => {
		expect(Object.keys(HYDRATED_SORTS).sort()).toEqual(['cons', 'dy', 'ivr', 'pe', 'rsi']);
		// Columns that arrive with the universe are not in the set, so sorting by
		// them never triggers the disclosure.
		expect(HYDRATED_SORTS.cap).toBeUndefined();
		expect(HYDRATED_SORTS.pct).toBeUndefined();
	});
});
