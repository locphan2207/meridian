import { describe, expect, it } from 'vitest';
import {
	adjustBars,
	closeAdjusted,
	closeInNewShares,
	closeMoveOnSplitDay,
	daysBefore,
	mergeSplits,
	perShareShown,
	effectiveSplits,
	factorAfter,
	parseRatio,
	plausibleMove,
	splitAdjust,
	splitAdjusted,
	splitRows,
	type PriceBar
} from './splits';
import { confirmClose } from './lastSession';
import { extendedMove } from './extendedBasis';

/*
 * Read 20 November 2026, ~07:00 ET. SNDK's 8:1 took effect that day.
 * `/calendar/splits` rows (a sample), `/historical` (unadjusted) and the `rs`
 * chart's `chartPrevClose` (adjusted).
 */
const CALENDAR = [
	{
		symbol: 'SNDK',
		name: 'Sandisk Corporation',
		ratio: '8:1',
		executionDate: '11/20/2026'
	},
	{
		symbol: 'BITO',
		name: 'ProShares Bitcoin ETF',
		ratio: '1 : 2',
		executionDate: '11/19/2026'
	},
	{
		symbol: 'EET',
		name: 'ProShares Ultra MSCI Emerging Markets',
		ratio: '3 : 1',
		executionDate: '11/19/2026'
	},
	{
		symbol: 'MYND',
		name: 'Mynd.ai, Inc.',
		ratio: '2 : 15',
		executionDate: '12/07/2026'
	},
	{
		symbol: 'LARK',
		name: 'Landmark Bancorp Inc.',
		ratio: '5%',
		executionDate: '12/02/2026'
	},
	{
		symbol: 'AAOG',
		name: 'Themes ETF Trust',
		ratio: '1 : 50',
		executionDate: '12/09/2026'
	},
	{
		symbol: 'BAD',
		name: 'no ratio',
		ratio: 'TBD',
		executionDate: '12/09/2026'
	},
	{ symbol: 'BAD2', name: 'no date', ratio: '2:1', executionDate: '' }
];

const SNDK_HISTORY: PriceBar[] = [
	{
		date: '2026-11-16',
		open: 828.225,
		high: 838.48,
		low: 799.0,
		close: 809.11,
		volume: 12_564_410
	},
	{
		date: '2026-11-17',
		open: 809.825,
		high: 821.46,
		low: 749.39,
		close: 797.24,
		volume: 15_739_550
	},
	{
		date: '2026-11-18',
		open: 805.87,
		high: 813.1832,
		low: 753.83,
		close: 776.22,
		volume: 12_938_350
	},
	{
		date: '2026-11-19',
		open: 811.47,
		high: 846.76,
		low: 753.27,
		close: 755.16,
		volume: 15_399_590
	}
];
const SNDK_RESTATED = { day: '2026-11-20', px: 94.395 };

const sndk = splitRows(CALENDAR).filter((s) => s.symbol === 'SNDK');

describe('parseRatio', () => {
	it('reads the calendar’s spellings', () => {
		expect(parseRatio('8:1')).toBe(8);
		expect(parseRatio('1 : 50')).toBeCloseTo(0.02);
		expect(parseRatio('2 : 15')).toBeCloseTo(2 / 15);
		expect(parseRatio('3 : 1')).toBe(3);
		expect(parseRatio('5%')).toBeCloseTo(1.05);
	});
	it('refuses what is not a ratio', () => {
		for (const t of ['', 'TBD', '1:1', '0:1', '8', ':1', null, undefined]) expect(parseRatio(t)).toBeUndefined();
	});
});

