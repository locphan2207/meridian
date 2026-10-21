import { describe, expect, it } from 'vitest';

import { UpstreamError } from '../http';
import {
	closeBlock,
	fromEasternWall,
	nasdaqDate,
	parseWatchlist,
	reportedQuarters,
	watchlistAnswer
} from './nasdaq';

/**
 * Nasdaq's intraday chart writes Eastern wall-clock time as if it were UTC: the
 * point it labels `"4:00 AM ET"` on 16 October 2026 arrives as `x` =
 * 1792123200000, which is `2026-10-16T04:00:00Z`. Those figures are copied from
 * a live response, so this pins the reading the upstream actually uses.
 */
describe('fromEasternWall', () => {
	it('adds four hours in daylight saving time', () => {
		expect(new Date(fromEasternWall(1792123200000)).toISOString()).toBe('2026-10-16T08:00:00.000Z');
	});

	it('adds five in standard time', () => {
		const wall = Date.UTC(2026, 11, 1, 9, 30);
		expect(new Date(fromEasternWall(wall)).toISOString()).toBe('2026-12-01T14:30:00.000Z');
	});

	it('follows the switch on the day it happens', () => {
		// 1 November 2026: clocks go back at 02:00. 09:30 that morning is EST.
		const wall = Date.UTC(2026, 10, 1, 9, 30);
		expect(new Date(fromEasternWall(wall)).toISOString()).toBe('2026-11-01T14:30:00.000Z');
	});
});

/**
 * `/quote/watchlist` rows as the endpoint sends them — display strings, and a
 * share class answered as `BRK.B` when it was asked for as `BRK/B`. Copied from
 * a live response on 19 October 2026.
 */
describe('parseWatchlist', () => {
	const row = (symbol: string, lastSalePrice: string, percentageChange: string, volume = '1,000') => ({
		symbol,
		lastSalePrice,
		percentageChange,
		volume
	});

	it('reads the price, the move and the volume', () => {
		expect(parseWatchlist(['NVDA'], [row('NVDA', '$217.09', '+1.38%', '98,687,191')])).toEqual([
			{ symbol: 'NVDA', px: 217.09, pct: 1.38, volume: 98687191 }
		]);
	});

	it('keeps the sign of a fall', () => {
		expect(parseWatchlist(['AAPL'], [row('AAPL', '$342.94', '-0.15%')])[0].pct).toBe(-0.15);
	});

	it('answers a share class in the spelling it was asked with', () => {
		const [q] = parseWatchlist(['BRK/B'], [row('BRK.B', '$532.23', '+0.04%')]);
		expect(q.symbol).toBe('BRK/B');
	});

	it('skips a row with no move rather than calling it flat', () => {
		expect(parseWatchlist(['ZZZ'], [row('ZZZ', '$10.00', 'N/A')])).toEqual([]);
	});

	it('reads UNCH as a stated zero', () => {
		const unchanged = { ...row('CMCSA', '$21.90', ''), netChange: 'UNCH' };
		expect(parseWatchlist(['CMCSA'], [unchanged])[0].pct).toBe(0);
	});

	it('ignores a row nobody asked for', () => {
		expect(parseWatchlist(['AAPL'], [row('MSFT', '$533.52', '+0.84%')])).toEqual([]);
	});
});

/**
 * Rows from one live answer at 06:09 ET on 20 October 2026, before the open.
 * Each was checked against Cboe's closes: GEV's move runs from Monday's
 * $908.44 close; AEE has not traded, so its price is Monday's close and its
 * move is Monday's whole session against Friday.
 */
