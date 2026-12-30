import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stampInstant } from '$lib/domain/extendedPrint';
import { clearCache, held } from '../cache';
import { resetGates, UpstreamError } from '../http';
import {
	bars,
	calendarPrints,
	closeBlock,
	currentSession,
	earningsDateAnswer,
	fromEasternWall,
	historyPlan,
	intradayBars,
	lastExtendedPoint,
	nightMinutes,
	nasdaqDate,
	parseWatchlist,
	printFor,
	reportedQuarters,
	searchPlan,
	statementQuarters,
	summaryOf,
	tablePrint,
	watchlistAnswer
} from './nasdaq';
import { NIGHT_0132, NIGHT_2142, PAUSE_2030, THURSDAY_CLOSE } from './nasdaqNight.fixture';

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
 * The chart feed's points, written as Nasdaq sends them: Eastern wall-clock
 * minutes stamped as if they were UTC, 04:00 to 20:00.
 */
describe('intradayBars', () => {
	const wall = (h: number, m: number) => Date.UTC(2026, 9, 30, h, m);
	const chart = [
		{ x: wall(3, 59), y: 1 },
		{ x: wall(4, 0), y: 12.36 },
		{ x: wall(4, 3), y: 12.48 },
		{ x: wall(9, 29), y: 12.1 },
		{ x: wall(9, 30), y: 11.6 },
		{ x: wall(15, 59), y: 12.16 },
		{ x: wall(16, 0), y: 12.2 },
		{ x: wall(19, 59), y: 12.3 },
		{ x: wall(20, 0), y: 9 }
	];

	it('keeps every session, and marks the extended ones — the Night Session as `night`', () => {
		const bars = intradayBars(chart);
		expect(bars.map((b) => b.session)).toEqual(['night', 'pre', 'pre', undefined, undefined, 'post', 'post']);
		expect(bars.every((b) => !('session' in b) || b.session !== undefined)).toBe(true);
	});

	it('drops the 20:00–21:00 pause, and keeps 21:00–04:00 as night (design/overnight-session.md, B4)', () => {
		const bars = intradayBars(chart);
		expect(bars.map((b) => b.close)).not.toContain(9);
		expect(bars.find((b) => b.close === 1)?.session).toBe('night');
		const evening = intradayBars([{ x: wall(20, 59), y: 3 }, { x: wall(21, 0), y: 4 }, { x: wall(23, 59), y: 5 }]);
		expect(evening.map((b) => [b.close, b.session])).toEqual([
			[4, 'night'],
			[5, 'night']
		]);
	});

	it('buckets into five minutes, and converts the label to a real instant', () => {
		const first = intradayBars(chart).find((b) => b.session === 'pre');
		expect(first).toEqual({
			date: '2026-10-30T08:00:00.000Z',
			open: 12.36,
			high: 12.48,
			low: 12.36,
			close: 12.48,
			session: 'pre'
		});
	});

	it('marks the prints after an early close as after hours', () => {
		const half = [
			{ x: wall(12, 59), y: 10 },
			{ x: wall(13, 0), y: 10.5 },
			{ x: wall(15, 0), y: 10.6 }
		];
		expect(intradayBars(half, 13 * 60).map((b) => b.session)).toEqual([undefined, 'post', 'post']);
	});

	it('puts the 16:00 point after hours, not in the session', () => {
		const bars = intradayBars(chart);
		const closing = bars.find((b) => b.date === '2026-10-30T20:00:00.000Z');
		expect(closing).toMatchObject({ close: 12.2, session: 'post' });
		const last = bars.filter((b) => b.session === undefined).pop();
		expect(last?.close).toBe(12.16);
	});
});

/**
 * The grey line's newest point, at its own minute: what the header's print is
 * weighed against. RIVN's read at 18:38 ET on 10 November 2026 ended on
 * `6:37 PM` at 13.6198, a minute behind, while the extended-trading table's
 * newest trade was 18:22:34.
 */
