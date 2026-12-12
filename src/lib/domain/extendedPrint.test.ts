import { describe, expect, it } from 'vitest';
import { extendedSessionDate, inExtendedSession, pickExtendedPrint, pickNightPrint, stampInstant } from './extendedPrint';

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

/**
 * The night print (`design/overnight-session.md`, B2), on the appendix's
 * real answers of 10–11 December 2026 (EST, UTC−5).
 */
describe('pickNightPrint', () => {
	const at = (iso: string) => Date.parse(iso);
	const quote = (px: number, stamp: string, status = 'Global Trading Session') => ({ status, px, stamp });
	const minute = (iso: string, px: number) => ({ at: at(iso), px });

	it('21:40: AAPL’s quote page, $340.53 at 9:40 PM — the chart twenty minutes behind', () => {
		expect(
			pickNightPrint({
				quote: quote(340.53, 'Dec 10, 2026 9:40 PM ET'),
				chart: [minute('2026-12-10T21:20:00-05:00', 340.66)],
				now: new Date(at('2026-12-10T21:40:30-05:00'))
			})
		).toEqual({ px: 340.53, tradedAt: at('2026-12-10T21:40:00-05:00'), from: 'quote' });
	});

	it('01:30: AAPL’s $341.81 at 1:29 AM, the chart’s 1:30 minute to the cent', () => {
		expect(
			pickNightPrint({
				quote: quote(341.81, 'Dec 11, 2026 1:29 AM ET'),
				chart: [minute('2026-12-11T01:29:00-05:00', 341.77), minute('2026-12-11T01:30:00-05:00', 341.81)],
				now: new Date(at('2026-12-11T01:30:20-05:00'))
			})
		).toEqual({ px: 341.81, tradedAt: at('2026-12-11T01:29:00-05:00'), from: 'quote' });
	});

	it('KRUS: a thin name stamped at its 7:30 PM trade has no night print', () => {
		expect(
			pickNightPrint({ quote: quote(19.38, 'Dec 10, 2026 7:30 PM ET'), now: new Date(at('2026-12-10T21:40:30-05:00')) })
		).toBeUndefined();
	});

	it('a price the chart’s minutes do not hold is refused, and the chart’s newest minute is the print', () => {
		// The regular close under the current minute, as TSLA's page held after hours on 5 November.
		const picked = pickNightPrint({
			quote: quote(347.87, 'Dec 11, 2026 1:30 AM ET'),
			chart: [minute('2026-12-11T01:29:00-05:00', 343.9), minute('2026-12-11T01:30:00-05:00', 343.89)],
			now: new Date(at('2026-12-11T01:30:20-05:00'))
		});
		expect(picked).toEqual({ px: 343.89, tradedAt: at('2026-12-11T01:30:00-05:00'), from: 'chart' });
	});

	it('with no chart minute near the stamp there is nothing to check against', () => {
		expect(
			pickNightPrint({
				quote: quote(340.53, 'Dec 10, 2026 9:40 PM ET'),
				chart: [minute('2026-12-10T21:20:00-05:00', 300)],
				now: new Date(at('2026-12-10T21:40:30-05:00'))
			})?.from
		).toBe('quote');
	});

	it('never an undated price, a bare date, a stamp after the moment of asking, or one from another night', () => {
		const now = new Date(at('2026-12-11T01:30:20-05:00'));
		expect(pickNightPrint({ quote: { status: 'Global Trading Session', px: 341.81 }, now })).toBeUndefined();
		expect(pickNightPrint({ quote: quote(341.39, 'Dec 10, 2026'), now })).toBeUndefined();
		expect(pickNightPrint({ quote: quote(341.81, 'Dec 11, 2026 1:45 AM ET'), now })).toBeUndefined();
		// Wednesday night's 1:29 AM is Thursday's night, not Friday's.
		expect(pickNightPrint({ quote: quote(341.81, 'Dec 10, 2026 1:29 AM ET'), now })).toBeUndefined();
	});

	it('only under the Night Session’s word: the pre-market’s or the closed page’s print is none', () => {
		const now = new Date(at('2026-12-11T01:30:20-05:00'));
		expect(pickNightPrint({ quote: quote(341.81, 'Dec 11, 2026 1:29 AM ET', 'Closed'), now })).toBeUndefined();
		expect(pickNightPrint({ quote: quote(341.81, 'Dec 11, 2026 1:29 AM ET', 'POST_MID_GT'), now })?.px).toBe(341.81);
	});

	it('the chart is never older than a night stamp the quote carried', () => {
		const picked = pickNightPrint({
			quote: quote(400, 'Dec 11, 2026 1:29 AM ET'),
			chart: [minute('2026-12-11T01:00:00-05:00', 341.5)],
			now: new Date(at('2026-12-11T01:30:20-05:00'))
		});
		// 400 is far from no chart minute near 1:29, so the quote stands unchecked; the
		// chart's 1:00 minute is older than its stamp and could not replace it anyway.
		expect(picked?.from).toBe('quote');
		const refused = pickNightPrint({
			quote: quote(400, 'Dec 11, 2026 1:29 AM ET'),
			chart: [minute('2026-12-11T01:00:00-05:00', 341.5), minute('2026-12-11T01:29:00-05:00', 341.8)],
			now: new Date(at('2026-12-11T01:30:20-05:00'))
		});
		expect(refused).toEqual({ px: 341.8, tradedAt: at('2026-12-11T01:29:00-05:00'), from: 'chart' });
	});

	it('Sunday 21:30 is Monday’s night, by the stamp’s own date', () => {
		expect(
			pickNightPrint({
				quote: quote(343.4, 'Dec 13, 2026 9:30 PM ET'),
				now: new Date(at('2026-12-13T21:30:30-05:00'))
			})?.tradedAt
		).toBe(at('2026-12-13T21:30:00-05:00'));
	});

	it('is nothing outside the night', () => {
		expect(
			pickNightPrint({ quote: quote(341.81, 'Dec 11, 2026 3:59 AM ET'), now: new Date(at('2026-12-11T04:01:00-05:00')) })
		).toBeUndefined();
	});
});

