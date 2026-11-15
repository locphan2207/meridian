import { describe, expect, it } from 'vitest';

import type { ApiCompany } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { NONE } from './format';
import { exchangeLabel, quoteView, statistics } from './quote';

const view = (company: Partial<ApiCompany> | undefined, rest: Partial<SymbolView> = {}): SymbolView =>
	({ symbol: 'TEST', pending: false, stale: false, company, ...rest }) as SymbolView;

const keys = (stats: { k: string }[]) => stats.map((s) => s.k);

/**
 * Overview's grid, and the one rule it exists under: no row on the tab is
 * drawn by another block on it, or by another tab.
 */
describe('statistics', () => {
	it('carries PEG beside the P/E it divides, and nothing another tab draws', () => {
		expect(keys(statistics(view({})))).toEqual([
			'Market cap',
			'P/E trailing',
			'P/E forward',
			'PEG (fwd growth)',
			'EPS (ttm)',
			'Dividend yield',
			'Beta (5y)',
			'52-week low',
			'52-week high',
			'Avg volume'
		]);
	});

	it('has no row that Signals or the Earnings tab already draws', () => {
		const ks = keys(statistics(view({})));
		for (const gone of ['Short interest', 'Implied vol', 'Next earnings']) {
			expect(ks).not.toContain(gone);
		}
	});

	it('divides trailing P/E by forward growth for the PEG', () => {
		const peg = statistics(view({ peTTM: 30, earningsGrowthForward: 12 })).find(
			(s) => s.k === 'PEG (fwd growth)'
		);
		expect(peg?.v).toBe('2.50');
	});

	it('dashes a PEG measured against shrinking or unknown growth', () => {
		const pegOf = (c: Partial<ApiCompany>) =>
			statistics(view(c)).find((s) => s.k === 'PEG (fwd growth)')?.v;
		expect(pegOf({ peTTM: 30, earningsGrowthForward: -5 })).toBe(NONE);
		expect(pegOf({ peTTM: 30 })).toBe(NONE);
	});

	it('dashes every row for a fund, which has no earnings to divide', () => {
		// A fund answers for size and range but not for P/E, EPS or growth.
		const fund = statistics(view({ marketCap: 5e11, week52Low: 400, week52High: 600 }));
		const v = Object.fromEntries(fund.map((s) => [s.k, s.v]));
		expect(v['Market cap']).toBe('500.0B');
		expect(v['P/E trailing']).toBe(NONE);
		expect(v['P/E forward']).toBe(NONE);
		expect(v['PEG (fwd growth)']).toBe(NONE);
		expect(v['EPS (ttm)']).toBe(NONE);
	});

	it('dashes everything before there is a view at all', () => {
		expect(statistics(undefined).every((s) => s.v === NONE)).toBe(true);
	});
});

/**
 * The phone's Session block draws `session`, and the header strip draws
 * `strip`. They must be the same cells, not two formattings of one figure.
 */
describe('quoteView session cells', () => {
	it('are the head of the strip, by identity', () => {
		const q = quoteView(view({}, { open: 10, high: 12, low: 9, prevClose: 11, volume: 2e6 }));
		expect(keys(q.session)).toEqual(['Open', 'High', 'Low', 'Prev close', 'Volume']);
		q.session.forEach((cell, i) => expect(q.strip[i]).toBe(cell));
		expect(q.session.map((c) => c.v)).toEqual(['10.00', '12.00', '9.00', '11.00', '2.0M']);
	});

	it('are dashes when the snapshot reported no range', () => {
		const q = quoteView(view({}, { px: 10 }));
		expect(q.session.every((c) => c.v === NONE)).toBe(true);
		expect(q.pricePending).toBe(false);
	});

	it('wait while no price has arrived', () => {
		expect(quoteView({ symbol: 'TEST', pending: true, stale: false }).pricePending).toBe(true);
	});
});

/**
 * The header's identity tag: the industry the map labels the tile with,
 * the sector only where there is no industry, and nothing where neither is.
 */
describe('quoteView tag', () => {
	it('names the industry, not the sector', () => {
		expect(quoteView(view({}, { sector: 'Technology', industry: 'Computer Manufacturing' })).tag).toBe(
			'Computer Manufacturing'
		);
	});

	it('falls back to the sector where no industry is published', () => {
		expect(quoteView(view({}, { sector: 'Finance' })).tag).toBe('Finance');
		expect(quoteView(view({}, { sector: 'Finance', industry: '' })).tag).toBe('Finance');
	});

	it('is absent, not a dash, when neither is published', () => {
		expect(quoteView(view({})).tag).toBeUndefined();
		expect(quoteView(undefined).tag).toBeUndefined();
	});
});

/**
 * The header's grid (#202): four by two, the 52-week cell a bar placed by
 * the headline's own price.
 */
describe('quoteView grid', () => {
	it('reads Open, High, Low, Prev close; Volume, Mkt cap, 52-wk range, Earnings', () => {
		expect(keys(quoteView(view({})).strip)).toEqual([
			'Open',
			'High',
			'Low',
			'Prev close',
			'Volume',
			'Mkt cap',
			'52-wk range',
			'Earnings'
		]);
	});

	it('places the headline price in the 52-week range', () => {
		const q = quoteView(view({ week52Low: 243.42, week52High: 359.37 }, { px: 358.32 }));
		const cell = q.strip.find((c) => c.k === '52-wk range');
		expect(cell?.range?.low).toBe('243');
		expect(cell?.range?.high).toBe('359');
		expect(cell?.range?.at).toBeCloseTo(0.991, 3);
		expect(cell?.range?.label).toBe('The price is at 99% of its 52-week range, 243.42 to 359.37');
	});

	it('draws the range without a marker before the price lands', () => {
		const cell = quoteView(view({ week52Low: 10, week52High: 20 })).strip.find((c) => c.k === '52-wk range');
		expect(cell?.range?.at).toBeUndefined();
		expect(cell?.v).toBe('10 – 20');
	});

	it('is a dash and no bar when either end is absent', () => {
		const cell = quoteView(view({ week52Low: 10 }, { px: 12 })).strip.find((c) => c.k === '52-wk range');
		expect(cell?.v).toBe(NONE);
		expect(cell?.range).toBeUndefined();
	});

	it('dashes the earnings date when none is scheduled', () => {
		expect(quoteView(view({})).strip.find((c) => c.k === 'Earnings')?.v).toBe(NONE);
	});
});

describe('exchangeLabel', () => {
	it('drops Nasdaq\'s market tier and keeps every other word as printed', () => {
		expect(exchangeLabel('NASDAQ-GS')).toBe('NASDAQ');
		expect(exchangeLabel('nasdaq-cm')).toBe('NASDAQ');
		expect(exchangeLabel('NYSE')).toBe('NYSE');
		expect(exchangeLabel('NYSE Arca')).toBe('NYSE ARCA');
		expect(exchangeLabel('PSE')).toBe('NYSE ARCA');
	});

	it('is absent, not a dash, when the quote page named none', () => {
		expect(exchangeLabel(undefined)).toBeUndefined();
		expect(exchangeLabel('')).toBeUndefined();
	});
});
