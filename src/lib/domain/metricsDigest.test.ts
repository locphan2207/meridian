import { describe, expect, it } from 'vitest';
import {
	CLIENT_METRIC_EVENTS,
	SERVER_METRIC_EVENTS,
	emptyDailyMetrics,
	type DailyMetricsDoc,
	type MetricEvent
} from './metrics';
import {
	formatDailyMetricsDigest,
	isPastDigestHourPt,
	isValidMetricsDay,
	nextDigestRunAt,
	pacificInstant,
	pacificOf,
	priorMetricsDays,
	yesterdayMetricsDay
} from './metricsDigest';

function makeDoc(
	date: string,
	overrides: Partial<DailyMetricsDoc> = {}
): DailyMetricsDoc {
	return {
		...emptyDailyMetrics(date, `${date}T23:59:00.000Z`),
		...overrides
	};
}

describe('isValidMetricsDay', () => {
	it('accepts valid YYYY-MM-DD dates including leap days', () => {
		expect(isValidMetricsDay('2026-05-10')).toBe(true);
		expect(isValidMetricsDay('2024-02-29')).toBe(true);
		expect(isValidMetricsDay('2026-12-31')).toBe(true);
	});

	it('rejects malformed strings and impossible calendar dates', () => {
		expect(isValidMetricsDay('not-a-date')).toBe(false);
		expect(isValidMetricsDay('2026-2-05')).toBe(false);
		expect(isValidMetricsDay('2026-02-30')).toBe(false);
		expect(isValidMetricsDay('2025-02-29')).toBe(false);
		expect(isValidMetricsDay('2026-13-01')).toBe(false);
		expect(isValidMetricsDay('2026-00-10')).toBe(false);
		expect(isValidMetricsDay('2026-04-31')).toBe(false);
		expect(isValidMetricsDay('')).toBe(false);
		expect(isValidMetricsDay(null)).toBe(false);
		expect(isValidMetricsDay(undefined)).toBe(false);
	});
});

describe('Pacific Time day and schedule helpers', () => {
	it('computes yesterdayMetricsDay across PST/PDT, month, and year rollovers', () => {
		// 2026-01-01 00:00:01 PST = 2026-01-01T08:00:01Z
		expect(yesterdayMetricsDay(Date.parse('2026-01-01T08:00:01Z'))).toBe('2025-12-31');
		// 2025-12-31 23:59:59 PST = 2026-01-01T07:59:59Z
		expect(yesterdayMetricsDay(Date.parse('2026-01-01T07:59:59Z'))).toBe('2025-12-30');
		// Non-leap March 1 in PST
		expect(yesterdayMetricsDay(Date.parse('2026-03-01T16:00:00Z'))).toBe('2026-02-28');
		// Leap year March 1 in PST
		expect(yesterdayMetricsDay(Date.parse('2024-03-01T16:00:00Z'))).toBe('2024-02-29');
	});

	it('computes yesterdayMetricsDay across spring-forward and fall-back DST transitions', () => {
		// 2026-03-08 is US spring-forward (PST -> PDT at 02:00 local)
		expect(yesterdayMetricsDay(Date.parse('2026-03-08T08:30:00Z'))).toBe('2026-03-07'); // 00:30 PST
		expect(yesterdayMetricsDay(Date.parse('2026-03-08T15:00:00Z'))).toBe('2026-03-07'); // 08:00 PDT
		expect(yesterdayMetricsDay(Date.parse('2026-03-09T07:30:00Z'))).toBe('2026-03-08'); // 00:30 PDT

		// 2026-11-01 is US fall-back (PDT -> PST at 02:00 local)
		expect(yesterdayMetricsDay(Date.parse('2026-11-01T08:30:00Z'))).toBe('2026-10-31'); // 01:30 PDT
		expect(yesterdayMetricsDay(Date.parse('2026-11-01T09:30:00Z'))).toBe('2026-10-31'); // 01:30 PST
		expect(yesterdayMetricsDay(Date.parse('2026-11-01T16:00:00Z'))).toBe('2026-10-31'); // 08:00 PST
	});

	it('computes priorMetricsDays newest-first across month and year boundaries', () => {
		expect(priorMetricsDays('2026-01-03', 7)).toEqual([
			'2026-01-02',
			'2026-01-01',
			'2025-12-31',
			'2025-12-30',
			'2025-12-29',
			'2025-12-28',
			'2025-12-27'
		]);
		expect(priorMetricsDays('2026-03-02', 3)).toEqual([
			'2026-03-01',
			'2026-02-28',
			'2026-02-27'
		]);
		expect(priorMetricsDays('2026-05-10', 0)).toEqual([]);
	});

	it('computes nextDigestRunAt strictly after nowMs before, at, and after 08:00 PT', () => {
		// Standard time (PST = UTC-8): 2026-01-15 08:00 PST = 2026-01-15T16:00:00Z
		const eightAmPst = Date.parse('2026-01-15T16:00:00Z');
		const nextDayEightAmPst = Date.parse('2026-01-16T16:00:00Z');

		expect(nextDigestRunAt(eightAmPst - 60_000)).toBe(eightAmPst);
		expect(nextDigestRunAt(eightAmPst - 1)).toBe(eightAmPst);
		expect(nextDigestRunAt(eightAmPst)).toBe(nextDayEightAmPst);
		expect(nextDigestRunAt(eightAmPst + 1)).toBe(nextDayEightAmPst);

		// Daylight time (PDT = UTC-7): 2026-07-15 08:00 PDT = 2026-07-15T15:00:00Z
		const eightAmPdt = Date.parse('2026-07-15T15:00:00Z');
		const nextDayEightAmPdt = Date.parse('2026-07-16T15:00:00Z');

		expect(nextDigestRunAt(eightAmPdt - 3_600_000)).toBe(eightAmPdt);
		expect(nextDigestRunAt(eightAmPdt)).toBe(nextDayEightAmPdt);
	});

	it('handles spring-forward (23h day) and fall-back (25h day) DST transitions in nextDigestRunAt', () => {
		// Spring forward: 2026-03-07 08:00 PST (16:00Z) -> 2026-03-08 08:00 PDT (15:00Z) = 23h
		const mar7Eight = Date.parse('2026-03-07T16:00:00Z');
		const mar8Eight = nextDigestRunAt(mar7Eight);
		expect(mar8Eight).toBe(Date.parse('2026-03-08T15:00:00Z'));
		expect(mar8Eight - mar7Eight).toBe(23 * 3_600_000);
		expect(pacificOf(mar8Eight)).toEqual({ date: '2026-03-08', minutes: 8 * 60 });

		// Fall back: 2026-10-31 08:00 PDT (15:00Z) -> 2026-11-01 08:00 PST (16:00Z) = 25h
		const oct31Eight = Date.parse('2026-10-31T15:00:00Z');
		const nov1Eight = nextDigestRunAt(oct31Eight);
		expect(nov1Eight).toBe(Date.parse('2026-11-01T16:00:00Z'));
		expect(nov1Eight - oct31Eight).toBe(25 * 3_600_000);
		expect(pacificOf(nov1Eight)).toEqual({ date: '2026-11-01', minutes: 8 * 60 });
	});

	it('checks isPastDigestHourPt accurately around 08:00 PT', () => {
		const eightPst = pacificInstant('2026-01-15', 8 * 60);
		expect(isPastDigestHourPt(eightPst - 60_000)).toBe(false); // 07:59 PST
		expect(isPastDigestHourPt(eightPst)).toBe(true); // 08:00 PST
		expect(isPastDigestHourPt(eightPst + 60_000)).toBe(true); // 08:01 PST

		const eightPdt = pacificInstant('2026-07-15', 8 * 60);
		expect(isPastDigestHourPt(eightPdt - 60_000)).toBe(false); // 07:59 PDT
		expect(isPastDigestHourPt(eightPdt)).toBe(true); // 08:00 PDT
	});
});