describe('the night’s dates', () => {
	it('extendedSessionDate: the trade date of the night now is in, weekends included', () => {
		expect(extendedSessionDate('night', undefined, new Date('2026-12-10T21:40:00-05:00'))).toBe('2026-12-11');
		expect(extendedSessionDate('night', undefined, new Date('2026-12-11T01:30:00-05:00'))).toBe('2026-12-11');
		expect(extendedSessionDate('night', undefined, new Date('2026-12-13T21:30:00-05:00'))).toBe('2026-12-14');
		expect(extendedSessionDate('night', undefined, new Date('2026-12-11T12:00:00-05:00'))).toBeUndefined();
	});

	it('inExtendedSession: 21:00 the evening before to 04:00, not the pause', () => {
		const n = new Date('2026-12-11T03:59:00-05:00');
		const t = (iso: string) => Date.parse(iso);
		expect(inExtendedSession('night', t('2026-12-10T21:00:00-05:00'), '2026-12-11', undefined, n)).toBe(true);
		expect(inExtendedSession('night', t('2026-12-11T03:58:00-05:00'), '2026-12-11', undefined, n)).toBe(true);
		expect(inExtendedSession('night', t('2026-12-10T20:59:00-05:00'), '2026-12-11', undefined, n)).toBe(false);
		expect(inExtendedSession('night', t('2026-12-09T22:00:00-05:00'), '2026-12-11', undefined, n)).toBe(false);
	});

	it('stampInstant reads a minute, and nothing else', () => {
		expect(stampInstant('Dec 11, 2026 1:29 AM ET')).toBe(Date.parse('2026-12-11T01:29:00-05:00'));
		expect(stampInstant('Dec 10, 2026 12:05 AM ET')).toBe(Date.parse('2026-12-10T00:05:00-05:00'));
		expect(stampInstant('Dec 10, 2026')).toBeUndefined();
		expect(stampInstant('Closed at Dec 10, 2026 4:00 PM ET')).toBeUndefined();
		expect(stampInstant(undefined)).toBeUndefined();
	});
});
