import { describe, expect, it } from 'vitest';
import { extendedSessionDate, inExtendedSession, pickExtendedPrint } from './extendedPrint';

// November 2026 is EST (UTC-5): 16:00 ET on Mon 9 Nov is 21:00Z.
const et = (date: string, hms: string) => Date.parse(`${date}T${hms}-05:00`);
const MON = '2026-11-09';
const now = (hms: string, date = MON) => new Date(et(date, hms));

describe('pickExtendedPrint', () => {
	it('RIVN: a table print timed 14:53 is not an after-hours print', () => {
		const picked = pickExtendedPrint({
			session: 'post',
			table: { px: 13.61, tradedAt: et(MON, '14:53:12') },
			sessionDate: MON,
			now: now('16:02:00')
		});
		expect(picked).toBeUndefined();
	});

	it('RIVN: the 14:53 table print gives way to the chart point after the close', () => {
		const picked = pickExtendedPrint({
			session: 'post',
			table: { px: 13.61, tradedAt: et(MON, '14:53:12') },
			chart: { px: 14.02, tradedAt: et(MON, '16:01:00'), session: 'post' },
			sessionDate: MON,
			now: now('16:02:00')
		});
		expect(picked).toEqual({ px: 14.02, tradedAt: et(MON, '16:01:00'), from: 'chart' });
	});

	it('TTWO: the chart point at 16:15 wins over a table print timed 16:04', () => {
		const picked = pickExtendedPrint({
			session: 'post',
			table: { px: 207.86, tradedAt: et(MON, '16:04:10') },
			chart: { px: 213.15, tradedAt: et(MON, '16:15:00'), session: 'post' },
			sessionDate: MON,
			now: now('16:16:30')
		});
		expect(picked).toEqual({ px: 213.15, tradedAt: et(MON, '16:15:00'), from: 'chart' });
	});

	it('the table wins when it is newer than the chart', () => {
		const picked = pickExtendedPrint({
			session: 'post',
			table: { px: 224.58, tradedAt: et(MON, '18:23:14') },
			chart: { px: 224.7, tradedAt: et(MON, '18:22:00'), session: 'post' },
			sessionDate: MON,
			now: now('18:38:00')
		});
		expect(picked?.from).toBe('table');
		expect(picked?.px).toBe(224.58);
	});

	it('equal times: the table, which is the trade itself', () => {
		const t = et(MON, '18:22:00');
		const picked = pickExtendedPrint({
			session: 'post',
			table: { px: 13.62, tradedAt: t },
			chart: { px: 13.6195, tradedAt: t, session: 'post' },
			sessionDate: MON,
			now: now('18:38:00')
		});
		expect(picked).toEqual({ px: 13.62, tradedAt: t, from: 'table' });
	});

	it('a chart point from another day is not this session\'s', () => {
		const picked = pickExtendedPrint({
			session: 'post',
			table: { px: 50, tradedAt: et(MON, '16:20:00') },
			chart: { px: 51, tradedAt: et('2026-11-06', '19:55:00'), session: 'post' },
			sessionDate: MON,
			now: now('16:40:00')
		});
		expect(picked?.from).toBe('table');
		expect(
			pickExtendedPrint({
				session: 'post',
				chart: { px: 51, tradedAt: et('2026-11-06', '19:55:00'), session: 'post' },
				sessionDate: MON,
				now: now('16:40:00')
			})
		).toBeUndefined();
	});

	it('a chart point of the other session is not this one\'s print', () => {
		expect(
			pickExtendedPrint({
				session: 'post',
				chart: { px: 51, tradedAt: et(MON, '17:00:00'), session: 'pre' },
				sessionDate: MON,
				now: now('17:30:00')
			})
		).toBeUndefined();
	});

	it('an undated table print is absent, not shown without a time', () => {
		expect(
			pickExtendedPrint({ session: 'post', table: { px: 10, tradedAt: undefined }, sessionDate: MON, now: now('17:00:00') })
		).toBeUndefined();
	});

	it('neither read: nothing', () => {
		expect(pickExtendedPrint({ session: 'post', sessionDate: MON, now: now('17:00:00') })).toBeUndefined();
	});

	it('no session date (no close): nothing, however the prints are timed', () => {
		expect(
			pickExtendedPrint({
				session: 'post',
				table: { px: 10, tradedAt: et(MON, '17:00:00') },
				chart: { px: 10, tradedAt: et(MON, '17:05:00') },
				sessionDate: undefined,
				now: now('17:30:00')
			})
		).toBeUndefined();
	});

	it('pre-market follows the same rules', () => {
		const tue = '2026-11-10';
		const pre = (table: number, chart: number) =>
			pickExtendedPrint({
				session: 'pre',
				table: { px: 217.0, tradedAt: table },
				chart: { px: 217.7, tradedAt: chart, session: 'pre' },
				sessionDate: tue,
				now: now('09:00:00', tue)
			});
		expect(pre(et(tue, '08:40:00'), et(tue, '08:59:00'))?.from).toBe('chart');
		expect(pre(et(tue, '08:59:30'), et(tue, '08:59:00'))?.from).toBe('table');
		// Yesterday evening's trade is not this morning's pre-market.
		expect(pre(et(MON, '19:59:00'), et(MON, '19:59:00'))).toBeUndefined();
	});

	it('a price that is not a price is not a print', () => {
		expect(
			pickExtendedPrint({ session: 'post', table: { px: 0, tradedAt: et(MON, '17:00:00') }, sessionDate: MON, now: now('17:30:00') })
		).toBeUndefined();
	});
});