describe('lastExtendedPoint', () => {
	// 10 Nov 2026, EST: wall clock written as UTC.
	const wall = (h: number, m: number) => Date.UTC(2026, 10, 10, h, m);

	it('takes the newest pre- or post-market point at its minute', () => {
		const chart = [
			{ x: wall(15, 59), y: 13.71 },
			{ x: wall(18, 35), y: 13.6195 },
			{ x: wall(18, 37), y: 13.6198 }
		];
		expect(lastExtendedPoint(chart)).toEqual({ at: Date.parse('2026-11-10T23:37:00Z'), px: 13.6198, session: 'post' });
	});

	it('is the pre-market before the open, and nothing once only the session has traded', () => {
		const morning = [
			{ x: wall(4, 0), y: 217.73 },
			{ x: wall(9, 29), y: 219.96 },
			{ x: wall(9, 30), y: 224 }
		];
		expect(lastExtendedPoint(morning)).toMatchObject({ px: 219.96, session: 'pre' });
		expect(lastExtendedPoint([{ x: wall(10, 0), y: 220 }])).toBeUndefined();
		expect(lastExtendedPoint(undefined)).toBeUndefined();
	});

	it('follows an early close', () => {
		expect(lastExtendedPoint([{ x: wall(13, 5), y: 10 }], 13 * 60)).toMatchObject({ session: 'post' });
		expect(lastExtendedPoint([{ x: wall(13, 5), y: 10 }])).toBeUndefined();
	});
});

/**
 * `/quote/watchlist` rows as the endpoint sends them — display strings, and a
 * share class answered as `BRK.B` when it was asked for as `BRK/B`. Copied from
 * a live response on 19 October 2026.
 */
describe('parseWatchlist in the Night Session (10–11 December 2026)', () => {
	const asked = PAUSE_2030.map((r) => r.symbol!);
	const bySymbol = (rows: ReturnType<typeof parseWatchlist>) =>
		new Map(rows.map((q) => [q.symbol, q]));

	it("reads a night trade before midnight as following that day's close, dated to it (21:42 ET)", () => {
		const q = bySymbol(parseWatchlist(asked, NIGHT_2142));
		for (const [symbol, close] of Object.entries(THURSDAY_CLOSE)) {
			expect(q.get(symbol)).toMatchObject({
				session: 'night',
				closeDate: '2026-12-10'
			});
			expect(q.get(symbol)!.lastClose).toBeCloseTo(close, 6);
		}
		// The night print is the price; the move is no closing move, and there is no session volume.
		expect(q.get('AAPL')).toMatchObject({ px: 340.55, change: -0.88 });
		expect(q.get('AAPL')!.closeMove).toBeUndefined();
		expect(q.get('AAPL')!.volume).toBeUndefined();
		// Dated, so the row's previous close is kept, as for an after-hours row.
		expect(q.get('AAPL')!.prevClose).toBe(352.27);
	});

	it('reads a night trade after midnight as following the last close, undated (01:32 ET)', () => {
		const q = bySymbol(parseWatchlist(asked, NIGHT_0132));
		for (const [symbol, close] of Object.entries(THURSDAY_CLOSE)) {
			expect(q.get(symbol)!.session).toBe('night');
			expect(q.get(symbol)!.lastClose).toBeCloseTo(close, 6);
			expect(q.get(symbol)!.closeDate).toBeUndefined();
			expect(q.get(symbol)!.prevClose).toBeUndefined();
		}
	});

	it("holds no close for a row whose last trade is the evening's, whose change runs from the close before", () => {
		// KRUS $19.38 −0.98 at 7:30 PM: $20.36 is Wednesday's close; Thursday's was $19.41.
		for (const rows of [NIGHT_2142, NIGHT_0132]) {
			const q = bySymbol(parseWatchlist(asked, rows));
			for (const symbol of ['KRUS', 'ALTO']) {
				expect(q.get(symbol)).toMatchObject({ session: 'night' });
				expect(q.get(symbol)!.lastClose).toBeUndefined();
				expect(q.get(symbol)!.closeDate).toBeUndefined();
				expect(q.get(symbol)!.closeMove).toBeUndefined();
			}
		}
	});

	it('still reads the pause before the night as the closed market it is (20:30 ET)', () => {
		const q = bySymbol(parseWatchlist(asked, PAUSE_2030));
		expect(q.get('AAPL')).toMatchObject({
			session: 'closed',
			lastClose: 341.39,
			closeDate: '2026-12-10',
			closeMove: -3.09
		});
		expect(q.get('KRUS')).toMatchObject({
			session: 'closed',
			lastClose: 19.41,
			closeDate: '2026-12-10'
		});
	});
});

