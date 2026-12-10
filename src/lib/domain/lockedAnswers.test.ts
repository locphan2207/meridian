import { describe, expect, it } from 'vitest';

import type {
	ApiBar,
	ApiEarningsHistory,
	ApiInsiderTrade,
	ApiMacro,
	ApiNote,
	ApiOwnership
} from '$lib/data/api';
import { isLocked } from '$lib/data/api';
import { earningsLocked, macroLocked, noteIndexLocked, ownershipLocked } from './lockedAnswers';
import { readFor } from './signalRead';

/**
 * The locked answers (owner, 10 December 2026: the whole feature is locked).
 * Each keeps only what a free feature reads, so the tests ask three things of
 * every one: it keeps that and nothing the locked surface would draw, it
 * **omits** (never empties) what it withholds, and a failure survives it. The
 * last block is the promise Signal Read makes: the sentence does not change
 * by plan.
 */

const NOW = Date.parse('2026-12-08T15:00:00Z');
const TODAY = '2026-12-08';

const earnings: ApiEarningsHistory = {
	symbol: 'NVDA',
	quarters: 4,
	origin: 'surprise',
	at: NOW,
	prints: [
		{ period: 'Jan 2026', reported: '2026-02-25', epsEstimate: 0.85, epsActual: 0.89, revenueActual: 39e9 },
		{ period: 'Oct 2026', reported: '2026-11-19', epsEstimate: 1.25, epsActual: 1.3, revenueActual: 57e9 },
		{ period: 'Jul 2026', reported: '2026-08-27', epsEstimate: 1.01, epsActual: 1.05 },
		{ period: 'Apr 2026', reported: '2026-05-28', epsEstimate: 0.93 }
	]
};

const trade = (insider: string, date: string, kind: ApiInsiderTrade['kind']): ApiInsiderTrade => ({
	insider,
	relation: 'Officer',
	date,
	type: kind,
	kind,
	shares: 1000,
	direct: true
});

const ownership: ApiOwnership = {
	symbol: 'NVDA',
	insiderSentence: 'Two insiders sold.',
	insiderSummary: { buys3m: 11 },
	trades: [
		trade('A. Seller', '2026-11-20', 'market-sell'),
		trade('B. Seller', '2026-10-02', 'market-sell'),
		trade('C. Plan', '2026-11-01', 'scheduled-sell')
	],
	institutionalSentence: 'The register is net buying.',
	institutional: { holders: 4210, institutionalPct: 67.1 },
	holders: [10, 70, 40, 90, 20, 60, 30, 80].map((n) => ({
		name: `Holder ${n}`,
		filed: '2026-09-30',
		sharesHeld: n * 1e6
	})),
	modalFiling: '2026-09-30',
	net: 12e6,
	partial: [],
	at: NOW
};

describe('earningsLocked', () => {
	const locked = earningsLocked(earnings);

	it('keeps every print as a mark, with nothing the check or a badge does not read', () => {
		expect(locked.prints.map((m) => m.period)).toEqual(['Jan 2026', 'Oct 2026', 'Jul 2026', 'Apr 2026']);
		for (const mark of locked.prints) {
			for (const key of Object.keys(mark)) expect(['period', 'reported', 'epsEstimate', 'epsActual']).toContain(key);
		}
		// Absent stays absent: no actual on file is no `epsActual`, never 0.
		expect('epsActual' in locked.prints.find((m) => m.period === 'Apr 2026')!).toBe(false);
	});

	it('omits revenue, the span and the origin, and is marked locked', () => {
		expect(JSON.stringify(locked)).not.toMatch(/revenue/);
		for (const key of ['quarters', 'origin', 'at']) expect(key in locked).toBe(false);
		expect(locked.locked).toBe('earnings');
		expect(isLocked(locked)).toBe(true);
	});

	it('keeps `missing`, so an undated quarter still reads as one', () => {
		expect(earningsLocked({ ...earnings, missing: ['Jan 2027'] }).missing).toEqual(['Jan 2027']);
		expect('missing' in locked).toBe(false);
	});

	it('answers a history with no prints with no print, not a made-up one', () => {
		expect(earningsLocked({ ...earnings, prints: [], quarters: 0 }).prints).toEqual([]);
	});
});

describe('ownershipLocked', () => {
	const locked = ownershipLocked(ownership, TODAY);

	it('carries the insider check, judged on the whole record', () => {
		expect(locked.insider.verdict).toBe('BEARISH');
		expect(locked.insider.value).toBe('0 buy · 2 sell');
	});

	it('omits the holders, the rows, the counters, the aggregates, the sentences and the dates', () => {
		for (const key of [
			'holders',
			'trades',
			'insiderSummary',
			'institutional',
			'insiderSentence',
			'institutionalSentence',
			'net',
			'modalFiling',
			'at'
		]) {
			expect(key in locked).toBe(false);
		}
		expect(Object.keys(locked).sort()).toEqual(['insider', 'locked', 'partial', 'symbol']);
	});

	it('keeps a failed Form 4 read as a failure, never a lock', () => {
		const down = ownershipLocked({ ...ownership, trades: [], partial: ['nasdaq/insider'] }, TODAY);
		expect(down.partial).toEqual(['nasdaq/insider']);
		expect(down.insider.failed).toBe(true);
		expect(down.insider.verdict).toBe('ABSENT');
	});
});