describe('parseWatchlist outside the session', () => {
	const traded = {
		symbol: 'GEV',
		lastSalePrice: '$894.9202',
		netChange: '-13.52',
		percentageChange: '-1.49%',
		marketStatus: 'Pre Market',
		lastTradeTimestamp: 'Oct 20, 2026 6:09 AM ET',
		volume: '2,620,533'
	};
	const untraded = {
		symbol: 'AEE',
		lastSalePrice: '$104.01',
		netChange: '-2.07',
		percentageChange: '-1.95%',
		marketStatus: 'Pre Market',
		lastTradeTimestamp: 'Oct 20, 2026',
		volume: '1,474,345'
	};

	it('keeps the move since the close for a name that has traded since', () => {
		const [q] = parseWatchlist(['GEV'], [traded]);
		expect(q).toMatchObject({ symbol: 'GEV', px: 894.9202, pct: -1.49, session: 'pre' });
	});

	it("draws a name nothing has traded in since the close as flat, not with the last session's move", () => {
		const [q] = parseWatchlist(['AEE'], [untraded]);
		expect(q).toMatchObject({ symbol: 'AEE', px: 104.01, pct: 0, session: 'pre' });
	});

	it('drops volume, which mixes two days outside the session', () => {
		const quotes = parseWatchlist(['GEV', 'AEE'], [traded, untraded]);
		expect(quotes.map((q) => q.volume)).toEqual([undefined, undefined]);
	});

	it('treats after hours the same way', () => {
		const [q] = parseWatchlist(['AEE'], [{ ...untraded, marketStatus: 'After Hours' }]);
		expect(q.pct).toBe(0);
		expect(q.session).toBe('post');
	});

	it("leaves a closed market's rows as the last session's move, volume and all", () => {
		const closed = { ...untraded, marketStatus: 'Market Closed', lastTradeTimestamp: 'Oct 19, 2026' };
		expect(parseWatchlist(['AEE'], [closed])[0]).toMatchObject({
			pct: -1.95,
			volume: 1474345,
			session: 'closed'
		});
	});

	it('changes nothing during the session', () => {
		const open = { ...traded, marketStatus: 'Market Open', lastTradeTimestamp: 'Oct 20, 2026 10:31 AM ET' };
		expect(parseWatchlist(['GEV'], [open])[0]).toMatchObject({
			pct: -1.49,
			volume: 2620533,
			session: 'regular'
		});
	});
});

describe('watchlistAnswer', () => {
	const row = (symbol: string) => ({ symbol, lastSalePrice: '$10.00', percentageChange: '+1.00%' });

	/** Copied from a live answer on 20 October 2026: a vendor fault, sent as a 200. */
	const vendorFault = {
		data: null,
		status: { rCode: 200, bCodeMessage: [{ code: 1001, errorMessage: 'Error while calling vendor' }] }
	};

	it('passes an ordinary answer through', () => {
		expect(watchlistAnswer(['IMO'], { data: [row('IMO')] })).toHaveLength(1);
	});

	it('accepts a batch that prices only some of its names', () => {
		expect(watchlistAnswer(['IMO', 'CVNA'], { data: [row('IMO')] }).map((q) => q.symbol)).toEqual([
			'IMO'
		]);
	});

	it("throws a vendor fault in Nasdaq's own words rather than pricing nothing", () => {
		const fault = (() => {
			try {
				watchlistAnswer(['IMO', 'CVNA', 'BSX'], vendorFault);
			} catch (e) {
				return e;
			}
		})();
		expect(fault).toBeInstanceOf(UpstreamError);
		expect((fault as UpstreamError).status).toBe(502);
		expect((fault as UpstreamError).message).toBe('Nasdaq: Error while calling vendor');
	});

	it('throws when the rows are there but price none of the names asked for', () => {
		expect(() => watchlistAnswer(['IMO'], { data: [row('MSFT')] })).toThrow(
			'Nasdaq priced none of 1 names'
		);
	});

	it('asks nothing of an empty batch', () => {
		expect(watchlistAnswer([], { data: null })).toEqual([]);
	});
});

/**
 * What the batch quote says about the last close, outside the session. Rows
 * from live answers on 20 October 2026; each `lastClose` was checked against
 * the quote page's own close for the same name.
 */
