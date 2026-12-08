import { describe, expect, it } from 'vitest';

import type {
	ApiBar,
	ApiCongressTrade,
	ApiEarningsHistory,
	ApiInsiderTrade,
	ApiMacro,
	ApiNote,
	ApiOwnership,
	ApiPoliticians
} from '$lib/data/api';
import { isPreview } from '$lib/data/api';
import {
	earningsPreview,
	macroPreview,
	noteIndexPreview,
	ownershipPreview,
	politiciansPreview,
	PREVIEW_HOLDERS,
	symbolNotesPreview
} from './previews';
import { readFor } from './signalRead';

/**
 * The free slices. Each is real data cut from the whole on the server, so
 * the tests ask three things of every one: it keeps what the lock card draws,
 * it **omits** (never empties) what it withholds, and a failure survives it.
 * The last block is the promise Signal Read makes: the sentence does not
 * change by plan.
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

describe('earningsPreview', () => {
	const slice = earningsPreview(earnings);

	it('keeps the newest print only, by report date', () => {
		expect(slice.prints).toHaveLength(1);
		expect(slice.prints[0].period).toBe('Oct 2026');
		expect(slice.prints[0].revenueActual).toBe(57e9);
	});

	it('keeps the others as badges, with nothing a badge does not read', () => {
		expect(slice.earlier.map((m) => m.period).sort()).toEqual(['Apr 2026', 'Jan 2026', 'Jul 2026']);
		expect(Object.keys(slice.earlier.find((m) => m.period === 'Jan 2026')!).sort()).toEqual([
			'epsActual',
			'epsEstimate',
			'period',
			'reported'
		]);
		// Absent stays absent: no actual on file is no `epsActual`, never 0.
		expect('epsActual' in slice.earlier.find((m) => m.period === 'Apr 2026')!).toBe(false);
	});

	it('counts what it was cut from and is marked as a preview', () => {
		expect(slice.preview).toEqual({ feature: 'earnings', total: 4 });
		expect(isPreview(slice)).toBe(true);
	});

	it('keeps `missing`, so an undated quarter still reads as one', () => {
		expect(earningsPreview({ ...earnings, missing: ['Jan 2027'] }).missing).toEqual(['Jan 2027']);
		expect('missing' in slice).toBe(false);
	});

	it('answers a history with no prints with no print, not a made-up one', () => {
		const none = earningsPreview({ ...earnings, prints: [], quarters: 0 });
		expect(none.prints).toEqual([]);
		expect(none.earlier).toEqual([]);
		expect(none.preview.total).toBe(0);
	});
});

describe('ownershipPreview', () => {
	const slice = ownershipPreview(ownership, TODAY);

	it('keeps the five largest holders by shares held, each with its own date', () => {
		expect(slice.holders).toHaveLength(PREVIEW_HOLDERS);
		expect(slice.holders.map((h) => h.name)).toEqual([
			'Holder 90',
			'Holder 80',
			'Holder 70',
			'Holder 60',
			'Holder 40'
		]);
		expect(slice.holders.every((h) => h.filed === '2026-09-30')).toBe(true);
	});

	it('omits the rows, the counters, the aggregates, the sentences and the net', () => {
		for (const key of ['trades', 'insiderSummary', 'institutional', 'insiderSentence', 'institutionalSentence', 'net']) {
			expect(key in slice).toBe(false);
		}
		expect(slice.preview).toEqual({ feature: 'ownership', total: 4210 });
	});

	it('carries the insider check, judged on the whole record', () => {
		expect(slice.insider.verdict).toBe('BEARISH');
		expect(slice.insider.value).toBe('0 buy · 2 sell');
	});

	it('keeps a failed Form 4 read as a failure, never a lock', () => {
		const down = ownershipPreview({ ...ownership, trades: [], partial: ['nasdaq/insider'] }, TODAY);
		expect(down.partial).toEqual(['nasdaq/insider']);
		expect(down.insider.failed).toBe(true);
		expect(down.insider.verdict).toBe('ABSENT');
	});

	it('leaves the holder count out when the register did not report one', () => {
		const slim = ownershipPreview({ ...ownership, institutional: {} }, TODAY);
		expect('total' in slim.preview).toBe(false);
	});
});

describe('macroPreview', () => {
	const whole: ApiMacro = {
		today: TODAY,
		sentence: 'The Committee meets next week.',
		rates: { targetLow: 3.5, targetHigh: 3.75, effr: 3.64, sofr: 3.66, effectiveDate: '2026-12-05' },
		meetings: [],
		next: { start: '2026-12-15', end: '2026-12-16', projections: true } as never,
		sessions: 6,
		releases: [],
		projections: [],
		curve: {},
		partial: ['treasury/yield-curve', 'nyfed/rates', 'nasdaq/economic'],
		at: NOW
	};
	const slice = macroPreview(whole);

	it('keeps the next decision and the target range', () => {
		expect(slice.next).toBe(whole.next);
		expect(slice.sessions).toBe(6);
		expect(slice.rates).toEqual({ targetLow: 3.5, targetHigh: 3.75, effectiveDate: '2026-12-05' });
	});

	it('omits EFFR, SOFR, the calendar, the path, the curve and the sentence', () => {
		for (const key of ['meetings', 'releases', 'projections', 'curve', 'sentence']) expect(key in slice).toBe(false);
		expect('effr' in slice.rates!).toBe(false);
		expect('sofr' in slice.rates!).toBe(false);
	});

	it('keeps only the failures of the reads the slice draws from', () => {
		expect(slice.partial).toEqual(['nyfed/rates']);
	});

	it('carries `rangeSince` when the whole has one', () => {
		const set = macroPreview({ ...whole, rates: { ...whole.rates, rangeSince: '2026-10-29' } });
		expect(set.rates?.rangeSince).toBe('2026-10-29');
	});
});

describe('politiciansPreview', () => {
	const row = (filing: string, filed: string, n: number, member?: string): ApiCongressTrade => ({
		id: `${filing}#${n}`,
		chamber: 'house',
		filing,
		url: `https://example.invalid/${filing}.pdf`,
		filer: 'A Member',
		filed,
		amount: '$1,001 - $15,000',
		asset: 'Acme (ACME) [ST]',
		...(member ? { member } : {})
	});
	const ninety: ApiPoliticians = {
		window: '90D',
		today: TODAY,
		since: '2026-09-10',
		trades: [
			row('H-5', '2026-12-05', 1, 'A000001'),
			row('H-5', '2026-12-05', 2, 'A000001'),
			row('H-4', '2026-12-03', 1, 'B000002'),
			row('H-3', '2026-12-03', 1),
			row('H-2', '2026-11-20', 1, 'C000003'),
			row('H-1', '2026-10-01', 1, 'D000004')
		],
		members: {
			A000001: { id: 'A000001', name: 'A', party: 'D', chamber: 'house', state: 'CA' },
			B000002: { id: 'B000002', name: 'B', party: 'R', chamber: 'house', state: 'TX' },
			C000003: { id: 'C000003', name: 'C', party: 'R', chamber: 'house', state: 'FL' },
			D000004: { id: 'D000004', name: 'D', party: 'D', chamber: 'house', state: 'NY' }
		},
		chambers: { house: { state: 'ok', through: '2026-12-05' }, senate: { state: 'absent' } },
		durable: true,
		at: NOW
	};
	const slice = politiciansPreview(ninety);

	it('keeps every row of the three newest filings, in the feed order', () => {
		expect(slice.trades.map((t) => t.id)).toEqual(['H-5#1', 'H-5#2', 'H-4#1', 'H-3#1']);
	});

	it('names only the members those rows name', () => {
		expect(Object.keys(slice.members).sort()).toEqual(['A000001', 'B000002']);
	});

	it('counts the filings in ninety days and keeps the chambers whole', () => {
		expect(slice.preview).toEqual({ feature: 'congress', total: 5 });
		expect(slice.chambers.senate.state).toBe('absent');
		expect('window' in slice).toBe(false);
		expect('since' in slice).toBe(false);
	});
});

describe('notes previews', () => {
	const note = (id: string, writtenAt: number): ApiNote => ({ id, text: `private ${id}`, writtenAt, about: TODAY });

	it('lists kept notes by date, newest first, without their text', () => {
		const slice = symbolNotesPreview({ symbol: 'NVDA', notes: [note('a', 1), note('b', 3), note('c', 2)] });
		expect(slice.kept).toEqual([
			{ id: 'b', writtenAt: 3 },
			{ id: 'c', writtenAt: 2 },
			{ id: 'a', writtenAt: 1 }
		]);
		expect(JSON.stringify(slice)).not.toMatch(/private/);
		expect(slice.preview).toEqual({ feature: 'notes', total: 3 });
	});

	it('answers someone who never had Plus with nothing kept', () => {
		expect(symbolNotesPreview({ symbol: 'NVDA', notes: [] }).kept).toEqual([]);
	});

	it('reduces the index to counts and dates', () => {
		const slice = noteIndexPreview({ rows: [{ symbol: 'NVDA', count: 2, latest: note('x', 9) }] });
		expect(slice.rows).toEqual([{ symbol: 'NVDA', count: 2, latestAt: 9 }]);
		expect(JSON.stringify(slice)).not.toMatch(/private/);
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
		const slice = ownershipPreview(o, TODAY);
		return { ownership: undefined, insider: slice.insider };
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
				earnings: earningsPreview(hist),
				now: NOW
			});
			expect(free.sentence).toBe(whole.sentence);
			expect(free.meter).toEqual(whole.meter);
			expect(free.checks).toEqual(whole.checks);
		});
	}
});
