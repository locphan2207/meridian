import { describe, expect, it } from 'vitest';

import {
	FUNDAMENTALS_MS,
	MAX_AGE_MS,
	fundamentalsFresh,
	packColumns,
	packRow,
	packedBytes,
	partId,
	unpackColumns,
	unpackRow,
	type ColumnRow,
	type ColumnTable
} from './screenColumns';

const NOW = Date.UTC(2026, 10, 5, 18, 0);

const full: ColumnRow = {
	symbol: 'AAPL',
	at: NOW - 60_000,
	fundamentalsAt: NOW - 3_600_000,
	peTTM: 35.21039876,
	dividendYield: 0.41,
	beta: 1.119034,
	rsi14: 58.31274,
	consensus: 'Strong Buy',
	analystCount: 41,
	relative5d: -0.0081234
};

const table = (rows: ColumnRow[], savedAt = NOW): ColumnTable => ({
	savedAt,
	floor: 2e9,
	eligible: rows.length,
	rows
});

describe('a row', () => {
	it('round-trips, to six significant digits and whole seconds', () => {
		const back = unpackRow(packRow(full));
		expect(back).toEqual({
			symbol: 'AAPL',
			at: NOW - 60_000,
			fundamentalsAt: NOW - 3_600_000,
			peTTM: 35.2104,
			dividendYield: 0.41,
			beta: 1.11903,
			rsi14: 58.3127,
			consensus: 'Strong Buy',
			analystCount: 41,
			relative5d: -0.00812340
		});
	});

	it('keeps an absent value absent, never zero', () => {
		const s = packRow({ symbol: 'BRK/B', at: NOW });
		expect(s).toBe(`BRK/B|${NOW / 1000}||||||||`);
		const back = unpackRow(s)!;
		expect(back).toEqual({ symbol: 'BRK/B', at: NOW });
		expect('peTTM' in back).toBe(false);
	});

	it('keeps a real zero as zero', () => {
		const back = unpackRow(packRow({ symbol: 'X', at: NOW, dividendYield: 0, relative5d: 0 }))!;
		expect(back.dividendYield).toBe(0);
		expect(back.relative5d).toBe(0);
	});

	it('drops a non-finite figure rather than storing it', () => {
		expect(unpackRow(packRow({ symbol: 'X', at: NOW, beta: NaN, peTTM: Infinity }))).toEqual({
			symbol: 'X',
			at: NOW
		});
	});

	it('writes ten fields, with no IV rank', () => {
		const s = packRow(full);
		expect(s.split('|')).toHaveLength(10);
		expect(s).toBe(`AAPL|${(NOW - 60_000) / 1000}|${(NOW - 3_600_000) / 1000}|35.2104|0.41|1.11903|58.3127|Strong Buy|41|-0.0081234`);
	});

	it('reads an eleven-field row saved with an IV rank, dropping the rank', () => {
		const legacy = `AAPL|${NOW / 1000}|${NOW / 1000}|35.2104|0.41|1.11903|58.3127|42.5|Buy|41|-0.00812`;
		const back = unpackRow(legacy)!;
		expect(back).toEqual({
			symbol: 'AAPL',
			at: NOW,
			fundamentalsAt: NOW,
			peTTM: 35.2104,
			dividendYield: 0.41,
			beta: 1.11903,
			rsi14: 58.3127,
			consensus: 'Buy',
			analystCount: 41,
			relative5d: -0.00812
		});
		expect('ivRank' in back).toBe(false);
		// Read back, it is written as ten.
		expect(packRow(back).split('|')).toHaveLength(10);
	});

	it('loads a saved table of eleven-field rows warm', () => {
		const legacy = {
			v: 1 as const,
			savedAt: NOW,
			floor: 2e9,
			eligible: 2,
			part: 0,
			parts: 1,
			rows: [`AAPL|${NOW / 1000}||35.2|||58|42.5|Buy|41|`, `MSFT|${NOW / 1000}|||||||||`]
		};
		const back = unpackColumns([legacy], NOW);
		expect(back?.rows).toEqual([
			{ symbol: 'AAPL', at: NOW, peTTM: 35.2, rsi14: 58, consensus: 'Buy', analystCount: 41 },
			{ symbol: 'MSFT', at: NOW }
		]);
	});

	it('reads a malformed field as absent and a malformed row as nothing', () => {
		expect(unpackRow(`X|${NOW / 1000}||abc||||||`)).toEqual({ symbol: 'X', at: NOW });
		expect(unpackRow('X|notatime||||||||')).toBeNull();
		expect(unpackRow(`X|${NOW / 1000}||||||||||`)).toBeNull();
		expect(unpackRow('X|1')).toBeNull();
		expect(unpackRow(42)).toBeNull();
	});

	it('cannot be split by a separator in a consensus', () => {
		const back = unpackRow(packRow({ symbol: 'X', at: NOW, consensus: 'Buy|Hold' }))!;
		expect(back.consensus).toBe('Buy Hold');
	});
});

