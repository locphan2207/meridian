import { describe as group, expect, it } from 'vitest';
import type { ApiScreenRow } from '$lib/data/api';
import {
	COLUMNS,
	SECTOR_NOTE,
	describe,
	describeParts,
	mobileActiveColumns,
	mobileMetricLabel,
	PRESETS,
	presetLabel,
	parseAmount,
	parseFilter,
	parseQuery,
	runScreen,
	serializeQuery,
	todayOf,
	TODAY_NOTE,
	usesLegacySpelling,
	type ScreenQuery
} from './marketScreen';

const row = (symbol: string, marketCap: number, extra: Partial<ApiScreenRow> = {}): ApiScreenRow => ({
	symbol,
	name: `${symbol} Inc.`,
	sector: 'Technology',
	marketCap,
	...extra
});

const ROWS: ApiScreenRow[] = [
	row('AAPL', 4e12, { px: 270, pct: 1.2, rsi14: 55, exchange: 'Nasdaq' }),
	row('JPM', 8e11, { sector: 'Finance', px: 300, pct: -0.4, rsi14: 41, exchange: 'NYSE' }),
	row('AMD', 4e11, { px: 250, pct: 3.4, rsi14: 72, exchange: 'Nasdaq' }),
	row('SMOL', 3e9, { px: 12, pct: 5.1, exchange: 'Nasdaq' }),
	row('NEWCO', 1e9, { sector: 'Health Care' })
];

const q = (search: string): ScreenQuery => {
	const p = parseQuery(new URLSearchParams(search));
	if (!p.ok) throw new Error(p.error);
	return p.value;
};

group('parseQuery', () => {
	it('defaults an absent sort to market cap, largest first, and page 1', () => {
		expect(q('')).toEqual({ filters: [], sort: 'cap', dir: 'desc', page: 1 });
	});

	it('gives an explicit sort its natural first direction', () => {
		expect(q('sort=sym').dir).toBe('asc');
		expect(q('sort=rsi').dir).toBe('desc');
	});

	it.each([
		['f=nope:gt:1', /No column/],
		// IV rank left with implied vol (November 2026): a URL naming it is any unknown column.
		['f=ivr:gt:50', /No column/],
		['sort=ivr', /No column/],
		['f=cap:is:1', /does not take/],
		['f=sector:gt:1', /does not take/],
		['f=cap:gt:ten', /needs a number/],
		['f=cap:gt:', /no value/],
		['f=cap', /column:op:value/],
		['f=today:is:SPICY', /no value "spicy"/],
		// Signal Read's stance words are not the Today column's values (#417).
		['f=today:is:BULLISH', /no value "bullish"/],
		// The old spelling is read, but only its own three values.
		['f=verdict:is:SPICY', /Today has no value "spicy"/],
		['f=verdict:is:UP|BULLISH', /no value "up"/],
		['f=verdict:gt:1', /does not take/],
		['f=exchange:is:LSE', /no value/],
		['sort=volume', /No column/],
		['dir=up', /Direction/],
		['page=0', /Page/],
		['page=1.5', /Page/],
		['page=abc', /Page/],
		['limit=250', /Unknown parameter/]
	])('rejects %s', (search, error) => {
		const p = parseQuery(new URLSearchParams(search));
		expect(p.ok).toBe(false);
		if (!p.ok) expect(p.error).toMatch(error);
	});

	it('splits a filter on its first two colons only', () => {
		const f = parseFilter('name:has:Class A: B');
		expect(f).toEqual({ ok: true, value: { column: 'name', op: 'has', value: 'Class A: B' } });
	});

	it('round-trips through serializeQuery, leaving defaults out', () => {
		const query = q('f=cap:gt:10000000000&f=sector:is:Technology&sort=pct&dir=desc&page=3');
		expect(q(serializeQuery(query))).toEqual(query);
		expect(serializeQuery(q(''))).toBe('');
	});
});