describe('splitRows and effectiveSplits', () => {
	it('drops a row without a ratio or a date', () => {
		const all = splitRows(CALENDAR);
		expect(all.map((s) => s.symbol)).toEqual(['SNDK', 'BITO', 'EET', 'MYND', 'LARK', 'AAOG']);
		expect(all[0]).toEqual({
			symbol: 'SNDK',
			date: '2026-11-20',
			factor: 8,
			ratio: '8:1'
		});
	});
	it('takes only the name’s splits in effect by today', () => {
		const all = splitRows(CALENDAR);
		expect(effectiveSplits(all, 'sndk', '2026-11-19')).toEqual([]);
		expect(effectiveSplits(all, 'sndk', '2026-11-20')).toHaveLength(1);
		expect(effectiveSplits(all, 'MYND', '2026-11-20')).toEqual([]);
	});
	it('writes a class the app’s way', () => {
		expect(splitRows([{ symbol: 'BRK/B', ratio: '2:1', executionDate: '01/02/2027' }])[0].symbol).toBe('BRK.B');
	});
});

describe('factorAfter', () => {
	it('compounds every split after the date', () => {
		const s = [
			{ symbol: 'X', date: '2026-01-10', factor: 2, ratio: '2:1' },
			{ symbol: 'X', date: '2026-06-10', factor: 3, ratio: '3:1' }
		];
		expect(factorAfter('2026-01-09', s)).toBe(6);
		expect(factorAfter('2026-01-10', s)).toBe(3);
		expect(factorAfter('2026-06-10', s)).toBe(1);
	});
});

describe('closeAdjusted', () => {
	it('tells SNDK’s unadjusted close from its restatement', () => {
		expect(closeAdjusted(755.16, 94.395, 8)).toBe(false);
		expect(closeAdjusted(94.395, 94.395, 8)).toBe(true);
	});
	it('reads a reverse split the right way round', () => {
		// 1:2 — an old share at $8.24 is a new one at $16.48.
		expect(closeAdjusted(8.24, 16.48, 0.5)).toBe(false);
		expect(closeAdjusted(16.62, 16.48, 0.5)).toBe(true);
	});
	it('will not decide a stock dividend against a next-day move', () => {
		expect(closeAdjusted(100, 97, 1.05)).toBeUndefined();
	});
});

describe('splitAdjusted', () => {
	it('SNDK before the open: the chart’s restatement says the history is in old shares', () => {
		expect(splitAdjusted(SNDK_HISTORY, sndk[0], SNDK_RESTATED)).toBe(false);
	});
	it('once Nasdaq restates the history, the same evidence says leave it alone', () => {
		const restated = adjustBars(SNDK_HISTORY, sndk);
		expect(splitAdjusted(restated, sndk[0], SNDK_RESTATED)).toBe(true);
	});
	it('without the chart, the series’ own bar on the split’s day decides', () => {
		const withDay = [
			...SNDK_HISTORY,
			{
				date: '2026-11-20',
				open: 90,
				high: 92,
				low: 87,
				close: 89,
				volume: 4e7
			}
		];
		expect(splitAdjusted(withDay, sndk[0])).toBe(false);
		expect(splitAdjusted(adjustBars(withDay, sndk), sndk[0])).toBe(true);
	});
	it('a restatement of a later close than the series’ last pre-split one is not used', () => {
		// The chart's day is two sessions on; its previous close is the 20th's, in new shares either way.
		const withDay = [...SNDK_HISTORY, { date: '2026-11-20', open: 90, high: 92, low: 87, close: 89 }];
		expect(splitAdjusted(withDay, sndk[0], { day: '2026-11-23', px: 89 })).toBe(false);
	});
	it('nothing to tell from: undefined, never a guess', () => {
		expect(splitAdjusted(SNDK_HISTORY, sndk[0])).toBeUndefined();
		expect(splitAdjusted(SNDK_HISTORY, sndk[0], { day: '2026-11-19', px: 776.22 })).toBeUndefined();
	});
	it('a series that starts after the split has nothing to adjust', () => {
		expect(splitAdjusted([{ date: '2026-11-20', open: 1, high: 1, low: 1, close: 89 }], sndk[0])).toBe(true);
	});
});

