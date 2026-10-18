import { describe, expect, it } from 'vitest';

import { fromEasternWall } from './nasdaq';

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