describe('the table', () => {
	it('is one document while it fits', () => {
		const docs = packColumns(table([full, { symbol: 'MSFT', at: NOW }]));
		expect(docs).toHaveLength(1);
		expect(docs[0]).toMatchObject({ v: 1, part: 0, parts: 1, savedAt: NOW, floor: 2e9, eligible: 2 });
		expect(unpackColumns(docs, NOW)?.rows.map((r) => r.symbol)).toEqual(['AAPL', 'MSFT']);
	});

	it('splits into parts under the byte budget, in order', () => {
		const rows = Array.from({ length: 100 }, (_, i) => ({ ...full, symbol: `S${i}` }));
		const docs = packColumns(table(rows), 1_000);
		expect(docs.length).toBeGreaterThan(5);
		for (const d of docs) {
			expect(d.parts).toBe(docs.length);
			expect(d.rows.reduce((n, s) => n + s.length + 3, 0)).toBeLessThanOrEqual(1_000);
		}
		expect(unpackColumns([...docs].reverse(), NOW)?.rows.map((r) => r.symbol)).toEqual(
			rows.map((r) => r.symbol)
		);
	});

	it('is measured at the size its JSON is', () => {
		const docs = packColumns(table([full]));
		expect(packedBytes(docs)).toBe(JSON.stringify(docs[0]).length);
	});

	it('names its parts latest, latest-1 …', () => {
		expect([0, 1, 2].map(partId)).toEqual(['latest', 'latest-1', 'latest-2']);
	});
});

describe('loading', () => {
	it('is nothing without a latest', () => {
		expect(unpackColumns([], NOW)).toBeNull();
		const [, second] = packColumns(table([full, { ...full, symbol: 'B' }]), 100);
		expect(unpackColumns([second], NOW)).toBeNull();
	});

	it('is nothing for a shape it does not read', () => {
		expect(unpackColumns([{ v: 2, part: 0, parts: 1, savedAt: NOW, floor: 1, eligible: 1, rows: [] }], NOW)).toBeNull();
		expect(unpackColumns([null, 'x', { part: 0 }], NOW)).toBeNull();
	});

	it('drops rows older than seven days, keeping the rest', () => {
		const old = { ...full, symbol: 'OLD', at: NOW - MAX_AGE_MS - 1_000 };
		const edge = { ...full, symbol: 'EDGE', at: NOW - MAX_AGE_MS };
		const got = unpackColumns(packColumns(table([full, old, edge])), NOW);
		expect(got?.rows.map((r) => r.symbol)).toEqual(['AAPL', 'EDGE']);
	});

	it('is nothing when every row is too old', () => {
		const old = { ...full, at: NOW - MAX_AGE_MS - 1_000 };
		expect(unpackColumns(packColumns(table([old])), NOW)).toBeNull();
	});

	it('leaves out a part another save wrote', () => {
		const rows = [full, { ...full, symbol: 'B' }, { ...full, symbol: 'C' }];
		const before = packColumns(table(rows, NOW - 5_400_000), 100);
		const after = packColumns(table(rows, NOW), 100);
		// The new save died after its first part: latest is new, the tail is old.
		const torn = [after[0], ...before.slice(1)];
		expect(unpackColumns(torn, NOW)?.rows.map((r) => r.symbol)).toEqual(['AAPL']);
	});

	it('leaves out a stale part beyond the count latest names', () => {
		const three = packColumns(table([full, { ...full, symbol: 'B' }, { ...full, symbol: 'C' }]), 100);
		const one = packColumns(table([full]), 100);
		// A leftover latest-2 from a larger table, somehow with the same date.
		expect(unpackColumns([...one, three[2]], NOW)?.rows.map((r) => r.symbol)).toEqual(['AAPL']);
	});

	it('keeps the first of a symbol written twice', () => {
		const docs = packColumns(table([full, { ...full, peTTM: 1 }]));
		const got = unpackColumns(docs, NOW)!;
		expect(got.rows).toHaveLength(1);
		expect(got.rows[0].peTTM).toBe(35.2104);
	});

	it('carries the floor and the eligible count', () => {
		expect(unpackColumns(packColumns({ ...table([full]), eligible: 1850 }), NOW)).toMatchObject({
			savedAt: NOW,
			floor: 2e9,
			eligible: 1850
		});
	});
});

describe('fundamentals', () => {
	it('are kept under six hours old and re-read at six', () => {
		expect(fundamentalsFresh({ ...full, fundamentalsAt: NOW - FUNDAMENTALS_MS + 1 }, NOW)).toBe(true);
		expect(fundamentalsFresh({ ...full, fundamentalsAt: NOW - FUNDAMENTALS_MS }, NOW)).toBe(false);
	});

	it('are re-read when never read in full, or for a name never read', () => {
		expect(fundamentalsFresh({ symbol: 'X', at: NOW }, NOW)).toBe(false);
		expect(fundamentalsFresh(undefined, NOW)).toBe(false);
	});
});
