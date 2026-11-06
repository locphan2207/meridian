import { describe, expect, it } from 'vitest';
import {
	completeRun,
	floatFor,
	indexRun,
	parseCount,
	parsePercent,
	symbolKey,
	type FinvizShortIndex
} from './finvizShort';
import { spellSymbol, type ScrapeHeader, type ScrapePart, type ScrapeResult } from './scrape';

const STARTED = '2026-11-06T11:20:00.000Z';
const header = (over: Partial<ScrapeHeader> = {}): ScrapeHeader => ({
	targetId: 'finviz-short',
	runDate: '2026-11-06',
	startedAt: STARTED,
	finishedAt: '2026-11-06T12:51:00.000Z',
	parts: 2,
	pages: 3,
	ok: 2,
	blocked: 0,
	failed: 1,
	...over
});
const part = (n: number, results: ScrapeResult[], over: Partial<ScrapePart> = {}): ScrapePart => ({
	targetId: 'finviz-short',
	part: n,
	runDate: '2026-11-06',
	startedAt: STARTED,
	results,
	...over
});
const page = (symbol: string, fields: ScrapeResult['fields']): ScrapeResult => ({
	id: 'finviz-short',
	symbol,
	url: `https://finviz.com/stock?t=${spellSymbol(symbol, '-')}`,
	status: 200,
	fetchedAt: '2026-11-06T11:21:04.000Z',
	fields
});
const RIVN = page('RIVN', {
	shortFloat: '17.26%',
	shortRatio: '6.53',
	shortInterest: '164.11M',
	sharesFloat: '950.54M',
	sharesOutstanding: '1.46B'
});

describe('parseCount', () => {
	it.each([
		['950.54M', 950_540_000],
		['23.19B', 23_190_000_000],
		['1.46B', 1_460_000_000],
		['812.4K', 812_400],
		['1,234', 1_234],
		['2.1T', 2_100_000_000_000],
		[' 950.54m ', 950_540_000]
	])('%s is %d', (raw, n) => expect(parseCount(raw)).toBe(n));

	it.each([['-'], [''], ['N/A'], ['0'], ['0.00M'], ['-3M'], ['12.3X'], ['1.2.3M']])('%j is absent, never 0', (raw) =>
		expect(parseCount(raw)).toBeUndefined()
	);

	it('null, a list and no field are absent', () => {
		expect(parseCount(null)).toBeUndefined();
		expect(parseCount(undefined)).toBeUndefined();
		expect(parseCount(['950.54M'])).toBeUndefined();
	});
});

describe('parsePercent', () => {
	it('reads the printed percentage', () => {
		expect(parsePercent('17.26%')).toBe(17.26);
		expect(parsePercent('1.30%')).toBe(1.3);
		expect(parsePercent('0.00%')).toBe(0);
	});

	it.each([['-'], [''], ['17.26'], ['%'], ['abc%'], ['-2%']])('%j is absent', (raw) =>
		expect(parsePercent(raw)).toBeUndefined()
	);

	it('null is absent', () => expect(parsePercent(null)).toBeUndefined());
});

describe('symbolKey', () => {
	it("meets the roster's, finviz's and a reader's spellings on the app's", () => {
		for (const s of ['BRK/B', 'BRK-B', 'BRK.B', 'brk.b']) expect(symbolKey(s)).toBe('BRK.B');
		expect(symbolKey('NVDA')).toBe('NVDA');
	});

	it("inverts the scrape's own spelling rule", () => {
		for (const s of ['BRK/B', 'BF/A', 'RIVN']) expect(symbolKey(spellSymbol(s, '-'))).toBe(symbolKey(s));
	});
});