describe('formatDailyMetricsDigest', () => {
	it('handles a null (zero-activity) day with no prior history using em dashes, never NaN or 0%', () => {
		const result = formatDailyMetricsDigest({
			date: '2026-05-10',
			doc: null,
			previousDay: null,
			priorSevenDays: [],
			meta: { durable: false, ownerExcluded: false }
		});

		expect(result.subject).toBe('Meridian Daily Metrics · 2026-05-10 · 0 visits · 0 users');
		expect(result.summary).toEqual({
			date: '2026-05-10',
			visits: 0,
			uniqueVisitors: 0,
			uniqueUsers: 0,
			signups: 0,
			logins: 0,
			topTickers: [],
			priorDaysCount: 0,
			durable: false,
			ownerExcluded: false
		});

		expect(result.text).toContain('No ticker views recorded');
		expect(result.text).toContain('vs yesterday: —  |  vs 7d avg: —');
		expect(result.text).toContain('Window: 2026-05-10 00:00–23:59 America/Los_Angeles');
		expect(result.text).toContain('Owner/internal exclusion: not configured');
		expect(result.text).toContain('Store: memory');
		expect(result.text).not.toContain('NaN');
		expect(result.text).not.toContain('Infinity');

		expect(result.html).toContain('No ticker views recorded');
		expect(result.html).toContain('—');
		expect(result.html).toContain('not configured');
		expect(result.html).toContain('memory');
		expect(result.html).not.toContain('NaN');
		expect(result.html).not.toContain('Infinity');
	});

	it('computes DoD and 7-day average deltas accurately and omits percentage when baseline is 0', () => {
		const today = makeDoc('2026-05-10', {
			counts: {
				visit: 120,
				'auth.signup': 4,
				'auth.signin': 10
			},
			uniqueVisitors: 80,
			uniqueUsers: 25
		});

		const yesterday = makeDoc('2026-05-09', {
			counts: {
				visit: 100, // +20% (+20)
				'auth.signup': 0, // baseline 0 -> em dash
				'auth.signin': 10 // 0%
			},
			uniqueVisitors: 100, // -20% (-20)
			uniqueUsers: 20 // +25% (+5)
		});

		// Only 2 of 7 prior days present: avg should divide by 2, not 7.
		const dayMinus2 = makeDoc('2026-05-08', {
			counts: {
				visit: 60, // avg of [100, 60] = 80 -> 120 vs 80 = +50%
				'auth.signup': 0, // avg 0 -> em dash
				'auth.signin': 20 // avg of [10, 20] = 15 -> 10 vs 15 = -33%
			},
			uniqueVisitors: 60, // avg of [100, 60] = 80 -> 80 vs 80 = 0%
			uniqueUsers: 30 // avg of [20, 30] = 25 -> 25 vs 25 = 0%
		});

		const result = formatDailyMetricsDigest({
			date: '2026-05-10',
			doc: today,
			previousDay: yesterday,
			priorSevenDays: [yesterday, dayMinus2, null, null, null, null, null],
			meta: { durable: true, ownerExcluded: true }
		});

		expect(result.subject).toBe('Meridian Daily Metrics · 2026-05-10 · 120 visits · 25 users');
		expect(result.summary.priorDaysCount).toBe(2);

		expect(result.text).toContain('Visits: 120  |  vs yesterday: +20% (+20)  |  vs 7d avg: +50% (avg 80)');
		expect(result.text).toContain('Unique Visitors: 80  |  vs yesterday: -20% (-20)  |  vs 7d avg: 0% (avg 80)');
		expect(result.text).toContain('Signed-in Active Users (DAU): 25  |  vs yesterday: +25% (+5)  |  vs 7d avg: 0% (avg 25)');
		expect(result.text).toContain('Sign-ups: 4  |  vs yesterday: —  |  vs 7d avg: —');
		expect(result.text).toContain('Logins: 10  |  vs yesterday: 0%  |  vs 7d avg: -33% (avg 15)');
		expect(result.text).toContain('Owner/internal exclusion: excluded');
		expect(result.text).toContain('Store: firestore');
		expect(result.text).toContain('averaged over 2 available prior days');

		expect(result.html).toContain('+20% (+20)');
		expect(result.html).toContain('-20% (-20)');
		expect(result.html).toContain('+50% (avg 80)');
		expect(result.html).toContain('firestore');
		expect(result.html).toContain('excluded');
	});

	it('ranks Top 10 viewed tickers descending with alphabetical tie-break and truncates past 10', () => {
		const symbols: Record<string, number> = {
			AAPL: 50,
			NVDA: 80,
			MSFT: 50,
			TSLA: 30,
			AMZN: 25,
			META: 20,
			GOOGL: 18,
			AMD: 15,
			SPY: 12,
			QQQ: 10,
			PLTR: 5,
			NFLX: 1
		};

		const result = formatDailyMetricsDigest({
			date: '2026-05-10',
			doc: makeDoc('2026-05-10', { symbols }),
			meta: { durable: true, ownerExcluded: true }
		});

		expect(result.summary.topTickers).toEqual([
			{ symbol: 'NVDA', count: 80 },
			{ symbol: 'AAPL', count: 50 },
			{ symbol: 'MSFT', count: 50 },
			{ symbol: 'TSLA', count: 30 },
			{ symbol: 'AMZN', count: 25 },
			{ symbol: 'META', count: 20 },
			{ symbol: 'GOOGL', count: 18 },
			{ symbol: 'AMD', count: 15 },
			{ symbol: 'SPY', count: 12 },
			{ symbol: 'QQQ', count: 10 }
		]);

		expect(result.text).toContain('1. NVDA — 80');
		expect(result.text).toContain('2. AAPL — 50');
		expect(result.text).toContain('3. MSFT — 50');
		expect(result.text).not.toContain('PLTR');
		expect(result.html).toContain('NVDA');
		expect(result.html).not.toContain('PLTR');
	});

	it('renders every single client and server metric event in both plain text and HTML', () => {
		const allEvents: MetricEvent[] = [...CLIENT_METRIC_EVENTS, ...SERVER_METRIC_EVENTS];
		const base = formatDailyMetricsDigest({
			date: '2026-05-10',
			doc: makeDoc('2026-05-10'),
			meta: { durable: true, ownerExcluded: true }
		});

		for (const event of allEvents) {
			const withEvent = formatDailyMetricsDigest({
				date: '2026-05-10',
				doc: makeDoc('2026-05-10', { counts: { [event]: 777 } }),
				meta: { durable: true, ownerExcluded: true }
			});

			expect(withEvent.text, `plain text missing event ${event}`).not.toBe(base.text);
			expect(withEvent.html, `HTML missing event ${event}`).not.toBe(base.html);
			expect(withEvent.text, `plain text missing count for ${event}`).toContain('777');
			expect(withEvent.html, `HTML missing count for ${event}`).toContain('777');
		}
	});

	it('escapes HTML special characters in interpolated values', () => {
		const result = formatDailyMetricsDigest({
			date: '2026-05-10',
			doc: makeDoc('2026-05-10', {
				symbols: { '<script>alert(1)</script>': 9 }
			}),
			meta: { durable: false, ownerExcluded: false }
		});

		expect(result.html).not.toContain('<script>alert(1)</script>');
		expect(result.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
	});
});
