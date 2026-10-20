import { describe, expect, it } from 'vitest';

import { fromEasternWall, parseWatchlist } from './nasdaq';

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