describe('currentSession', () => {
	// Thursday 10 December 2026 and the night after, Eastern (UTC−5).
	const et = (day: number, hh: number, mm = 0) => new Date(Date.UTC(2026, 11, day, hh + 5, mm));

	it('is the evening\'s after hours through the 20:00–21:00 pause', () => {
		expect(currentSession(et(10, 16, 0))).toBe('post');
		expect(currentSession(et(10, 20, 30))).toBe('post');
		expect(currentSession(et(10, 20, 59))).toBe('post');
	});

	it('is the night from 21:00 to 04:00, then the pre-market', () => {
		expect(currentSession(et(10, 21, 0))).toBe('night');
		expect(currentSession(et(10, 21, 42))).toBe('night');
		expect(currentSession(et(11, 1, 30))).toBe('night');
		expect(currentSession(et(11, 3, 59))).toBe('night');
		expect(currentSession(et(11, 4, 0))).toBe('pre');
		expect(currentSession(et(11, 9, 30))).toBe('closed');
	});
});

describe('tablePrint', () => {
	it("takes the consolidated cell's price while it has one", () => {
		expect(tablePrint('$349.0493 +4.7593 (+1.38%)', '$349.0493')).toBe(349.0493);
		expect(tablePrint('$20.7', '$20.7')).toBe(20.7);
	});

	it("takes the trades table's first row once the cell is empty, from 20:00 (10 December 2026, 20:30 ET)", () => {
		// AAPL: the row empty, the first trade 19:59:56 at $341.20.
		expect(tablePrint(undefined, '$341.2')).toBe(341.2);
		expect(tablePrint('', '$ 125.15')).toBe(125.15);
		expect(tablePrint(null, '$341.2')).toBe(341.2);
	});

	it('is nothing with neither', () => {
		expect(tablePrint(undefined, undefined)).toBeUndefined();
		expect(tablePrint('', '')).toBeUndefined();
		expect(tablePrint(null, '$0')).toBeUndefined();
	});
});