group('runScreen', () => {
	it('counts every match and pages the sorted result', () => {
		const r = runScreen(ROWS, q('sort=cap&dir=desc'), 2);
		expect(r.total).toBe(5);
		expect(r.pages).toBe(3);
		expect(r.rows.map((x) => x.symbol)).toEqual(['AAPL', 'JPM']);
		expect(runScreen(ROWS, q('page=3'), 2).rows.map((x) => x.symbol)).toEqual(['NEWCO']);
	});

	it('answers a page past the last with no rows and the count', () => {
		const r = runScreen(ROWS, q('page=9'), 2);
		expect(r.rows).toEqual([]);
		expect(r.total).toBe(5);
	});

	it('filters on numbers, sets and text together', () => {
		const r = runScreen(ROWS, q('f=cap:gt:1000000000&f=sector:is:Technology&f=pct:gt:2'));
		expect(r.rows.map((x) => x.symbol)).toEqual(['AMD', 'SMOL']);
		expect(runScreen(ROWS, q('f=sector:not:Technology|Finance')).rows.map((x) => x.symbol)).toEqual(['NEWCO']);
		expect(runScreen(ROWS, q('f=name:has:jp')).rows.map((x) => x.symbol)).toEqual(['JPM']);
		expect(runScreen(ROWS, q('f=exchange:is:nyse')).rows.map((x) => x.symbol)).toEqual(['JPM']);
	});

	it('never treats an absent value as zero, and counts what it could not check', () => {
		// NEWCO has no price; SMOL and NEWCO have no RSI.
		const low = runScreen(ROWS, q('f=pct:lt:1'));
		expect(low.rows.map((x) => x.symbol)).toEqual(['JPM']);
		expect(low.filters[0].unchecked).toBe(1);

		const rsi = runScreen(ROWS, q('f=rsi:lt:50&f=sector:is:Technology'));
		expect(rsi.total).toBe(0);
		expect(rsi.filters[0].unchecked).toBe(1); // SMOL; NEWCO fails the sector
	});

	it('sorts absent values last in both directions, and says how many it ordered', () => {
		const up = runScreen(ROWS, q('sort=rsi&dir=asc'));
		const down = runScreen(ROWS, q('sort=rsi&dir=desc'));
		expect(up.rows.map((x) => x.symbol).slice(0, 3)).toEqual(['JPM', 'AAPL', 'AMD']);
		expect(down.rows.map((x) => x.symbol).slice(0, 3)).toEqual(['AMD', 'AAPL', 'JPM']);
		expect(up.rows.slice(3).map((x) => x.symbol)).toEqual(['SMOL', 'NEWCO']);
		expect(up.sortedOver).toBe(3);
		expect(runScreen(ROWS, q('')).sortedOver).toBeUndefined();
	});

	it('names the filter that emptied the result, when one does', () => {
		const r = runScreen(ROWS, q('f=sector:is:Finance&f=pct:gt:2'));
		expect(r.total).toBe(0);
		// Dropping the move leaves JPM; dropping the sector leaves AMD and SMOL.
		expect(r.blocking).toEqual({ index: 0, wouldShow: 2 });
		expect(runScreen(ROWS, q('f=cap:gt:1')).blocking).toBeUndefined();
	});

	it('reports no blocking filter when no single one explains it', () => {
		const r = runScreen(ROWS, q('f=sector:is:Energy&f=pct:gt:50'));
		expect(r.total).toBe(0);
		expect(r.blocking).toBeUndefined();
	});
});