describe('inExtendedSession', () => {
	const at = (hms: string) => et(MON, hms);
	const late = now('23:00:00');

	it('post runs from the close to 20:00', () => {
		expect(inExtendedSession('post', at('15:59:59'), MON, 960, late)).toBe(false);
		expect(inExtendedSession('post', at('16:00:00'), MON, 960, late)).toBe(true);
		expect(inExtendedSession('post', at('19:59:59'), MON, 960, late)).toBe(true);
		expect(inExtendedSession('post', at('20:00:00'), MON, 960, late)).toBe(false);
	});

	it('an early close moves the start of post', () => {
		expect(inExtendedSession('post', at('13:05:00'), MON, 780, late)).toBe(true);
		expect(inExtendedSession('post', at('12:59:00'), MON, 780, late)).toBe(false);
		// Not a close: 16:00 is assumed.
		expect(inExtendedSession('post', at('13:05:00'), MON, 1100, late)).toBe(false);
	});

	it('pre runs from 04:00 to before 09:30', () => {
		expect(inExtendedSession('pre', at('03:59:59'), MON, undefined, late)).toBe(false);
		expect(inExtendedSession('pre', at('04:00:00'), MON, undefined, late)).toBe(true);
		expect(inExtendedSession('pre', at('09:29:59'), MON, undefined, late)).toBe(true);
		expect(inExtendedSession('pre', at('09:30:00'), MON, undefined, late)).toBe(false);
	});

	it('a time in the future has not traded', () => {
		expect(inExtendedSession('post', at('17:05:00'), MON, 960, now('17:00:00'))).toBe(false);
	});
});

describe('extendedSessionDate', () => {
	it('post is the close\'s date; pre is today on a weekday, none at the weekend', () => {
		expect(extendedSessionDate('post', '2026-11-06', now('01:00:00', '2026-11-07'))).toBe('2026-11-06');
		expect(extendedSessionDate('post', undefined, now('17:00:00'))).toBeUndefined();
		expect(extendedSessionDate('pre', undefined, now('07:00:00'))).toBe(MON);
		expect(extendedSessionDate('pre', undefined, now('07:00:00', '2026-11-08'))).toBeUndefined();
	});
});
