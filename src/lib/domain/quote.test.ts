import { describe, expect, it } from 'vitest';

import type { ApiCompany } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { NONE } from './format';
import { exchangeLabel, performance, quoteView, statistics } from './quote';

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
			'PEG, forward growth',
			'EPS, trailing 12 months',
			'Dividend yield',
			'Beta, 5 years',
			'52-week low',
			'52-week high',
			'Average volume'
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
			(s) => s.k === 'PEG, forward growth'
		);
		expect(peg?.v).toBe('2.50');
	});

	it('dashes a PEG measured against shrinking or unknown growth', () => {
		const pegOf = (c: Partial<ApiCompany>) =>
			statistics(view(c)).find((s) => s.k === 'PEG, forward growth')?.v;
		expect(pegOf({ peTTM: 30, earningsGrowthForward: -5 })).toBe(NONE);
		expect(pegOf({ peTTM: 30 })).toBe(NONE);
	});

	it('dashes every row for a fund, which has no earnings to divide', () => {
		// A fund answers for range but not for P/E, EPS or growth — nor for a
		// share count, which the screener feed (common stock only) publishes.
		const fund = statistics(view({ week52Low: 400, week52High: 600 }, { px: 500 }));
		const v = Object.fromEntries(fund.map((s) => [s.k, s.v]));
		expect(v['Market cap']).toBe(NONE);
		expect(v['P/E trailing']).toBe(NONE);
		expect(v['P/E forward']).toBe(NONE);
		expect(v['PEG, forward growth']).toBe(NONE);
		expect(v['EPS, trailing 12 months']).toBe(NONE);
	});

	it('draws the cap as failed when the screener feed failed, and as a dash for a fund (#405)', () => {
		const capOf = (c: Partial<ApiCompany>) =>
			statistics(view(c, { px: 500 })).find((s) => s.k === 'Market cap')!;
		expect(capOf({ partial: ['screener'] })).toMatchObject({ v: NONE, failed: true });
		// A fund: the feed answered with no row, so nothing failed.
		expect(capOf({ partial: [] })).toMatchObject({ v: NONE, failed: false });
	});

		it('states the cap as Nasdaq’s shares at the headline price, the screener row’s figure (#405)', () => {
		const c = { sharesOutstanding: 14_532_182_000, marketCap: 4_787_739_257_701 };
		const at = (px?: number) => statistics(view(c, { px })).find((s) => s.k === 'Market cap')!.v;
		// Not the record's own figure: the headline's price, whatever it is now.
		expect(at(327.68)).toBe('4.76T');
		expect(at(340)).toBe('4.94T');
		// No price yet, no cap — never the record's figure instead.
		expect(at(undefined)).toBe(NONE);
		const strip = quoteView(view(c, { px: 327.68 })).strip.find((s) => s.k === 'Mkt cap')!;
		expect(strip.v).toBe('4.76T');
		// It waits on both reads: a skeleton until the price lands, not a dash.
		expect(strip.from).toBe('both');
	});

		it('carries the price’s distance from each 52-week bound, coloured by its sign', () => {
		const t = statistics(view({ week52Low: 243.42, week52High: 359.37 }, { px: 358.33 }));
		const lo = t.find((s) => s.k === '52-week low')!;
		const hi = t.find((s) => s.k === '52-week high')!;
		expect(lo.v).toBe('243.42');
		expect(lo.aside).toEqual({ v: '+47.21%', dir: 'up' });
		expect(hi.aside).toEqual({ v: '−0.29%', dir: 'down' });
		// No price, no distance; the bound still stands.
		const noPx = statistics(view({ week52Low: 243.42 })).find((s) => s.k === '52-week low')!;
		expect(noPx.v).toBe('243.42');
		expect(noPx.aside).toBeUndefined();
	});

	it('marks a tile failed only when its value is absent and a read behind it failed', () => {
		const t = statistics(view({ partial: ['summary', 'quote'], peTTM: 30 }));
		const by = Object.fromEntries(t.map((s) => [s.k, s]));
		// The cap's read is the screener feed's, which answered: a dash, not failed.
		expect(by['Market cap']).toMatchObject({ v: NONE, failed: false });
		expect(by['Dividend yield'].failed).toBe(true);
		expect(by['52-week low'].failed).toBe(true);
		expect(by['Average volume'].failed).toBe(true);
		expect(by['P/E trailing'].failed).toBe(false);
		// Absent, with the valuation read answering: a dash, not a failure.
		expect(by['EPS, trailing 12 months']).toMatchObject({ v: NONE, failed: false });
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

	it('flags a projected earnings date and keeps the date free of the qualifier', () => {
		const cell = quoteView(view({ earnings: { date: '2027-02-04', hour: '', estimated: true } })).strip.find((c) => c.k === 'Earnings');
		expect(cell?.v).toBe('Feb 4');
		expect(cell?.estimated).toBe(true);
	});

	it('leaves a confirmed earnings date unflagged', () => {
		const cell = quoteView(view({ earnings: { date: '2027-02-04', hour: 'time-after-hours' } })).strip.find((c) => c.k === 'Earnings');
		expect(cell?.v).toBe('Feb 4');
		expect(cell?.estimated).toBeUndefined();
	});

	it('dashes the earnings date when none is scheduled', () => {
		expect(quoteView(view({})).strip.find((c) => c.k === 'Earnings')?.v).toBe(NONE);
	});
});