describe('parseWatchlist', () => {
	const row = (symbol: string, lastSalePrice: string, percentageChange: string, volume = '1,000') => ({
		symbol,
		lastSalePrice,
		percentageChange,
		volume
	});

	it('dates the close by the row: the rolled-back Wednesday of 5 November at 21:05 ET, an evening trade', () => {
		// Copied from the live answer: Thursday's session was over, and the row was Wednesday's.
		const wednesday = {
			symbol: 'AAPL',
			lastSalePrice: '$349.51',
			netChange: '+17.61',
			percentageChange: '+5.31%',
			lastTradeTimestamp: 'Nov 4, 2026',
			volume: '89,638,099',
			marketStatus: 'Market Closed'
		};
		expect(parseWatchlist(['AAPL'], [wednesday])[0]).toMatchObject({
			lastClose: 349.51,
			closeMove: 5.31,
			closeDate: '2026-11-04'
		});
		const evening = {
			symbol: 'AAPL',
			lastSalePrice: '$343.32',
			netChange: '-0.85',
			percentageChange: '-0.25%',
			lastTradeTimestamp: 'Nov 5, 2026 7:59 PM ET',
			marketStatus: 'After Hours'
		};
		expect(parseWatchlist(['AAPL'], [evening])[0].closeDate).toBe('2026-11-05');
		// During the session there is no close to date.
		expect(parseWatchlist(['AAPL'], [row('AAPL', '$344.17', '-1.53%')])[0].closeDate).toBeUndefined();
	});

	it("keeps the row's previous close only where its close is dated: 6 November 2026 at 16:38 ET", () => {
		const post = {
			symbol: 'AAPL',
			lastSalePrice: '$341.90',
			netChange: '-0.47',
			percentageChange: '-0.14%',
			lastTradeTimestamp: 'Nov 6, 2026 4:38 PM ET',
			volume: '40,690,575',
			previousClosePrice: 344.17,
			marketStatus: 'After Hours'
		};
		expect(parseWatchlist(['AAPL'], [post])[0]).toMatchObject({
			lastClose: 342.37,
			closeDate: '2026-11-06',
			prevClose: 344.17
		});
		// A pre-market trade dates nothing, so its previous close is not kept.
		const pre = { ...post, lastTradeTimestamp: 'Nov 9, 2026 7:02 AM ET', marketStatus: 'Pre Market' };
		expect(parseWatchlist(['AAPL'], [pre])[0].prevClose).toBeUndefined();
		// Nor during the session.
		const regular = { ...post, lastTradeTimestamp: 'Nov 6, 2026 3:12 PM ET', marketStatus: 'Market Open' };
		expect(parseWatchlist(['AAPL'], [regular])[0].prevClose).toBeUndefined();
	});

	it('populates tradedAt for dated pre/post/night rows and omits it for date-only, closed, and regular rows', () => {
		const post = {
			symbol: 'AAPL',
			lastSalePrice: '$341.90',
			netChange: '-0.47',
			percentageChange: '-0.14%',
			lastTradeTimestamp: 'Nov 6, 2026 4:38 PM ET',
			marketStatus: 'After Hours'
		};
		const pre = {
			...post,
			lastTradeTimestamp: 'Nov 9, 2026 7:02 AM ET',
			marketStatus: 'Pre Market'
		};
		const night = {
			...post,
			lastTradeTimestamp: 'Dec 10, 2026 9:40 PM ET',
			marketStatus: 'PRE_MID_GT'
		};
		const dateOnly = {
			...post,
			lastTradeTimestamp: 'Nov 4, 2026',
			marketStatus: 'Pre Market'
		};
		const closed = {
			...post,
			lastTradeTimestamp: 'Nov 6, 2026 4:38 PM ET',
			marketStatus: 'Market Closed'
		};
		const regular = {
			...post,
			lastTradeTimestamp: 'Nov 6, 2026 3:12 PM ET',
			marketStatus: 'Market Open'
		};

		expect(parseWatchlist(['AAPL'], [post])[0].tradedAt).toBe(stampInstant('Nov 6, 2026 4:38 PM ET'));
		expect(parseWatchlist(['AAPL'], [pre])[0].tradedAt).toBe(stampInstant('Nov 9, 2026 7:02 AM ET'));
		expect(parseWatchlist(['AAPL'], [night])[0].tradedAt).toBe(stampInstant('Dec 10, 2026 9:40 PM ET'));

		const [qDateOnly] = parseWatchlist(['AAPL'], [dateOnly]);
		expect(qDateOnly.tradedAt).toBeUndefined();
		expect('tradedAt' in qDateOnly).toBe(false);

		const [qClosed] = parseWatchlist(['AAPL'], [closed]);
		expect(qClosed.tradedAt).toBeUndefined();
		expect('tradedAt' in qClosed).toBe(false);

		const [qRegular] = parseWatchlist(['AAPL'], [regular]);
		expect(qRegular.tradedAt).toBeUndefined();
		expect('tradedAt' in qRegular).toBe(false);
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
 * Each was checked against another feed's closes: GEV's move runs from Monday's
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

/**
 * `/calendar/earnings?date=` for three past days, as it answered on 21 October
 * 2026, trimmed to a few rows each: Apple's June quarter on 30 July, Walmart's
 * July quarter on 20 August, JPMorgan's September quarter on 13 October. Every
 * past row says `time-not-supplied`.
 */
const calendar = {
	'2026-07-30': {
		rows: [
			{ eps: '$1.91', surprise: '1.6', time: 'time-not-supplied', symbol: 'AAPL', name: 'Apple Inc.', marketCap: '$5,004,928,200,000', fiscalQuarterEnding: 'Jun/2026', epsForecast: '$1.88', noOfEsts: '11' },
			{ eps: '$1.88', surprise: '2.73', time: 'time-not-supplied', symbol: 'AMZN', name: 'Amazon.com, Inc.', marketCap: '$2,830,867,890,000', fiscalQuarterEnding: 'Jun/2026', epsForecast: '$1.83', noOfEsts: '13' }
		]
	},
	'2026-08-20': {
		rows: [
			{ eps: '$0.81', surprise: '10.96', time: 'time-not-supplied', symbol: 'WMT', name: 'Walmart Inc.', marketCap: '$941,735,670,000', fiscalQuarterEnding: 'Jul/2026', epsForecast: '$0.73', noOfEsts: '13' },
			{ eps: '$1.01', surprise: '-43.26', time: 'time-not-supplied', symbol: 'BABA', name: 'Alibaba Group Holding Limited', marketCap: '$263,009,305,000', fiscalQuarterEnding: 'Jun/2026', epsForecast: '$1.78', noOfEsts: '2' }
		]
	},
	'2026-10-13': {
		rows: [
			{ eps: '$5.75', surprise: '-3.2', time: 'time-not-supplied', symbol: 'JPM', name: 'J P Morgan Chase & Co', marketCap: '$886,584,840,000', fiscalQuarterEnding: 'Sep/2026', epsForecast: '$5.94', noOfEsts: '6' }
		]
	}
};

describe('calendarPrints', () => {
	it('keeps the figures and words the quarter as the surprise table does', () => {
		expect(calendarPrints(calendar['2026-07-30'])[0]).toEqual({
			symbol: 'AAPL',
			period: 'Jun 2026',
			epsEstimate: 1.88,
			epsActual: 1.91
		});
	});

	it('answers an empty day, weekend or holiday, with nothing', () => {
		expect(calendarPrints({ rows: null })).toEqual([]);
		expect(calendarPrints(null)).toEqual([]);
	});

	it('leaves a print not yet made absent rather than zero', () => {
		const [p] = calendarPrints({
			rows: [{ symbol: 'AAPL', eps: '', epsForecast: '$1.70', fiscalQuarterEnding: 'Sep/2026' }]
		});
		expect(p.epsActual).toBeUndefined();
	});
});

describe('printFor', () => {
	const day = calendarPrints(calendar['2026-07-30']);

	it("finds the company's line for the quarter the statement dates", () => {
		// Apple's statement dates the quarter 6/27/2026; the calendar says Jun/2026.
		expect(printFor(day, 'AAPL', '2026-06-27')?.epsActual).toBe(1.91);
	});

	it('does not take a line for another quarter', () => {
		expect(printFor(day, 'AAPL', '2026-03-28')).toBeUndefined();
		expect(printFor(day, 'AAPL', '2026-09-26')).toBeUndefined();
	});

	it('does not take another company', () => {
		expect(printFor(day, 'MSFT', '2026-06-27')).toBeUndefined();
	});

	it('takes a 52/53-week quarter that closed in the first days of the next month', () => {
		const prints = calendarPrints({
			rows: [{ symbol: 'XYZ', eps: '$1', epsForecast: '$1', fiscalQuarterEnding: 'Dec/2025' }]
		});
		expect(printFor(prints, 'XYZ', '2026-01-01')).toBeDefined();
	});
});

describe('historyPlan', () => {
	const noRecord = {
		data: null,
		status: { rCode: 200, bCodeMessage: [{ code: 1002, errorMessage: 'No record found.' }] }
	};
	const apple = {
		headers: { value1: 'Quarterly Ending:', value2: '6/27/2026', value3: '3/28/2026', value4: '12/27/2025', value5: '9/27/2025' },
		rows: [
			{ value1: 'Total Revenue', value2: '$102,466,000', value3: '$95,359,000', value4: '$124,300,000', value5: '$94,930,000' }
		]
	};

	it('uses the surprise table whenever it answers', () => {
		const table = {
			data: {
				earningsSurpriseTable: {
					rows: [{ fiscalQtrEnd: 'Jun 2026', dateReported: '7/30/2026', eps: 1.91, consensusForecast: 1.88 }]
				}
			}
		};
		const plan = historyPlan(table, apple);
		expect('quarters' in plan && plan.quarters[0].reported).toBe('2026-07-30');
	});

	it('falls back to the calendar when the table is silent about a company that has reported', () => {
		const plan = historyPlan(noRecord, apple);
		expect('statement' in plan).toBe(true);
		if (!('statement' in plan)) return;
		expect(plan.statement.map((q) => q.end)).toEqual([
			'2026-06-27',
			'2026-03-28',
			'2025-12-27',
			'2025-09-27'
		]);
		expect(plan.cause.message).toBe('Nasdaq: No record found.');
		expect(plan.cause.status).toBe(502);
	});

	it("falls back too when the table's read failed outright", () => {
		const down = new UpstreamError('nasdaq/surprise', 503, 'nasdaq/surprise 503');
		const plan = historyPlan(down, apple);
		expect('statement' in plan && plan.cause).toBe(down);
	});

	it('answers a fund, silent table and no statement, with nothing', () => {
		expect(historyPlan(noRecord, undefined)).toEqual({ quarters: [] });
	});

	it('keeps a failed read with nothing to search from as the failure', () => {
		const down = new UpstreamError('nasdaq/surprise', 503, 'nasdaq/surprise 503');
		expect(() => historyPlan(down, undefined)).toThrow(down);
	});
});

describe('statementQuarters', () => {
	it('zips revenue to its quarter by column, newest first, in whole units', () => {
		expect(
			statementQuarters({
				headers: { value1: 'Quarterly Ending:', value3: '3/31/2026', value2: '6/30/2026' },
				rows: [{ value1: 'Total Revenue', value2: '$50,000', value3: '$40,000' }]
			})
		).toEqual([
			{ end: '2026-06-30', revenue: 50_000_000 },
			{ end: '2026-03-31', revenue: 40_000_000 }
		]);
	});
});

describe('searchPlan', () => {
	const quarters = (...ends: string[]) => ends.map((end) => ({ end }));
	const today = '2026-10-21';

	it("does not look for the quarter the next report is for, and seeds the lag from it", () => {
		// Apple: statement to June, next report 2 November for September.
		const plan = searchPlan(
			quarters('2026-06-27', '2026-03-28', '2025-12-27', '2025-09-27'),
			{ date: '2026-11-02', hour: 'amc', period: 'Sep 2026' },
			today
		);
		expect(plan.projected).toBeUndefined();
		expect(plan.lag).toBe(37);
	});

	it('looks for the quarter after the statement when the company has reported it', () => {
		// JPMorgan: statement to June, September reported 13 October, next
		// report in January for December.
		const plan = searchPlan(
			quarters('2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30'),
			{ date: '2027-01-14', hour: 'bmo', period: 'Dec 2026' },
			today
		);
		expect(plan.projected).toBe('2026-09-30');
		// Fourteen days from December's close: where September is looked for first.
		expect(plan.lag).toBe(14);
	});

	it('treats a projected date in the window as that quarter, though it names none', () => {
		const plan = searchPlan(
			quarters('2026-07-26'),
			{ date: '2026-11-18', hour: '', estimated: true },
			today
		);
		expect(plan.projected).toBeUndefined();
		expect(plan.lag).toBe(24);
	});

	it('does not look for a successor whose window has not opened', () => {
		expect(searchPlan(quarters('2026-09-30'), null, '2026-10-03').projected).toBeUndefined();
	});

	it('looks for the successor, from a month out, with no next report to go on', () => {
		const plan = searchPlan(quarters('2026-06-30'), null, today);
		expect(plan).toEqual({ projected: '2026-09-30', quarters: ['2026-06-30'], lag: 30 });
	});
});

/**
 * `/analyst/{sym}/earnings-date` as it answered on 21 October 2026. Prose, not
 * fields, so the parse is pinned against the wording the page actually uses.
 */
describe('earningsDateAnswer', () => {
	const ok = (reportText: string | null, announcement: string | null) => ({
		data: { reportText, announcement },
		status: { rCode: 200, bCodeMessage: null }
	});

	it('reads a confirmed date, its hour, quarter and estimate', () => {
		const aapl = ok(
			"Apple Inc. Common Stock is expected* to report earnings on  11/02/2026 after market close.  The report will be for the fiscal Quarter ending Sep 2026.  According to Zacks Investment Research, based on  8 analysts'  forecasts, the consensus EPS forecast for the quarter is $2.  The reported EPS for the same quarter last year was $1.85.",
			'Earnings announcement* for AAPL: Nov 02, 2026'
		);
		expect(earningsDateAnswer(aapl)).toEqual({
			date: '2026-11-02',
			hour: 'amc',
			epsEstimate: 2,
			period: 'Sep 2026'
		});
		// A confirmed date carries no flag at all: absent means confirmed.
		expect(earningsDateAnswer(aapl)).not.toHaveProperty('estimated', true);
	});

	it('reads a report before the open', () => {
		const wmt = ok(
			"Walmart Inc. Common Stock is expected* to report earnings on  11/19/2026 before market open.  The report will be for the fiscal Quarter ending Oct 2026.  According to Zacks Investment Research, based on  12 analysts'  forecasts, the consensus EPS forecast for the quarter is $0.63.  The reported EPS for the same quarter last year was $0.62.",
			'Earnings announcement* for WMT: Nov 19, 2026'
		);
		expect(earningsDateAnswer(wmt)).toEqual({
			date: '2026-11-19',
			hour: 'bmo',
			epsEstimate: 0.63,
			period: 'Oct 2026'
		});
	});

	it('leaves the hour and quarter absent on a projected date', () => {
		const gme = ok(
			"GameStop Corporation Common Stock is estimated to report earnings on  12/08/2026. The upcoming earnings date is derived from an algorithm based on a company's historical reporting dates. Our vendor, Zacks Investment Research, might revise this date in the future, once the company announces the actual earnings date. According to Zacks Investment Research, based on  1 analysts' forecasts, the consensus EPS forecast for the quarter is $0.2.  The reported EPS for the same quarter last year was $0.24.",
			'Earnings announcement* for GME: Dec 8, 2026'
		);
		expect(earningsDateAnswer(gme)).toEqual({
			date: '2026-12-08',
			hour: '',
			epsEstimate: 0.2,
			period: undefined,
			estimated: true
		});
	});

	it('marks a projected date as estimated', () => {
		const nvda = ok(
			"NVIDIA Corporation Common Stock is estimated to report earnings on  11/18/2026. The upcoming earnings date is derived from an algorithm based on a company's historical reporting dates. Our vendor, Zacks Investment Research, might revise this date in the future, once the company announces the actual earnings date. According to Zacks Investment Research, based on  13 analysts' forecasts, the consensus EPS forecast for the quarter is $2.49.  The reported EPS for the same quarter last year was $1.24.",
			'Earnings announcement* for NVDA: Nov 18, 2026'
		);
		const cost = ok(
			"Costco Wholesale Corporation Common Stock is estimated to report earnings on  12/10/2026. The upcoming earnings date is derived from an algorithm based on a company's historical reporting dates. Our vendor, Zacks Investment Research, might revise this date in the future, once the company announces the actual earnings date. According to Zacks Investment Research, based on  10 analysts' forecasts, the consensus EPS forecast for the quarter is $4.87.  The reported EPS for the same quarter last year was $4.34.",
			'Earnings announcement* for COST: Dec 10, 2026'
		);
		expect(earningsDateAnswer(nvda)).toMatchObject({
			date: '2026-11-18',
			hour: '',
			epsEstimate: 2.49,
			estimated: true
		});
		expect(earningsDateAnswer(cost)).toMatchObject({
			date: '2026-12-10',
			hour: '',
			epsEstimate: 4.87,
			estimated: true
		});
	});

	it('answers none for a company that has just reported', () => {
		const jpm = ok(
			"Our vendor, Zacks Investment Research, hasn't provided us with the upcoming earnings report date.",
			'Earnings announcement* for JPM: '
		);
		expect(earningsDateAnswer(jpm)).toBeNull();
	});

	it('throws a silent answer in Nasdaq’s words rather than reading it as no date', () => {
		const silent = {
			data: null,
			status: {
				rCode: 200,
				bCodeMessage: [{ errorMessage: 'No record found.' }]
			}
		};
		expect(() => earningsDateAnswer(silent)).toThrow(UpstreamError);
		expect(() => earningsDateAnswer(silent)).toThrow('Nasdaq: No record found.');
		expect(() => earningsDateAnswer(null)).toThrow('Nasdaq sent no earnings date');
	});

	it('throws for a stock the page claims not to know', () => {
		const unknown = {
			data: { reportText: null, announcement: null },
			status: {
				rCode: 400,
				bCodeMessage: [{ errorMessage: 'Symbol not exists.' }]
			}
		};
		try {
			earningsDateAnswer(unknown);
			expect.unreachable();
		} catch (e) {
			expect(e).toBeInstanceOf(UpstreamError);
			expect((e as UpstreamError).status).toBe(502);
			expect((e as UpstreamError).message).toBe('Nasdaq: Symbol not exists.');
		}
	});

	it('throws prose with no date in it', () => {
		expect(() =>
			earningsDateAnswer(ok('Something else entirely.', 'Earnings announcement* for X: '))
		).toThrow('Nasdaq: Something else entirely.');
	});
});

describe('summaryOf', () => {
	it('drops the "Key Points" heading the feed fuses to the first sentence', () => {
		expect(summaryOf('Key PointsApple continues to generate massive free cash flow.')).toBe(
			'Apple continues to generate massive free cash flow.'
		);
	});

	it('leaves every other description as written', () => {
		expect(summaryOf('The latest trading day saw Apple settle at $339.5.')).toBe(
			'The latest trading day saw Apple settle at $339.5.'
		);
		expect(summaryOf('Analysts list key points for the quarter.')).toBe(
			'Analysts list key points for the quarter.'
		);
	});
});

/**
 * The chart read's night minutes (`design/overnight-session.md`, B2 and B4):
 * from 21:00 the `rs` read's day is the next trade date's, and its points are
 * night minutes — AAPL at 01:30 on 11 December 2026 ran 21:00 → 01:30, 256
 * points. Wall clock written as UTC, as Nasdaq sends it.
 */
describe('nightMinutes', () => {
	const wall = (d: number, h: number, m: number) => Date.UTC(2026, 11, d, h, m);

	it('keeps 21:00–04:00 at each minute’s real instant, newest last, and nothing from the day', () => {
		const chart = [
			{ x: wall(10, 19, 59), y: 341.2 },
			{ x: wall(10, 21, 0), y: 341.1 },
			{ x: wall(11, 1, 30), y: 341.81 },
			{ x: wall(11, 1, 29), y: 341.78 },
			{ x: wall(11, 4, 0), y: 342 }
		];
		expect(nightMinutes(chart)).toEqual([
			{ at: Date.parse('2026-12-10T21:00:00-05:00'), px: 341.1 },
			{ at: Date.parse('2026-12-11T01:29:00-05:00'), px: 341.78 },
			{ at: Date.parse('2026-12-11T01:30:00-05:00'), px: 341.81 }
		]);
	});

	it('keeps only the newest thirty', () => {
		const chart = Array.from({ length: 40 }, (_, i) => ({ x: wall(11, 0, i), y: 100 + i }));
		const kept = nightMinutes(chart);
		expect(kept).toHaveLength(30);
		expect(kept[29].px).toBe(139);
	});
});

describe('bars: cache option', () => {
	const jsonResponse = (body: unknown) =>
		new Response(JSON.stringify(body), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});

	const HISTORY_ENVELOPE = {
		data: {
			tradesTable: {
				rows: [
					{ date: '11/13/2026', close: '$162.85', volume: '1,000', open: '$160.00', high: '$165.00', low: '$159.00' },
					{ date: '11/12/2026', close: '$161.00', volume: '900', open: '$159.50', high: '$162.00', low: '$158.00' }
				]
			}
		},
		status: { rCode: 200, bCodeMessage: null }
	};

	beforeEach(() => {
		clearCache();
		resetGates();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		clearCache();
		resetGates();
	});

	it('caches fetched daily bars by default for interactive reads', async () => {
		const urls: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = String(input);
				urls.push(url);
				if (url.includes('/info?')) {
					return jsonResponse({ data: { symbol: 'AAPL' }, status: { rCode: 200, bCodeMessage: null } });
				}
				return jsonResponse(HISTORY_ENVELOPE);
			})
		);

		const first = await bars('AAPL', 30);
		const second = await bars('AAPL', 30);

		expect(first).toHaveLength(2);
		expect(second).toBe(first);
		expect(held('nasdaq:bars:AAPL:30')).toBe(first);
		expect(urls.filter((u) => u.includes('/historical?'))).toHaveLength(1);
	});

	it('does not write bars into cache.ts when { cache: false } is passed, while still caching assetClass', async () => {
		const urls: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL) => {
				const url = String(input);
				urls.push(url);
				if (url.includes('/info?')) {
					return jsonResponse({ data: { symbol: 'MSFT' }, status: { rCode: 200, bCodeMessage: null } });
				}
				return jsonResponse(HISTORY_ENVELOPE);
			})
		);

		const first = await bars('MSFT', 400, { cache: false });
		const second = await bars('MSFT', 400, { cache: false });

		expect(first.map((b) => b.date)).toEqual(['2026-11-12', '2026-11-13']);
		expect(second).toEqual(first);
		expect(held('nasdaq:bars:MSFT:400')).toBeUndefined();
		expect(held('nasdaq:class:MSFT')).toBe('stocks');
		expect(urls.filter((u) => u.includes('/info?'))).toHaveLength(1);
		expect(urls.filter((u) => u.includes('/historical?'))).toHaveLength(2);
	});
});