describe('parseWatchlist and the last close', () => {
	it('reads the close under an after-hours print as the price less its change', () => {
		const [q] = parseWatchlist(['AAPL'], [
			{
				symbol: 'AAPL',
				lastSalePrice: '$338.75',
				netChange: '-0.75',
				percentageChange: '-0.22%',
				marketStatus: 'After Hours',
				lastTradeTimestamp: 'Oct 20, 2026 5:57 PM ET'
			}
		]);
		expect(q.lastClose).toBeCloseTo(339.5, 6);
		expect(q.closeMove).toBeUndefined();
	});

	it("reads a closed market's row as the close itself, and its move as the session's", () => {
		// 20:59 ET: every row is stamped with the bare date, at the official close.
		const [q] = parseWatchlist(['BRK/B'], [
			{
				symbol: 'BRK.B',
				lastSalePrice: '$539.82',
				netChange: '+7.59',
				percentageChange: '+1.43%',
				marketStatus: 'Market Closed',
				lastTradeTimestamp: 'Oct 20, 2026'
			}
		]);
		expect(q).toMatchObject({ symbol: 'BRK/B', lastClose: 539.82, closeMove: 1.43, session: 'closed' });
	});

	it('states no last close during the session', () => {
		const [q] = parseWatchlist(['GEV'], [
			{
				symbol: 'GEV',
				lastSalePrice: '$894.92',
				netChange: '-13.52',
				percentageChange: '-1.49%',
				marketStatus: 'Market Open',
				lastTradeTimestamp: 'Oct 20, 2026 10:31 AM ET'
			}
		]);
		expect(q.lastClose).toBeUndefined();
		expect(q.closeMove).toBeUndefined();
	});

	it('finds a share class Nasdaq answers in the spelling it was asked with', () => {
		// `BRK/B` comes back `BRK.B`, but `BF/B` comes back `BF/B`.
		const row = { symbol: 'BF/B', lastSalePrice: '$28.10', netChange: '-0.12', percentageChange: '-0.43%' };
		expect(parseWatchlist(['BF/B'], [row])[0].symbol).toBe('BF/B');
	});

	it('takes the percentage from the change when Nasdaq leaves it blank', () => {
		const row = {
			symbol: 'CPAY',
			lastSalePrice: '$408.36',
			netChange: '+0.02',
			percentageChange: '',
			marketStatus: 'After Hours',
			lastTradeTimestamp: 'Oct 20, 2026 5:56 PM ET'
		};
		const [q] = parseWatchlist(['CPAY'], [row]);
		expect(q.pct).toBeCloseTo((0.02 / 408.34) * 100, 8);
		expect(q.lastClose).toBeCloseTo(408.34, 6);
	});
});

describe('nasdaqDate', () => {
	it('reads the two ways Nasdaq dates a session', () => {
		expect(nasdaqDate('Closed at Oct 20, 2026 4:00 PM ET')).toBe('2026-10-20');
		expect(nasdaqDate('Last price as of Oct 9, 2026')).toBe('2026-10-09');
	});

	it('answers nothing for a string with no date in it', () => {
		expect(nasdaqDate('N/A')).toBeUndefined();
		expect(nasdaqDate(undefined)).toBeUndefined();
	});
});

