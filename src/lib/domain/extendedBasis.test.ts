import { describe, expect, it } from 'vitest';
import { extendedMove, nightDateOf, tableTradeTime } from './extendedBasis';

// October 2026 is EDT (UTC-4). Tue 27 Oct, 20:00 ET = 2026-10-28T00:00Z.
const at = (iso: string) => new Date(iso);
const AFTER_CLOSE = at('2026-10-27T22:00:00Z'); // Tue 18:00 ET
const OVERNIGHT = at('2026-10-28T04:45:00Z'); // Wed 00:45 ET
const PRE = at('2026-10-28T11:00:00Z'); // Wed 07:00 ET

describe('extendedMove', () => {
	it('RIVN: measured from the 4:00 PM close, not Nasdaq\'s +3.41%', () => {
		const move = extendedMove('post', 11.8196, { date: '2026-10-27', px: 11.8 }, AFTER_CLOSE);
		expect(move).toEqual({ change: 0.0196, pct: 0.17 });
	});

	it('an unchanged close is a zero, not an absence', () => {
		expect(extendedMove('post', 11.8, { date: '2026-10-27', px: 11.8 }, AFTER_CLOSE)).toEqual({ change: 0, pct: 0 });
	});

	it('never reports a negative zero', () => {
		const m = extendedMove('post', 11.8196, { date: '2026-10-27', px: 11.82 }, AFTER_CLOSE);
		expect(Object.is(m.pct, 0)).toBe(true);
		expect(m.change).toBe(-0.0004);
	});

	it('overnight: Wednesday 00:45 still matches Tuesday\'s close', () => {
		expect(extendedMove('post', 11.8196, { date: '2026-10-27', px: 11.8 }, OVERNIGHT)).toEqual({ change: 0.0196, pct: 0.17 });
	});

	it('a close from the wrong day is absent', () => {
		// The cached quote straddling 16:00: yesterday's close under today's print.
		expect(extendedMove('post', 11.9, { date: '2026-10-27', px: 11.8 }, at('2026-10-28T21:00:00Z'))).toEqual({});
	});

	it('no close is absent', () => {
		expect(extendedMove('post', 11.8196, undefined, AFTER_CLOSE)).toEqual({});
	});

	it('no price is absent', () => {
		expect(extendedMove('post', undefined, { date: '2026-10-27', px: 11.8 }, AFTER_CLOSE)).toEqual({});
	});

	it('pre-market: from yesterday\'s regular close', () => {
		expect(extendedMove('pre', 12.04, { date: '2026-10-27', px: 11.8 }, PRE)).toEqual({ change: 0.24, pct: 2.03 });
	});

	it('pre-market the Friday after Thanksgiving: Wednesday\'s close, the holiday between', () => {
		const fri = at('2026-11-27T12:00:00Z'); // Fri 07:00 ET
		expect(extendedMove('pre', 12.04, { date: '2026-11-25', px: 11.8 }, fri)).toEqual({ change: 0.24, pct: 2.03 });
	});

	it('pre-market the Tuesday after a Monday holiday: Friday\'s close', () => {
		const tue = at('2026-09-08T11:00:00Z'); // Tue 07:00 ET, after Labor Day
		expect(extendedMove('pre', 12.04, { date: '2026-09-04', px: 11.8 }, tue)).toEqual({ change: 0.24, pct: 2.03 });
	});

	it('pre-market on Monday: Friday\'s close', () => {
		const mon = at('2026-11-02T12:00:00Z'); // Mon 07:00 ET
		expect(extendedMove('pre', 12.04, { date: '2026-10-30', px: 11.8 }, mon)).toEqual({ change: 0.24, pct: 2.03 });
	});

	it('overnight post session the morning after a holiday: the close before it', () => {
		const night = at('2026-11-27T05:30:00Z'); // Fri 00:30 ET; Thursday was Thanksgiving
		expect(extendedMove('post', 11.9, { date: '2026-11-25', px: 11.8 }, night)).toEqual({ change: 0.1, pct: 0.85 });
	});

	it('a close dated today during pre-market is absent', () => {
		expect(extendedMove('pre', 12.04, { date: '2026-10-28', px: 11.8 }, PRE)).toEqual({});
	});

	it('a close dated today in the small hours of the post session is absent', () => {
		expect(extendedMove('post', 11.9, { date: '2026-10-28', px: 11.8 }, OVERNIGHT)).toEqual({});
	});

	it('Saturday evening: Friday\'s close gives the after-hours move', () => {
		const sat = at('2026-10-31T22:00:00Z'); // Sat 18:00 ET
		expect(extendedMove('post', 11.9, { date: '2026-10-30', px: 11.8 }, sat)).toEqual({ change: 0.1, pct: 0.85 });
	});

	it('Sunday night: Friday\'s close gives the after-hours move', () => {
		const sun = at('2026-11-02T02:00:00Z'); // Sun 21:00 ET
		expect(extendedMove('post', 11.9, { date: '2026-10-30', px: 11.8 }, sun)).toEqual({ change: 0.1, pct: 0.85 });
	});

	it('weekday evening with yesterday\'s close is absent (the 16:00 straddle)', () => {
		expect(extendedMove('post', 11.9, { date: '2026-10-27', px: 11.8 }, at('2026-10-28T22:00:00Z'))).toEqual({});
	});

	it('Saturday evening with a close dated Saturday is absent', () => {
		const sat = at('2026-10-31T22:00:00Z');
		expect(extendedMove('post', 11.9, { date: '2026-10-31', px: 11.8 }, sat)).toEqual({});
	});
});