describe('splitAdjust', () => {
	it('puts SNDK’s history in new shares, once', () => {
		const once = splitAdjust(SNDK_HISTORY, sndk, SNDK_RESTATED);
		expect(once.applied).toHaveLength(1);
		const last = once.bars.at(-1)!;
		expect(last.close).toBeCloseTo(94.395, 6);
		expect(last.high).toBeCloseTo(105.845, 6);
		expect(last.volume).toBe(123_196_720);
		expect(once.bars[2].close).toBeCloseTo(97.0275, 6);

		const twice = splitAdjust(once.bars, sndk, SNDK_RESTATED);
		expect(twice.applied).toEqual([]);
		expect(twice.bars).toEqual(once.bars);
	});
	it('leaves an undecidable series as read and says which split', () => {
		const out = splitAdjust(SNDK_HISTORY, sndk);
		expect(out.bars).toEqual(SNDK_HISTORY);
		expect(out.unresolved).toEqual(sndk);
	});
	it('does not touch the input', () => {
		const copy = structuredClone(SNDK_HISTORY);
		splitAdjust(SNDK_HISTORY, sndk, SNDK_RESTATED);
		expect(SNDK_HISTORY).toEqual(copy);
	});
});

describe('the headline before the open (the owner’s case)', () => {
	it('is the last close in new shares, with the move a split does not change', () => {
		const { bars } = splitAdjust(SNDK_HISTORY, sndk, SNDK_RESTATED);
		const c = confirmClose('2026-11-19', bars, undefined)!;
		expect(c.px).toBeCloseTo(94.395, 6);
		expect(c.prevClose).toBeCloseTo(97.0275, 6);
		expect(c.pct).toBeCloseTo(-2.7131, 3);
		expect(c.change).toBeCloseTo(-21.06 / 8, 6);
	});
	it('measures the pre-market print from it', () => {
		const now = new Date('2026-11-20T11:58:00Z');
		expect(extendedMove('pre', 88.25, { date: '2026-11-19', px: 94.395 }, now)).toEqual({
			change: -6.145,
			pct: -6.51
		});
	});
});

describe('plausibleMove', () => {
	it('drops the move SNDK’s print read against the unadjusted close', () => {
		expect(plausibleMove(88.25, 755.16)).toBe(false);
		const now = new Date('2026-11-20T11:58:00Z');
		expect(extendedMove('pre', 88.25, { date: '2026-11-19', px: 755.16 }, now)).toEqual({});
	});
	it('keeps a large real move inside a third to three times', () => {
		expect(plausibleMove(40, 100)).toBe(true);
		expect(plausibleMove(250, 100)).toBe(true);
		expect(plausibleMove(300, 100)).toBe(true);
		expect(plausibleMove(301, 100)).toBe(false);
		expect(plausibleMove(33, 100)).toBe(false);
	});
});