describe('completeRun', () => {
	const a = part(0, [RIVN]);
	const b = part(1, [page('NVDA', { shortFloat: '1.30%', sharesFloat: '23.19B' })]);

	it("is the header's parts in order", () => {
		expect(completeRun(header(), [b, a])?.map((r) => r.symbol)).toEqual(['RIVN', 'NVDA']);
	});

	it('is nothing before any run', () => {
		expect(completeRun(null, [a, b])).toBeNull();
	});

	it('is nothing when a part is missing', () => {
		expect(completeRun(header(), [a, null])).toBeNull();
		expect(completeRun(header(), [a])).toBeNull();
	});

	it('is nothing when a part is another run’s: one that died part-way overwrote it', () => {
		const later = { startedAt: '2026-11-07T11:20:00.000Z', runDate: '2026-11-07' };
		expect(completeRun(header(), [part(0, [RIVN], later), b])).toBeNull();
		expect(completeRun(header(), [a, part(1, [], { runDate: '2026-11-05' })])).toBeNull();
		expect(completeRun(header(), [a, part(1, [], { targetId: 'other' })])).toBeNull();
	});

	it('ignores a stale tail past the header’s count', () => {
		expect(completeRun(header({ parts: 1 }), [a, part(1, [], { startedAt: 'old' })])).toHaveLength(1);
	});
});

describe('indexRun and floatFor', () => {
	const results: ScrapeResult[] = [
		RIVN,
		page('NVDA', { shortFloat: '1.30%', sharesFloat: '23.19B' }),
		page('BRK/B', { shortFloat: '0.81%', sharesFloat: '1.38B' }),
		page('SPY', { shortFloat: null, shortRatio: null, shortInterest: null, sharesFloat: null, sharesOutstanding: null }),
		page('JUNK', { shortFloat: 'n/a', sharesFloat: '-' }),
		{
			id: 'finviz-short',
			symbol: 'GONE',
			url: 'https://finviz.com/stock?t=GONE',
			status: 404,
			fetchedAt: '2026-11-06T11:22:00.000Z',
			error: { message: 'Not Found', source: 'finviz.com', kind: 'not-found' }
		}
	];
	const index: FinvizShortIndex = indexRun(header(), results);
	const NOW = Date.parse('2026-11-06T15:00:00.000Z');

	it('keeps the rows with a figure, by the app’s spelling', () => {
		expect([...index.rows.keys()]).toEqual(['RIVN', 'NVDA', 'BRK.B']);
		expect(index.rows.get('RIVN')).toEqual({
			shortFloatPct: 17.26,
			floatShares: 950_540_000,
			fetchedAt: '2026-11-06T11:21:04.000Z'
		});
	});

	it('answers the wire’s fields, dated by New York’s day of the read', () => {
		expect(floatFor(index, 'RIVN', NOW)).toEqual({
			percentOfFloat: 17.26,
			floatShares: 950_540_000,
			floatSource: 'finviz',
			floatAsOf: '2026-11-06'
		});
		expect(floatFor(index, 'BRK.B', NOW)?.percentOfFloat).toBe(0.81);
		expect(floatFor(index, 'BRK-B', NOW)?.floatShares).toBe(1_380_000_000);
	});

	it('is absent for no row, an all-dash page, junk and an error row', () => {
		for (const s of ['AAPL', 'SPY', 'JUNK', 'GONE']) expect(floatFor(index, s, NOW)).toBeUndefined();
		expect(floatFor(undefined, 'RIVN', NOW)).toBeUndefined();
	});

	it('keeps a field finviz printed as a dash absent, the other present', () => {
		const one = indexRun(header(), [page('X', { shortFloat: '-', sharesFloat: '10.00M' })]);
		expect(floatFor(one, 'X', NOW)).toEqual({ floatShares: 10_000_000, floatSource: 'finviz', floatAsOf: '2026-11-06' });
	});

	it('is absent once the run is more than seven days old', () => {
		const day = 86_400_000;
		const finished = Date.parse(index.finishedAt);
		expect(floatFor(index, 'RIVN', finished + 7 * day)).toBeDefined();
		expect(floatFor(index, 'RIVN', finished + 7 * day + 1)).toBeUndefined();
	});
});