/** NVDA's quote page on 20 October 2026, in the three states observed. */
describe('closeBlock', () => {
	const afterHours = {
		marketStatus: 'After-Hours',
		primaryData: {
			lastSalePrice: '$221.45',
			netChange: '+4.98',
			percentageChange: '+2.30%',
			lastTradeTimestamp: 'Oct 20, 2026 5:51 PM ET'
		},
		secondaryData: {
			lastSalePrice: '$216.47',
			netChange: '-0.62',
			percentageChange: '-0.29%',
			lastTradeTimestamp: 'Closed at Oct 20, 2026 4:00 PM ET'
		}
	};

	it('reads the "Closed at" block under an after-hours print', () => {
		expect(closeBlock(afterHours)).toEqual({ date: '2026-10-20', px: 216.47, change: -0.62, pct: -0.29 });
	});

	it("reads a closed market's single block, stamped with the bare date", () => {
		const closed = {
			marketStatus: 'Closed',
			primaryData: {
				lastSalePrice: '$216.47',
				netChange: '-0.62',
				percentageChange: '-0.29%',
				lastTradeTimestamp: 'Oct 20, 2026'
			},
			secondaryData: null
		};
		expect(closeBlock(closed)).toEqual({ date: '2026-10-20', px: 216.47, change: -0.62, pct: -0.29 });
	});

	it('does not read a bare date as a close unless the market says it is closed', () => {
		const early = { ...afterHours, marketStatus: 'Pre-Market', secondaryData: null };
		expect(closeBlock({ ...early, primaryData: { ...early.primaryData, lastTradeTimestamp: 'Oct 21, 2026' } })).toBeUndefined();
	});

	it('answers nothing during the session', () => {
		expect(closeBlock({ marketStatus: 'Open', primaryData: afterHours.primaryData, secondaryData: null })).toBeUndefined();
	});
});

/**
 * The earnings join, against answers recorded on 21 October 2026.
 *
 * `noRecord` is what `/company/{sym}/earnings-surprise` sent that day for every
 * stock tried — WMT, AAPL, MSFT, NVDA, JPM, KO — and for SPY. `walmart` is the
 * head of Walmart's quarterly income statement from the same day, trimmed to
 * the row the join reads. The populated surprise rows are the shape the parser
 * was written against; no live answer carried one that day.
 */
describe('reportedQuarters', () => {
	const noRecord = {
		data: null,
		status: { rCode: 200, bCodeMessage: [{ code: 1002, errorMessage: 'No record found.' }] }
	};

	const walmart = {
		headers: {
			value1: 'Quarterly Ending:',
			value2: '7/31/2026',
			value3: '4/30/2026',
			value4: '1/31/2026',
			value5: '10/31/2025'
		},
		rows: [
			{
				value1: 'Total Revenue',
				value2: '$187,937,000',
				value3: '$177,751,000',
				value4: '$190,656,000',
				value5: '$179,496,000'
			}
		]
	};

	const surprise = {
		data: {
			earningsSurpriseTable: {
				rows: [
					{ fiscalQtrEnd: 'Apr 2026', dateReported: '5/14/2026', eps: 0.61, consensusForecast: 0.58 },
					{ fiscalQtrEnd: 'Jul 2026', dateReported: '8/20/2026', eps: 0.68, consensusForecast: '0.66' }
				]
			}
		}
	};

	it('joins revenue to the print on the fiscal month, newest first', () => {
		expect(reportedQuarters(surprise, walmart)).toEqual([
			{
				fiscalQuarterEnd: 'Jul 2026',
				reported: '2026-08-20',
				epsEstimate: 0.66,
				epsActual: 0.68,
				revenueActual: 187_937_000_000
			},
			{
				fiscalQuarterEnd: 'Apr 2026',
				reported: '2026-05-14',
				epsEstimate: 0.58,
				epsActual: 0.61,
				revenueActual: 177_751_000_000
			}
		]);
	});

	it("throws a silent surprise table in Nasdaq's words when the company has reported", () => {
		const fault = (() => {
			try {
				reportedQuarters(noRecord, walmart);
			} catch (e) {
				return e;
			}
		})();
		expect(fault).toBeInstanceOf(UpstreamError);
		expect((fault as UpstreamError).status).toBe(502);
		expect((fault as UpstreamError).source).toBe('nasdaq/surprise');
		expect((fault as UpstreamError).message).toBe('Nasdaq: No record found.');
	});

	it('answers a fund, which has no quarterly statement either, with nothing', () => {
		expect(reportedQuarters(noRecord, undefined)).toEqual([]);
	});
});