describe('exchangeLabel', () => {
	it('drops Nasdaq\'s market tier and keeps every other word as printed', () => {
		expect(exchangeLabel('NASDAQ-GS')).toBe('NASDAQ');
		expect(exchangeLabel('NASDAQ-GM')).toBe('NASDAQ');
		expect(exchangeLabel('nasdaq-cm')).toBe('NASDAQ');
		expect(exchangeLabel('Nasdaq')).toBe('NASDAQ');
		expect(exchangeLabel('NYSE')).toBe('NYSE');
		expect(exchangeLabel('NYSE American')).toBe('NYSE AMERICAN');
		expect(exchangeLabel('NYSE Arca')).toBe('NYSE ARCA');
		expect(exchangeLabel('PSE')).toBe('NYSE ARCA');
	});

	it('is absent, not a dash, when the quote page named none', () => {
		expect(exchangeLabel(undefined)).toBeUndefined();
		expect(exchangeLabel('')).toBeUndefined();
	});
});

describe('performance', () => {
	it('carries each horizon as a number for its bar, and the relative row apart', () => {
		const p = performance(
			view({ partial: [], returns: { d5: 3.11, m1: 3.48, m3: 16, m6: 19, y1: 28.93, relative5d: -0.18 } }, { pct: 0.97 })
		);
		expect(keys(p.horizons)).toEqual(['Today', '5 sessions', '1 month', '3 months', '6 months', '1 year']);
		expect(p.horizons.map((r) => r.value)).toEqual([0.97, 3.11, 3.48, 16, 19, 28.93]);
		expect(p.relative).toEqual({ k: 'vs S&P, 5d', value: -0.18, v: '−0.18%', failed: false });
	});

	it('leaves an absent move without a value, and fails the rows a failed history answers for', () => {
		const p = performance(view({ partial: ['history'], returns: {} }, { pct: 1 }));
		expect(p.horizons[0]).toMatchObject({ value: 1, failed: false });
		expect(p.horizons.slice(1).every((r) => r.value === undefined && r.v === NONE && r.failed)).toBe(true);
		expect(p.relative.failed).toBe(true);

		const fund = performance(view({ partial: [], returns: { d5: 1 } }));
		expect(fund.horizons[0]).toMatchObject({ value: undefined, v: NONE, failed: false });
		expect(fund.relative).toMatchObject({ value: undefined, failed: false });
	});
});
