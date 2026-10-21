import { describe, expect, it } from 'vitest';

import { projectionsFrom } from './macro';
import type { EconomicEvent } from './sources/nasdaq';

/**
 * Projection rows from Nasdaq's economic calendar, as `economicEventsOn` hands
 * them on. `september` is 17 September 2026 as recorded on 21 October — the
 * feed dates the round a day after the Board does — and `december` is the
 * shape a round takes before it reports: a `previous` column and no actual.
 */
const row = (date: string, horizon: string, actual?: string, previous?: string): EconomicEvent => ({
	date,
	time: '14:00',
	eventName: `Interest Rate Projection - ${horizon}`,
	actual,
	previous
});

const september = [
	row('2026-09-17', '1st Yr', '4.1%', '3.6%'),
	row('2026-09-17', '2nd Yr', '3.9%', '3.4%'),
	row('2026-09-17', '3rd Yr', '3.6%', '3.1%'),
	row('2026-09-17', 'Current', '4.1%', '3.8%'),
	row('2026-09-17', 'Longer', '3.2%', '3.1%'),
	{ date: '2026-09-17', time: '14:00', eventName: 'Fed Interest Rate Decision', actual: '4.00%' }
];

describe('projectionsFrom', () => {
	it("reads a reported round in the Committee's order", () => {
		expect(projectionsFrom(september)).toEqual([
			{ horizon: 'Current', percent: 4.1, reported: true },
			{ horizon: '1st Yr', percent: 4.1, reported: true },
			{ horizon: '2nd Yr', percent: 3.9, reported: true },
			{ horizon: '3rd Yr', percent: 3.6, reported: true },
			{ horizon: 'Longer', percent: 3.2, reported: true }
		]);
	});

	it('keeps the reported round over a later one still carrying it forward', () => {
		const december = [row('2026-12-10', 'Current', undefined, '4.1%')];
		expect(projectionsFrom([...september, ...december])[0]).toEqual({
			horizon: 'Current',
			percent: 4.1,
			reported: true
		});
	});

	it('has nothing to read from a window with no projections meeting in it', () => {
		expect(projectionsFrom([september[5]])).toEqual([]);
	});
});