describe('tableTradeTime', () => {
	// Thu 5 Nov 2026, 16:45 ET (EST, UTC-5): the table's newest trade is 16:30:04.
	const NOV5 = at('2026-11-05T21:45:00Z');
	const nvda = { time: '16:30:04', price: 181.6971 };

	it('NVDA, 5 Nov: the first row is the print, dated by the session it follows', () => {
		expect(tableTradeTime('post', nvda, 181.6971, '2026-11-05', NOV5)).toBe(Date.parse('2026-11-05T21:30:04Z'));
	});

	it('converts on the date\'s own offset, either side of the clocks going back', () => {
		// 30 Oct is EDT (UTC-4); 6 Nov is EST (UTC-5). Same wall time, different instants.
		expect(tableTradeTime('post', nvda, 181.6971, '2026-10-30', at('2026-10-30T21:00:00Z'))).toBe(
			Date.parse('2026-10-30T20:30:04Z')
		);
		expect(tableTradeTime('post', nvda, 181.6971, '2026-11-06', at('2026-11-06T22:00:00Z'))).toBe(
			Date.parse('2026-11-06T21:30:04Z')
		);
		// Spring forward, Sun 8 Mar 2026: Monday's pre-market is EDT, Friday's was EST.
		const fri = tableTradeTime('pre', { time: '07:00:00', price: 10 }, 10, undefined, at('2026-03-06T12:30:00Z'))!;
		const mon = tableTradeTime('pre', { time: '07:00:00', price: 10 }, 10, undefined, at('2026-03-09T11:30:00Z'))!;
		expect(fri).toBe(Date.parse('2026-03-06T12:00:00Z'));
		expect(mon).toBe(Date.parse('2026-03-09T11:00:00Z'));
		expect(mon - fri).toBe(3 * 24 * 3_600_000 - 3_600_000);
	});

	it('after midnight, the evening\'s print keeps the evening\'s date', () => {
		const late = { time: '19:59:58', price: 181.2 };
		expect(tableTradeTime('post', late, 181.2, '2026-11-05', at('2026-11-06T05:30:00Z'))).toBe(
			Date.parse('2026-11-06T00:59:58Z')
		);
	});

	it('no time for a different trade, no close, a weekend pre-market, or a time not yet reached', () => {
		expect(tableTradeTime('post', nvda, 181.7, '2026-11-05', NOV5)).toBeUndefined();
		expect(tableTradeTime('post', nvda, 181.6971, undefined, NOV5)).toBeUndefined();
		expect(tableTradeTime('pre', { time: '07:00:00', price: 10 }, 10, undefined, at('2026-11-07T12:30:00Z'))).toBeUndefined();
		expect(tableTradeTime('post', { time: '17:30:00', price: 10 }, 10, '2026-11-05', NOV5)).toBeUndefined();
		expect(tableTradeTime('post', { time: '4:30 PM', price: 10 }, 10, '2026-11-05', NOV5)).toBeUndefined();
		expect(tableTradeTime('post', undefined, 10, '2026-11-05', NOV5)).toBeUndefined();
	});
});