group('words', () => {
	it('reads amounts as a reader writes them', () => {
		expect(parseAmount('10B')).toBe(1e10);
		expect(parseAmount('$1.5t')).toBe(1.5e12);
		expect(parseAmount('-3%')).toBe(-3);
		expect(parseAmount('−2')).toBe(-2);
		expect(parseAmount('1,000')).toBe(1000);
		expect(parseAmount('ten')).toBeUndefined();
		expect(parseAmount('')).toBeUndefined();
	});

	it('describes a filter as its token reads', () => {
		expect(describe({ column: 'cap', op: 'gt', value: '10000000000' })).toBe('Market cap > $10B');
		expect(describe({ column: 'cap', op: 'gte', value: '1000000000000' })).toBe('Market cap ≥ $1T');
		expect(describe({ column: 'pct', op: 'lte', value: '-3' })).toBe('Chg % ≤ -3%');
		expect(describe({ column: 'sector', op: 'is', value: 'Technology|Finance' })).toBe(
			'Nasdaq sector is Technology or Finance'
		);
		// The URL token stays `sector`; only the words say whose scheme it is (#404).
		expect(COLUMNS.sector.label).toBe('Nasdaq sector');
		expect(SECTOR_NOTE).toMatch(/not GICS/);
		expect(describe({ column: 'today', op: 'not', value: 'DOWN|MIXED' })).toBe('Today is not Down or Mixed');
	});

	it('splits a token into column, operator and value, which join to its words', () => {
		const f = { column: 'cap', op: 'gte', value: '1000000000000' } as const;
		expect(describeParts(f)).toEqual({ label: 'Market cap', op: '≥', value: '$1T' });
		const { label, op, value } = describeParts(f);
		expect(`${label} ${op} ${value}`).toBe(describe(f));
	});

	it('words every preset in plain English', () => {
		expect(PRESETS.map(presetLabel)).toEqual([
			'Up more than 3%',
			'Down more than 3%',
			'Market cap over $10B',
			'Today is up',
			'Today is down',
			'RSI under 30',
			'RSI over 70'
		]);
	});

	it('words a filter no preset carries without inventing a direction', () => {
		expect(presetLabel({ column: 'pct', op: 'gt', value: '-2' })).toBe('Chg % over -2%');
		expect(presetLabel({ column: 'pe', op: 'lte', value: '15' })).toBe('P/E at most 15');
		expect(presetLabel({ column: 'cap', op: 'gte', value: '2000000000' })).toBe('Market cap at least $2B');
	});

	it('every preset is a filter the URL grammar accepts', () => {
		for (const f of PRESETS) expect(parseFilter(`${f.column}:${f.op}:${f.value}`)).toEqual({ ok: true, value: f });
	});

	it('gives Today no value without a move', () => {
		expect(todayOf(undefined, 30, 'Buy')).toBeUndefined();
		expect(todayOf(1, undefined, undefined)).toBe('UP');
		expect(todayOf(1, 75, undefined)).toBe('MIXED');
		expect(todayOf(1, 50, 'Hold')).toBe('MIXED');
		expect(todayOf(0.2, undefined, undefined)).toBe('MIXED');
		expect(todayOf(-1, undefined, undefined)).toBe('DOWN');
		expect(todayOf(-1, 40, 'Buy')).toBe('MIXED');
	});
});

group('the Today column (#417)', () => {
	it('is a closed set of a move\'s words, never Signal Read\'s', () => {
		expect(COLUMNS.today.label).toBe('Today');
		expect(COLUMNS.today.values).toEqual(['UP', 'DOWN', 'MIXED']);
		const words = [
			COLUMNS.today.label,
			TODAY_NOTE,
			...PRESETS.map(presetLabel),
			...['UP', 'DOWN', 'MIXED'].map((v) => describe({ column: 'today', op: 'is', value: v }))
		].join(' ');
		expect(words).not.toMatch(/signal|bullish|bearish|neutral/i);
	});

	it('reads a bookmark in the old spelling as the same screen in the new', () => {
		expect(q('f=verdict:is:BULLISH')).toEqual(q('f=today:is:UP'));
		expect(q('f=verdict:is:BEARISH')).toEqual(q('f=today:is:DOWN'));
		expect(q('f=verdict:not:bearish|Neutral')).toEqual(q('f=today:not:DOWN|MIXED'));
		expect(q('sort=verdict&dir=asc')).toEqual(q('sort=today&dir=asc'));
		expect(q('sort=verdict').dir).toBe('asc');
		expect(serializeQuery(q('f=verdict:is:BULLISH&sort=verdict&dir=desc'))).toBe(
			'f=today%3Ais%3AUP&sort=today&dir=desc'
		);
	});

	it('filters the old spelling exactly as the new', () => {
		const rows = [
			row('UPCO', 1e10, { pct: 2, today: 'UP' }),
			row('DNCO', 1e10, { pct: -2, today: 'DOWN' }),
			row('MXCO', 1e10, { pct: 0.1, today: 'MIXED' })
		];
		const syms = (s: string) => runScreen(rows, q(s)).rows.map((r) => r.symbol);
		expect(syms('f=verdict:is:BULLISH')).toEqual(['UPCO']);
		expect(syms('f=verdict:is:BULLISH')).toEqual(syms('f=today:is:UP'));
		expect(syms('f=verdict:is:BEARISH')).toEqual(syms('f=today:is:DOWN'));
	});

	it('says when an address needs rewriting to the new spelling', () => {
		expect(usesLegacySpelling(new URLSearchParams('f=verdict:is:BULLISH'))).toBe(true);
		expect(usesLegacySpelling(new URLSearchParams('sort=verdict'))).toBe(true);
		expect(usesLegacySpelling(new URLSearchParams('f=today:is:UP&sort=today'))).toBe(false);
		expect(usesLegacySpelling(new URLSearchParams('f=name:has:verdict:'))).toBe(false);
	});
});