describe('mergeSplits', () => {
	const SNDK = { symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' };
	const SITM = { symbol: 'SITM', date: '2026-12-07', factor: 3, ratio: '3:1' };

	it('keeps what the calendar lists once it is in effect, not before', () => {
		expect(mergeSplits([], [SNDK, SITM], '2026-11-20')).toEqual({ splits: [SNDK], changed: true });
	});
	it('keeps a stored split the calendar has forgotten, for fourteen days', () => {
		expect(mergeSplits([SNDK], [], '2026-12-04')).toEqual({ splits: [SNDK], changed: false });
		expect(mergeSplits([SNDK], [], '2026-12-05')).toEqual({ splits: [], changed: true });
		expect(daysBefore('2026-12-04', 14)).toBe('2026-11-20');
	});
	it('the calendar’s row wins for the same name and day', () => {
		const out = mergeSplits([{ ...SNDK, factor: 4, ratio: '4:1' }], [SNDK], '2026-11-21');
		expect(out).toEqual({ splits: [SNDK], changed: true });
	});
	it('says nothing changed when nothing did', () => {
		expect(mergeSplits([SNDK], [SNDK], '2026-11-21').changed).toBe(false);
	});
});

describe('perShareShown (SNDK, its split day)', () => {
	// Read 20 November 2026: the summary page, the targets page, the bars in new shares.
	const SPLIT = [{ symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' }];
	const YEAR = { lastClose: 94.395, yearHigh: 2354.3899 / 8, yearLow: 183 / 8 };

	it('no split: everything shows', () => {
		expect(perShareShown([], { ...YEAR, week52High: 2354.39, targetMean: 2130.83 })).toEqual({
			week52: true,
			targets: true,
			fundamentals: true
		});
	});
	it('the 52-week range in old shares is absent; restated, it shows', () => {
		expect(perShareShown(SPLIT, { ...YEAR, week52High: 2354.3899, week52Low: 183 }).week52).toBe(false);
		expect(perShareShown(SPLIT, { ...YEAR, week52High: 294.2987, week52Low: 22.875 }).week52).toBe(true);
	});
	it('a target 22 times the price is absent: the analysts check never reads +2157%', () => {
		expect(perShareShown(SPLIT, { ...YEAR, targetMean: 2130.83 }).targets).toBe(false);
	});
	it('a target near the price in new shares shows', () => {
		expect(perShareShown(SPLIT, { ...YEAR, targetMean: 120 }).targets).toBe(true);
	});
	it('EPS, P/E, dividend and market cap have nothing to be checked against: absent', () => {
		expect(perShareShown(SPLIT, YEAR).fundamentals).toBe(false);
	});
	it('no evidence is no showing', () => {
		expect(perShareShown(SPLIT, {})).toEqual({ week52: false, targets: false, fundamentals: false });
	});
});

describe('closeInNewShares (the price store’s close before the open)', () => {
	const SPLIT = [{ symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' }];
	const CLOSE = { px: 755.16, date: '2026-11-19', change: -21.06 };

	it('divides a close the chart shows is in old shares', () => {
		const c = closeInNewShares(CLOSE, SPLIT, { day: '2026-11-20', px: 94.395 })!;
		expect(c.px).toBeCloseTo(94.395, 6);
		expect(c.change).toBeCloseTo(-2.6325, 6);
	});
	it('leaves one already in new shares', () => {
		expect(closeInNewShares({ ...CLOSE, px: 94.395 }, SPLIT, { day: '2026-11-20', px: 94.395 })).toEqual({
			px: 94.395,
			change: -21.06
		});
	});
	it('a close from the split’s day or after is left alone', () => {
		expect(closeInNewShares({ px: 90, date: '2026-11-20' }, SPLIT, undefined)).toEqual({ px: 90 });
	});
	it('no restatement, or one for the wrong day: nothing to show', () => {
		expect(closeInNewShares(CLOSE, SPLIT, undefined)).toBeUndefined();
		expect(closeInNewShares(CLOSE, SPLIT, { day: '2026-11-19', px: 776.22 })).toBeUndefined();
	});
});

describe('closeMoveOnSplitDay (the price store, SNDK’s split evening)', () => {
	const SPLIT = [{ symbol: 'SNDK', date: '2026-11-20', factor: 8, ratio: '8:1' }];
	// Production, 20 November 2026 after 16:20 ET: 79.24 −89.51% from 755.16.
	const STORE = { px: 79.24, change: 79.24 - 755.16, closeDate: '2026-11-20' };

	it('measures the day from the previous close in new shares', () => {
		const m = closeMoveOnSplitDay(STORE, SPLIT)!;
		expect(m.change).toBeCloseTo(79.24 - 94.395, 6);
		expect(m.pct).toBeCloseTo(-16.0549, 3);
	});
	it('leaves a move already measured in new shares', () => {
		expect(closeMoveOnSplitDay({ ...STORE, change: 79.24 - 94.395 }, SPLIT)).toBeNull();
	});
	it('a previous close it cannot place: no move, never a guess', () => {
		expect(closeMoveOnSplitDay({ ...STORE, change: 79.24 - 280 }, SPLIT)).toEqual({});
	});
	it('a close on any other day is not its business', () => {
		expect(closeMoveOnSplitDay({ ...STORE, closeDate: '2026-11-19' }, SPLIT)).toBeNull();
		expect(closeMoveOnSplitDay({ ...STORE, closeDate: '2026-11-23' }, SPLIT)).toBeNull();
		expect(closeMoveOnSplitDay({ px: 79.24, closeDate: '2026-11-20' }, SPLIT)).toBeNull();
	});
});