/**
 * The night print's basis (`design/overnight-session.md`, B1): the last
 * official close — today's before midnight, the last before today after it
 * and on Sunday night — and never Nasdaq's own change. AAPL, 10–11 December
 * 2026: Thursday's official close $341.43, the night print $340.53 at 21:40
 * and $341.81 at 01:30 (Nasdaq: −0.90 and +0.38 from the same close).
 */
describe('extendedMove — the night', () => {
	const THU = { date: '2026-12-10', px: 341.43 };

	it('21:40 Thursday: from Thursday’s close', () => {
		expect(extendedMove('night', 340.53, THU, new Date('2026-12-10T21:40:00-05:00'))).toEqual({ change: -0.9, pct: -0.26 });
	});

	it('01:30 Friday: from Thursday’s close, the last before today', () => {
		expect(extendedMove('night', 341.81, THU, new Date('2026-12-11T01:30:00-05:00'))).toEqual({ change: 0.38, pct: 0.11 });
	});

	it('21:40 with a close a session stale is a dash, never Wednesday’s', () => {
		expect(extendedMove('night', 340.53, { date: '2026-12-09', px: 352.27 }, new Date('2026-12-10T21:40:00-05:00'))).toEqual({});
	});

	it('Sunday 21:30: from Friday’s close', () => {
		expect(extendedMove('night', 343.4, { date: '2026-12-11', px: 340 }, new Date('2026-12-13T21:30:00-05:00'))).toEqual({
			change: 3.4,
			pct: 1
		});
	});
});

describe('nightDateOf', () => {
	it('dates a night by its own stamp: the evening is the next day’s night, Sunday’s Monday’s', () => {
		expect(nightDateOf(new Date('2026-12-10T21:00:00-05:00'))).toBe('2026-12-11');
		expect(nightDateOf(new Date('2026-12-11T03:59:00-05:00'))).toBe('2026-12-11');
		expect(nightDateOf(new Date('2026-12-13T21:30:00-05:00'))).toBe('2026-12-14');
		expect(nightDateOf(new Date('2026-12-31T23:00:00-05:00'))).toBe('2027-01-01');
		expect(nightDateOf(new Date('2026-12-10T20:30:00-05:00'))).toBeUndefined();
		expect(nightDateOf(new Date('2026-12-11T04:00:00-05:00'))).toBeUndefined();
	});
});

describe('tableTradeTime — the night', () => {
	it('dates a night time by the night it is in, Sunday’s included', () => {
		const sunday = new Date('2026-12-13T21:45:00-05:00');
		expect(tableTradeTime('night', { time: '21:30:05', price: 343.4 }, 343.4, undefined, sunday)).toBe(
			Date.parse('2026-12-13T21:30:05-05:00')
		);
		const friday = new Date('2026-12-11T01:30:00-05:00');
		expect(tableTradeTime('night', { time: '23:10:00', price: 1 }, 1, undefined, friday)).toBe(
			Date.parse('2026-12-10T23:10:00-05:00')
		);
		expect(tableTradeTime('night', { time: '01:29:00', price: 1 }, 1, undefined, friday)).toBe(
			Date.parse('2026-12-11T01:29:00-05:00')
		);
		expect(tableTradeTime('night', { time: '19:59:56', price: 1 }, 1, undefined, friday)).toBeUndefined();
	});
});