describe('macroLocked', () => {
	const curveDay = {
		date: '2026-12-07',
		points: [
			{ tenor: '1M', months: 1, yield: 3.9 },
			{ tenor: '2Y', months: 24, yield: 3.52 },
			{ tenor: '10Y', months: 120, yield: 4.11 },
			{ tenor: '30Y', months: 360, yield: 4.7 }
		]
	};
	const whole: ApiMacro = {
		today: TODAY,
		sentence: 'The Committee meets next week.',
		rates: { targetLow: 3.5, targetHigh: 3.75, effr: 3.64, sofr: 3.66, effectiveDate: '2026-12-05' },
		meetings: [{ start: '2026-12-15', end: '2026-12-16', projections: true }],
		next: { start: '2026-12-15', end: '2026-12-16', projections: true, note: 'notation vote' },
		sessions: 6,
		releases: [],
		projections: [],
		curve: { latest: curveDay, comparison: { ...curveDay, date: '2026-11-07' } },
		partial: ['treasury/yield-curve', 'nyfed/rates', 'nasdaq/economic', 'fed/fomc-calendar'],
		at: NOW
	};
	const locked = macroLocked(whole);

	it('keeps what the Rates block draws: the 2Y and 10Y, the curve’s date, the next decision’s days', () => {
		expect(locked.today).toBe(TODAY);
		expect(locked.next).toEqual({ start: '2026-12-15', end: '2026-12-16' });
		expect(locked.curve).toEqual({
			latest: {
				date: '2026-12-07',
				points: [
					{ tenor: '2Y', months: 24, yield: 3.52 },
					{ tenor: '10Y', months: 120, yield: 4.11 }
				]
			}
		});
	});

	it('omits the target range, EFFR and SOFR, the calendar, the path, the comparison and the sentence', () => {
		for (const key of ['rates', 'meetings', 'releases', 'projections', 'sentence', 'sessions', 'at']) {
			expect(key in locked).toBe(false);
		}
		expect('comparison' in locked.curve!).toBe(false);
	});

	it('keeps only the failures of the reads the block draws from', () => {
		expect(locked.partial).toEqual(['treasury/yield-curve', 'fed/fomc-calendar']);
	});

	it('leaves out what the whole did not have, rather than an empty one', () => {
		const bare = macroLocked({ ...whole, next: undefined, curve: {} });
		expect('next' in bare).toBe(false);
		expect('curve' in bare).toBe(false);
	});
});

describe('noteIndexLocked', () => {
	const note = (id: string, writtenAt: number): ApiNote => ({ id, text: `private ${id}`, writtenAt, about: TODAY });

	it('reduces the index to names and counts — no note, no date', () => {
		const locked = noteIndexLocked({ rows: [{ symbol: 'NVDA', count: 2, latest: note('x', 9) }] });
		expect(locked.rows).toEqual([{ symbol: 'NVDA', count: 2 }]);
		expect(JSON.stringify(locked)).not.toMatch(/private|writtenAt|latest/);
		expect(locked.locked).toBe('notes');
	});
});

/* ---- Signal Read stays whole --------------------------------------------- */

describe('the sentence does not change by plan', () => {
	const daily: ApiBar[] = Array.from({ length: 260 }, (_, i) => {
		const close = 100 + i * 0.3 + Math.sin(i / 5) * 2;
		const date = new Date(Date.parse('2025-11-20T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10);
		return { date, open: close, high: close + 1, low: close - 1, close, volume: 1e6 };
	});

	const asFree = (o: ApiOwnership) => {
		return { ownership: undefined, insider: ownershipLocked(o, TODAY).insider };
	};

	const cases: [string, ApiOwnership, ApiEarningsHistory][] = [
		['two sellers, a recent beat', ownership, earnings],
		['a buyer', { ...ownership, trades: [trade('Z. Buyer', '2026-12-01', 'market-buy')] }, earnings],
		['no filings', { ...ownership, trades: [] }, earnings],
		['a failed Form 4 read', { ...ownership, trades: [], partial: ['nasdaq/insider'] }, earnings],
		['an undated newer quarter', ownership, { ...earnings, missing: ['Jan 2027'] }],
		['no prints', ownership, { ...earnings, prints: [], quarters: 0 }]
	];

	for (const [label, own, hist] of cases) {
		it(`reads the same for a free and an entitled reader: ${label}`, () => {
			const whole = readFor(undefined, { daily, crowd: undefined, ownership: own, earnings: hist, now: NOW });
			const free = readFor(undefined, {
				daily,
				crowd: undefined,
				...asFree(own),
				earnings: earningsLocked(hist),
				now: NOW
			});
			expect(free.sentence).toBe(whole.sentence);
			expect(free.meter).toEqual(whole.meter);
			expect(free.checks).toEqual(whole.checks);
		});
	}
});