group('a row with no market cap (a name on its split day)', () => {
	const SPLIT = { symbol: 'SNDK', name: 'Sandisk', sector: 'Technology', px: 94.395, pct: -2.71 } satisfies ApiScreenRow;
	const rows = [...ROWS, SPLIT];

	it('sorts after every known cap in either direction, and is not checked by a cap filter', () => {
		expect(runScreen(rows, q('sort=cap&dir=desc')).rows.at(-1)?.symbol).toBe('SNDK');
		expect(runScreen(rows, q('sort=cap&dir=asc')).rows.at(-1)?.symbol).toBe('SNDK');
		expect(runScreen(rows, q('f=cap:gt:1000000000')).rows.map((r) => r.symbol)).not.toContain('SNDK');
	});
	it('ties on another column put it last, never as zero', () => {
		const tied = [row('A', 5e9, { pct: 1 }), { ...SPLIT, pct: 1 }, row('B', 6e9, { pct: 1 })];
		expect(runScreen(tied, q('sort=pct&dir=desc')).rows.map((r) => r.symbol)).toEqual(['B', 'A', 'SNDK']);
	});
});

group('mobileActiveColumns (#458)', () => {
	it('returns nothing for the untouched default query or filters on visible columns', () => {
		expect(mobileActiveColumns(q(''))).toEqual([]);
		expect(mobileActiveColumns(q('f=pct:gt:3'))).toEqual([]);
		expect(mobileActiveColumns(q('f=px:gt:100&f=sym:has:AA&sort=pct&dir=desc'))).toEqual([]);
	});

	it('surfaces each hidden filtered column in order, deduplicated', () => {
		expect(mobileActiveColumns(q('f=rsi:lt:30'))).toEqual(['rsi']);
		expect(mobileActiveColumns(q('f=cap:gt:10000000000'))).toEqual(['cap']);
		expect(mobileActiveColumns(q('f=pe:lt:15'))).toEqual(['pe']);
		expect(mobileActiveColumns(q('f=cap:gt:10000000000&f=rsi:lt:30&f=rsi:gt:10'))).toEqual(['cap', 'rsi']);
		expect(mobileActiveColumns(q('f=pct:gt:3&f=today:is:UP&f=sector:is:Technology'))).toEqual([
			'today',
			'sector'
		]);
	});

	it('surfaces an explicit sort on a hidden column, including reversing the default cap sort', () => {
		expect(mobileActiveColumns(q('sort=pe&dir=asc'))).toEqual(['pe']);
		expect(mobileActiveColumns(q('sort=cap&dir=asc'))).toEqual(['cap']);
		expect(mobileActiveColumns(q('f=rsi:lt:30&sort=pe&dir=asc'))).toEqual(['rsi', 'pe']);
		expect(mobileActiveColumns(q('f=pe:lt:15&sort=pe&dir=asc'))).toEqual(['pe']);
	});

	it('surfaces non-table filterable columns added via the filter builder', () => {
		expect(mobileActiveColumns(q('f=beta:gt:1.5&f=rel5d:gt:5&f=exchange:is:NYSE'))).toEqual([
			'beta',
			'rel5d',
			'exchange'
		]);
	});

	it('uses compact labels for mobile sub-lines', () => {
		expect(mobileMetricLabel('cap')).toBe('Mkt cap');
		expect(mobileMetricLabel('sector')).toBe('Sector');
		expect(mobileMetricLabel('rsi')).toBe('RSI');
		expect(mobileMetricLabel('pe')).toBe('P/E');
		expect(mobileMetricLabel('today')).toBe('Today');
	});
});
