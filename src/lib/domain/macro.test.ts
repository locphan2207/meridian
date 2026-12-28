import { describe, expect, it } from 'vitest';
import { monthDay } from './format';
import {
	curveSpread,
	feedDateFor,
	feedStamp,
	groupReleases,
	releaseTime,
	isSession,
	macroDayNumbers,
	macroMonthShort,
	macroRange,
	macroSentence,
	marketHolidays,
	latestRound,
	macroSources,
	meetingDetail,
	releaseMark,
	releaseSurprise,
	nextMeeting,
	offeredYears,
	openingYear,
	scheduleYears,
	sessionsUntil,
	statusOf,
	tierOf,
	type CurvePoint,
	type FomcMeeting
} from './macro';

/*
 * The 2026 schedule, exactly as the Federal Reserve publishes it. Used as the
 * fixture throughout because the whole point of this module is that these dates
 * come from the Fed and not from the release feed, which disagrees.
 */
const MEETINGS: FomcMeeting[] = [
	{ start: '2026-01-27', end: '2026-01-28', projections: false },
	{ start: '2026-03-17', end: '2026-03-18', projections: true },
	{ start: '2026-04-28', end: '2026-04-29', projections: false },
	{ start: '2026-06-16', end: '2026-06-17', projections: true },
	{ start: '2026-07-28', end: '2026-07-29', projections: false },
	{ start: '2026-09-15', end: '2026-09-16', projections: true },
	{ start: '2026-10-27', end: '2026-10-28', projections: false },
	{ start: '2026-12-08', end: '2026-12-09', projections: true }
];

describe('marketHolidays', () => {
	it('carries the ten days the exchange is shut', () => {
		expect(marketHolidays(2026).size).toBe(10);
	});

	it('places the moveable feasts', () => {
		const h = marketHolidays(2026);
		expect(h.has('2026-01-19')).toBe(true); // MLK, 3rd Monday
		expect(h.has('2026-02-16')).toBe(true); // Washington's Birthday
		expect(h.has('2026-04-03')).toBe(true); // Good Friday — Easter is the 5th
		expect(h.has('2026-05-25')).toBe(true); // Memorial Day, last Monday
		expect(h.has('2026-09-07')).toBe(true); // Labor Day, 1st Monday
		expect(h.has('2026-11-26')).toBe(true); // Thanksgiving, 4th Thursday
	});

	it('shifts a Sunday holiday forward and a Saturday one back', () => {
		// 4 July 2026 is a Saturday, so the exchange shuts on the Friday.
		expect(marketHolidays(2026).has('2026-07-03')).toBe(true);
		expect(marketHolidays(2026).has('2026-07-04')).toBe(false);
		// 25 December 2027 is a Saturday; 2027-12-24 is the observed day.
		expect(marketHolidays(2027).has('2027-12-24')).toBe(true);
	});

	it('takes no holiday at all when New Year falls on a Saturday', () => {
		// 1 January 2028 is a Saturday. The NYSE trades 31 December and does not
		// shut — unlike every other fixed holiday, which shifts back a day.
		expect(marketHolidays(2028).has('2027-12-31')).toBe(false);
		expect(marketHolidays(2028).has('2028-01-01')).toBe(false);
	});
});

describe('isSession', () => {
	it('excludes weekends and holidays, includes ordinary weekdays', () => {
		expect(isSession('2026-08-28')).toBe(true); // Friday
		expect(isSession('2026-08-29')).toBe(false); // Saturday
		expect(isSession('2026-09-07')).toBe(false); // Labor Day
		expect(isSession('2026-09-08')).toBe(true);
	});
});

describe('sessionsUntil', () => {
	it('counts the target day and skips the holiday in between', () => {
		// 29 Aug (Sat) to 16 Sep: Aug 31, Sep 1-4, Sep 8-11, Sep 14-16.
		// Labor Day (Sep 7) is not a session.
		expect(sessionsUntil('2026-08-29', '2026-09-16')).toBe(12);
	});

	it('is zero for today and for anything past', () => {
		expect(sessionsUntil('2026-09-16', '2026-09-16')).toBe(0);
		expect(sessionsUntil('2026-09-16', '2026-07-29')).toBe(0);
	});

	it('is one for the next session', () => {
		expect(sessionsUntil('2026-08-27', '2026-08-28')).toBe(1);
	});
});

describe('nextMeeting and statusOf', () => {
	it('takes the first meeting whose decision day has not passed', () => {
		expect(nextMeeting(MEETINGS, '2026-08-29')?.end).toBe('2026-09-16');
	});

	it('still calls a meeting next on its own decision day', () => {
		expect(nextMeeting(MEETINGS, '2026-09-16')?.end).toBe('2026-09-16');
		expect(statusOf(MEETINGS[5], '2026-09-16', MEETINGS)).toBe('next');
	});

	it('marks the ones behind and ahead of it', () => {
		expect(statusOf(MEETINGS[4], '2026-08-29', MEETINGS)).toBe('past');
		expect(statusOf(MEETINGS[5], '2026-08-29', MEETINGS)).toBe('next');
		expect(statusOf(MEETINGS[6], '2026-08-29', MEETINGS)).toBe('scheduled');
	});

	it('has no next meeting once the calendar runs out', () => {
		expect(nextMeeting(MEETINGS, '2027-01-01')).toBeUndefined();
	});

	it('lists the years covered', () => {
		expect(scheduleYears(MEETINGS)).toEqual([2026]);
	});
});

/*
 * The year end, as the Board's page stood on 10 December 2026: 2026's last
 * decision the 9th, 2027's first two meetings published. Parsed from the
 * recorded page in `server/sources/fed.test.ts`; these are its dates.
 */
const YEAR_END: FomcMeeting[] = [
	...MEETINGS,
	{ start: '2027-01-26', end: '2027-01-27', projections: false },
	{ start: '2027-03-16', end: '2027-03-17', projections: false }
];

describe('across the year boundary', () => {
	it('marks January next once December has decided', () => {
		expect(nextMeeting(YEAR_END, '2026-12-10')?.end).toBe('2027-01-27');
		const next = YEAR_END.filter((m) => statusOf(m, '2026-12-10', YEAR_END) === 'next');
		expect(next.map((m) => m.end)).toEqual(['2027-01-27']);
	});

	it('opens on the next meeting’s year, not today’s', () => {
		expect(openingYear(YEAR_END, '2026-12-10')).toBe(2027);
		expect(openingYear(YEAR_END, '2026-12-09')).toBe(2026);
		expect(openingYear(YEAR_END, '2026-08-29')).toBe(2026);
	});

	it('offers the year just finished beside the next', () => {
		expect(offeredYears(YEAR_END, '2026-12-10')).toEqual([2026, 2027]);
		expect(offeredYears(YEAR_END, '2027-01-04')).toEqual([2027]);
	});

	it('opens on December’s year for a meeting that decides in January', () => {
		const wrap: FomcMeeting[] = [{ start: '2026-12-31', end: '2027-01-01', projections: false }];
		expect(openingYear(wrap, '2027-01-01')).toBe(2026);
		expect(offeredYears(wrap, '2027-01-01')).toEqual([2026]);
	});

	it('opens on the latest year when nothing is ahead, and on nothing when nothing is published', () => {
		expect(nextMeeting(MEETINGS, '2026-12-10')).toBeUndefined();
		expect(openingYear(MEETINGS, '2026-12-10')).toBe(2026);
		expect(offeredYears(MEETINGS, '2026-12-10')).toEqual([2026]);
		expect(openingYear([], '2026-12-10')).toBeUndefined();
		expect(offeredYears([], '2026-12-10')).toEqual([]);
	});
});

describe('latestRound', () => {
	it('is the last projections meeting behind an unmarked next one', () => {
		// 21 October: October's meeting is next and carries no projections.
		expect(nextMeeting(MEETINGS, '2026-10-21')?.projections).toBe(false);
		expect(latestRound(MEETINGS, '2026-10-21')?.end).toBe('2026-09-16');
	});

	it('skips the unmarked meetings in between', () => {
		expect(latestRound(MEETINGS, '2026-08-01')?.end).toBe('2026-06-17');
	});

	it('leaves a round to the next meeting on its own decision day', () => {
		expect(latestRound(MEETINGS, '2026-09-16')?.end).toBe('2026-06-17');
		expect(latestRound(MEETINGS, '2026-09-17')?.end).toBe('2026-09-16');
	});

	it('is absent before the first marked meeting', () => {
		expect(latestRound(MEETINGS, '2026-02-01')).toBeUndefined();
	});
});

describe('tierOf', () => {
	it('puts the Committee in its own tier', () => {
		expect(tierOf('Fed Interest Rate Decision')).toBe('fed');
		expect(tierOf('Interest Rate Projection - 1st Yr')).toBe('fed');
		expect(tierOf('Fed Waller Speaks')).toBe('fed');
		expect(tierOf('Fed Vice Chair for Supervision Barr Speaks')).toBe('fed');
	});

	it('promotes the prints a desk clears its morning for', () => {
		expect(tierOf('Core CPI')).toBe('headline');
		expect(tierOf('Nonfarm Payrolls')).toBe('headline');
		expect(tierOf('ISM Manufacturing PMI')).toBe('headline');
		expect(tierOf('JOLTS Job Openings')).toBe('headline');
		expect(tierOf('Initial Jobless Claims')).toBe('headline');
	});

	it('demotes the plumbing', () => {
		expect(tierOf('3-Month Bill Auction')).toBe('routine');
		expect(tierOf('Redbook')).toBe('routine');
		expect(tierOf('API Weekly Crude Oil Stock')).toBe('routine');
		expect(tierOf('Natural Gas Storage')).toBe('routine');
		expect(tierOf('MBA Mortgage Applications')).toBe('routine');
		expect(tierOf('TIC Net Long-Term Transactions')).toBe('routine');
		expect(tierOf('CPI Index, n.s.a.')).toBe('routine');
	});

	it('leaves everything else in the middle', () => {
		expect(tierOf('Dallas Fed Services Revenues')).toBe('secondary');
		expect(tierOf('NAHB Housing Market Index')).toBe('secondary');
		expect(tierOf('')).toBe('routine');
	});
});

describe('releaseMark', () => {
	it('marks a release that prints a figure', () => {
		expect(releaseMark('Core PPI')).toBe('figures');
		expect(releaseMark('Nonfarm Payrolls')).toBe('figures');
		expect(releaseMark('Fed Interest Rate Decision')).toBe('figures');
		expect(releaseMark('Interest Rate Projection - 1st Yr')).toBe('figures');
	});

	it('marks the Committee speaking as a speech, whatever its form', () => {
		expect(releaseMark('Fed Collins Speaks')).toBe('speech');
		expect(releaseMark('Fed Vice Chair for Supervision Barr Speaks')).toBe('speech');
		expect(releaseMark('FOMC Press Conference')).toBe('speech');
		expect(releaseMark('FOMC Meeting Minutes')).toBe('speech');
		expect(releaseMark('FOMC Statement')).toBe('speech');
	});

	it('keeps the rows behind "All" quiet', () => {
		expect(releaseMark('NAHB Housing Market Index')).toBe('quiet');
		expect(releaseMark('3-Month Bill Auction')).toBe('quiet');
		expect(releaseMark('')).toBe('quiet');
	});
});

describe('macroSources', () => {
	it('names the four sources as one line, the first part capitalised', () => {
		expect(
			macroSources([])
				.map((s) => s.words)
				.join(' · ')
		).toBe(
			'Schedule from federalreserve.gov · rates from the New York Fed · releases from Nasdaq · curve from the Treasury'
		);
		expect(macroSources([]).every((s) => s.ok)).toBe(true);
	});

	it('names a failed source rather than hiding it', () => {
		const out = macroSources(['nyfed/rates', 'fed/fomc-calendar']);
		expect(out.map((s) => s.ok)).toEqual([false, false, true, true]);
		expect(out[0].words).toBe('Schedule unavailable (federalreserve.gov)');
		expect(out[1].words).toBe('rates unavailable (the New York Fed)');
	});
});

describe('groupReleases', () => {
	// 13 November 2026, as `economicEventsOn` handed it over: the feed's order.
	const ppiDay = [
		{ date: '2026-11-13', time: '08:30', eventName: 'Core PPI', actual: '0.3%', consensus: '0.3%', previous: '0.8%' },
		{ date: '2026-11-13', time: '08:30', eventName: 'Core PPI', actual: '5.0%', consensus: '5.0%', previous: '5.0%' },
		{ date: '2026-11-13', time: '08:30', eventName: 'PPI', actual: '0.3%', consensus: '0.4%', previous: '1.4%' },
		{ date: '2026-11-13', time: '08:30', eventName: 'PPI', actual: '6.5%', consensus: '6.6%', previous: '6.3%' },
		{ date: '2026-11-13', time: '08:30', eventName: 'PPI ex. Food/Energy/Transport', actual: '0.5%', previous: '0.5%' },
		{ date: '2026-11-13', time: '08:30', eventName: 'PPI ex. Food/Energy/Transport', actual: '4.9%', previous: '5.0%' },
		{ date: '2026-11-13', time: '09:10', eventName: 'Fed Collins Speaks' }
	];

	it('makes one row of a name the feed listed twice at one time, readings in the feed order', () => {
		const groups = groupReleases(ppiDay);
		expect(groups.map((g) => g.eventName)).toEqual([
			'Core PPI',
			'PPI',
			'PPI ex. Food/Energy/Transport',
			'Fed Collins Speaks'
		]);
		expect(groups[0].readings).toEqual([
			{ actual: '0.3%', consensus: '0.3%', previous: '0.8%' },
			{ actual: '5.0%', consensus: '5.0%', previous: '5.0%' }
		]);
		// Absent stays absent: no consensus is not an empty string or a zero.
		expect(groups[2].readings[1]).toEqual({ actual: '4.9%', consensus: undefined, previous: '5.0%' });
		expect(groups[3].readings).toHaveLength(1);
	});

	it('names no period, because the feed names none', () => {
		const [core] = groupReleases(ppiDay);
		expect(Object.keys(core).sort()).toEqual(['date', 'eventName', 'readings', 'time']);
	});

	it('keeps the same name apart on another day or at another time', () => {
		const groups = groupReleases([
			{ date: '2026-11-13', time: '08:30', eventName: 'PPI', actual: '0.3%' },
			{ date: '2026-11-13', time: '10:00', eventName: 'PPI', actual: '6.5%' },
			{ date: '2026-12-11', time: '08:30', eventName: 'PPI', actual: '0.2%' }
		]);
		expect(groups).toHaveLength(3);
		expect(groups.every((g) => g.readings.length === 1)).toBe(true);
	});

	it('groups a pair the time order did not put side by side, where the first one stood', () => {
		const groups = groupReleases([
			{ date: '2026-11-17', time: '08:30', eventName: 'Retail Sales', previous: '6.29%' },
			{ date: '2026-11-17', time: '08:30', eventName: 'Retail Control', previous: '0.1%' },
			{ date: '2026-11-17', time: '08:30', eventName: 'Retail Sales', consensus: '0.0%', previous: '0.8%' }
		]);
		expect(groups.map((g) => g.eventName)).toEqual(['Retail Sales', 'Retail Control']);
		expect(groups[0].readings.map((r) => r.previous)).toEqual(['6.29%', '0.8%']);
	});

	it('keeps both readings when the feed printed the same figures twice', () => {
		const same = { date: '2026-11-13', time: '08:30', eventName: 'Core PPI', actual: '5.0%', consensus: '5.0%', previous: '5.0%' };
		const groups = groupReleases([same, { ...same }]);
		expect(groups).toHaveLength(1);
		expect(groups[0].readings).toEqual([
			{ actual: '5.0%', consensus: '5.0%', previous: '5.0%' },
			{ actual: '5.0%', consensus: '5.0%', previous: '5.0%' }
		]);
	});

	it('is empty for no rows', () => {
		expect(groupReleases([])).toEqual([]);
	});
});

describe('curveSpread', () => {
	const points: CurvePoint[] = [
		{ tenor: '2Y', months: 24, yield: 4.34 },
		{ tenor: '10Y', months: 120, yield: 4.73 }
	];

	it('returns basis points', () => {
		expect(curveSpread(points, '2Y', '10Y')).toBe(39);
	});

	it('is undefined when a leg is missing, never zero', () => {
		expect(curveSpread(points, '2Y', '30Y')).toBeUndefined();
	});
});

describe('macroSentence', () => {
	const base = { targetLow: 3.5, targetHigh: 3.75, today: '2026-08-29' };

	it('names the band, the count and whether projections come with it', () => {
		expect(macroSentence({ ...base, next: MEETINGS[5], sessions: 12 })).toBe(
			'The Committee holds at 3.50–3.75% — twelve sessions to the September decision, the next one that carries projections.'
		);
	});

	it('drops the projections clause on a meeting without them', () => {
		expect(macroSentence({ ...base, next: MEETINGS[6], sessions: 40 })).toBe(
			'The Committee holds at 3.50–3.75% — 40 sessions to the October decision.'
		);
	});

	it('says today rather than zero sessions', () => {
		expect(macroSentence({ ...base, today: '2026-09-16', next: MEETINGS[5], sessions: 0 })).toBe(
			'The Committee holds at 3.50–3.75% — the September decision lands today, the next one that carries projections.'
		);
	});

	it('says less when the rates read failed', () => {
		expect(macroSentence({ today: '2026-08-29', next: MEETINGS[5], sessions: 12 })).toBe(
			'The Committee’s target range is unavailable — twelve sessions to the September decision, the next one that carries projections.'
		);
	});

	it('says less when the calendar has run out', () => {
		expect(macroSentence(base)).toBe(
			'The Committee holds at 3.50–3.75%, and no further meeting is on the published calendar.'
		);
	});
});

describe('releaseTime', () => {
	it("reads the feed's New York stamp on the reader's clock", () => {
		// 08:30 on 6 November 2026 is EST, UTC−5.
		expect(releaseTime('2026-11-06', '08:30', 'America/New_York')).toEqual({ time: '08:30' });
		expect(releaseTime('2026-11-06', '08:30', 'America/Los_Angeles')).toEqual({ time: '05:30' });
		expect(releaseTime('2026-11-06', '08:30', 'Asia/Tokyo')).toEqual({ time: '22:30' });
		// In October, EDT: the same stamp is an hour earlier in UTC.
		expect(releaseTime('2026-10-15', '08:30', 'Asia/Tokyo')).toEqual({ time: '21:30' });
	});

	it("gives the reader's date when their clock is already on another day", () => {
		expect(releaseTime('2026-11-06', '10:00', 'Asia/Tokyo')).toEqual({ time: '00:00', date: '2026-11-07' });
		expect(releaseTime('2026-11-06', '00:30', 'America/Los_Angeles')).toEqual({
			time: '21:30',
			date: '2026-11-05'
		});
	});

	it('is absent for no stamp, and passes through one that is not a time', () => {
		expect(releaseTime('2026-11-06', '')).toBeUndefined();
		expect(releaseTime('2026-11-06', '  ')).toBeUndefined();
		expect(releaseTime('2026-11-06', '24H', 'Asia/Tokyo')).toEqual({ time: '24H' });
		expect(releaseTime('2026-11-06', '25:00', 'Asia/Tokyo')).toEqual({ time: '25:00' });
	});
});

describe('the release feed: the day before, on UTC−5', () => {
	it('asks for the day after the release day', () => {
		expect(feedDateFor('2026-11-10')).toBe('2026-11-11');
		expect(feedDateFor('2026-11-06')).toBe('2026-11-07');
		expect(feedDateFor('2026-12-31')).toBe('2027-01-01');
	});

	it("puts October's CPI on Tuesday 10 November, asked as the 11th", () => {
		expect(feedStamp('2026-11-11', '08:30')).toEqual({ date: '2026-11-10', time: '08:30' });
	});

	it("puts Friday's payrolls on Friday, asked as Saturday", () => {
		expect(feedStamp('2026-11-07', '08:30')).toEqual({ date: '2026-11-06', time: '08:30' });
	});

	it("reads the clock as UTC−5 in summer: an hour later on New York's", () => {
		// The Board's decision of Wednesday 28 October, 14:00 EDT.
		expect(feedStamp('2026-10-29', '13:00')).toEqual({ date: '2026-10-28', time: '14:00' });
		// GDP, Thursday 29 October, 08:30 EDT.
		expect(feedStamp('2026-10-30', '07:30')).toEqual({ date: '2026-10-29', time: '08:30' });
		// September's decision, the Board's 16th.
		expect(feedStamp('2026-09-17', '13:00')).toEqual({ date: '2026-09-16', time: '14:00' });
	});

	it('crosses the changeover on the day it happens', () => {
		// Sunday 1 November: EDT until 02:00, EST after.
		expect(feedStamp('2026-11-02', '00:30')).toEqual({ date: '2026-11-01', time: '01:30' });
		expect(feedStamp('2026-11-02', '08:30')).toEqual({ date: '2026-11-01', time: '08:30' });
	});

	it("moves a late summer row onto New York's next day", () => {
		expect(feedStamp('2026-10-29', '23:30')).toEqual({ date: '2026-10-29', time: '00:30' });
	});

	it("keeps a stamp that is not a time on the feed's day, as worded", () => {
		expect(feedStamp('2026-11-11', '24H')).toEqual({ date: '2026-11-10', time: '24H' });
		expect(feedStamp('2026-11-11', 'All Day')).toEqual({ date: '2026-11-10', time: 'All Day' });
		expect(feedStamp('2026-11-11', '')).toEqual({ date: '2026-11-10', time: '' });
		expect(feedStamp('2026-11-11', '25:00')).toEqual({ date: '2026-11-10', time: '25:00' });
	});
});

describe('macro day labels', () => {
	it('never zero-pads a day', () => {
		expect(monthDay('2026-04-09')).toBe('Apr 9');
		expect(macroMonthShort('2026-11-05')).toBe('Nov');
	});

	it('writes a meeting span with the month once', () => {
		expect(macroRange('2026-11-05', '2026-11-06')).toBe('Nov 5–6');
		expect(macroRange('2026-01-29', '2026-01-30')).toBe('Jan 29–30');
		expect(macroRange('2026-09-15', '2026-09-16')).toBe('Sep 15–16');
		expect(macroRange('2026-06-11', '2026-06-11')).toBe('Jun 11');
	});

	it('keeps both months over a month end', () => {
		expect(macroRange('2026-04-30', '2026-05-01')).toBe('Apr 30–May 1');
	});

	it('writes the day numbers beside a month column', () => {
		expect(macroDayNumbers('2026-11-05', '2026-11-06')).toBe('5–6');
		expect(macroDayNumbers('2026-06-11', '2026-06-11')).toBe('11');
		expect(macroDayNumbers('2026-01-29', '2026-01-30')).toBe('29–30');
	});

	it('answers empty for a malformed date rather than guessing', () => {
		expect(macroMonthShort('')).toBe('');
		expect(macroDayNumbers('2026-13-01', '2026-13-02')).toBe('');
		expect(macroRange('', '')).toBe('');
	});
});

describe('releaseSurprise', () => {
	it('reports percentage deltas in percentage points with Unicode minus', () => {
		expect(releaseSurprise('3.1%', '3.2%')).toEqual({
			label: '\u22120.1pp',
			delta: -0.1,
			kind: 'below'
		});
		expect(releaseSurprise('3.4%', '3.2%')).toEqual({
			label: '+0.2pp',
			delta: 0.2,
			kind: 'above'
		});
	});

	it('avoids floating-point noise and respects the finer decimal precision', () => {
		// 0.3 - 0.1 === 0.19999999999999998 in IEEE-754.
		expect(releaseSurprise('0.3%', '0.1%')).toEqual({
			label: '+0.2pp',
			delta: 0.2,
			kind: 'above'
		});
		expect(releaseSurprise('2.6%', '2.7%')).toEqual({
			label: '\u22120.1pp',
			delta: -0.1,
			kind: 'below'
		});
		expect(releaseSurprise('0.25%', '0.2%')).toEqual({
			label: '+0.05pp',
			delta: 0.05,
			kind: 'above'
		});
	});

	it('parses suffixed counts (K, M, B, T) and normalises suffix case', () => {
		expect(releaseSurprise('223K', '210K')).toEqual({
			label: '+13K',
			delta: 13,
			kind: 'above'
		});
		expect(releaseSurprise('7.80M', '7.74M')).toEqual({
			label: '+0.06M',
			delta: 0.06,
			kind: 'above'
		});
		expect(releaseSurprise('1.2B', '1.5B')).toEqual({
			label: '\u22120.3B',
			delta: -0.3,
			kind: 'below'
		});
		expect(releaseSurprise('2.10T', '2.00T')).toEqual({
			label: '+0.10T',
			delta: 0.1,
			kind: 'above'
		});
		expect(releaseSurprise('223k', '210k')).toEqual({
			label: '+13K',
			delta: 13,
			kind: 'above'
		});
	});

	it('parses currency prints with positive and negative signs', () => {
		expect(releaseSurprise('$1.25B', '$1.20B')).toEqual({
			label: '+$0.05B',
			delta: 0.05,
			kind: 'above'
		});
		expect(releaseSurprise('-$50.2B', '-$48.0B')).toEqual({
			label: '\u2212$2.2B',
			delta: -2.2,
			kind: 'below'
		});
		expect(releaseSurprise('$-1.20B', '$-1.25B')).toEqual({
			label: '+$0.05B',
			delta: 0.05,
			kind: 'above'
		});
		expect(releaseSurprise('\u2212$1.20B', '\u2212$1.25B')).toEqual({
			label: '+$0.05B',
			delta: 0.05,
			kind: 'above'
		});
	});

	it('parses plain index numbers and comma-grouped counts', () => {
		expect(releaseSurprise('52.4', '51.8')).toEqual({
			label: '+0.6',
			delta: 0.6,
			kind: 'above'
		});
		expect(releaseSurprise('70.1', '71.0')).toEqual({
			label: '\u22120.9',
			delta: -0.9,
			kind: 'below'
		});
		expect(releaseSurprise('2,450', '1,200')).toEqual({
			label: '+1,250',
			delta: 1250,
			kind: 'above'
		});
	});

	it('handles negative readings and zero crossings cleanly', () => {
		expect(releaseSurprise('-0.4%', '-0.1%')).toEqual({
			label: '\u22120.3pp',
			delta: -0.3,
			kind: 'below'
		});
		expect(releaseSurprise('-0.1%', '-0.4%')).toEqual({
			label: '+0.3pp',
			delta: 0.3,
			kind: 'above'
		});
		expect(releaseSurprise('0.1%', '-0.2%')).toEqual({
			label: '+0.3pp',
			delta: 0.3,
			kind: 'above'
		});
		expect(releaseSurprise('-0.2%', '0.1%')).toEqual({
			label: '\u22120.3pp',
			delta: -0.3,
			kind: 'below'
		});
	});

	it('marks exact matches as In line with zero delta', () => {
		expect(releaseSurprise('0.2%', '0.2%')).toEqual({
			label: 'In line',
			delta: 0,
			kind: 'inline'
		});
		expect(releaseSurprise('0.20%', '0.2%')).toEqual({
			label: 'In line',
			delta: 0,
			kind: 'inline'
		});
		expect(releaseSurprise('210K', '210K')).toEqual({
			label: 'In line',
			delta: 0,
			kind: 'inline'
		});
		expect(releaseSurprise('-0.0%', '0.0%')).toEqual({
			label: 'In line',
			delta: 0,
			kind: 'inline'
		});
	});

	it('returns undefined when either reading is absent or empty', () => {
		expect(releaseSurprise(undefined, '0.2%')).toBeUndefined();
		expect(releaseSurprise('0.2%', undefined)).toBeUndefined();
		expect(releaseSurprise(undefined, undefined)).toBeUndefined();
		expect(releaseSurprise('', '0.2%')).toBeUndefined();
		expect(releaseSurprise('   ', '0.2%')).toBeUndefined();
		expect(releaseSurprise('—', '0.2%')).toBeUndefined();
		expect(releaseSurprise('0.2%', 'N/A')).toBeUndefined();
	});

	it('returns undefined when units or currency mismatch rather than guessing', () => {
		expect(releaseSurprise('3.1%', '210K')).toBeUndefined();
		expect(releaseSurprise('210K', '0.2M')).toBeUndefined();
		expect(releaseSurprise('$1.25B', '1.25B')).toBeUndefined();
		expect(releaseSurprise('3.1%', '3.1')).toBeUndefined();
	});

	it('returns undefined for unparseable or malformed strings', () => {
		expect(releaseSurprise('3.1% YoY', '3.0% YoY')).toBeUndefined();
		expect(releaseSurprise('$3.1%', '$3.0%')).toBeUndefined();
		expect(releaseSurprise('--5', '5')).toBeUndefined();
		expect(releaseSurprise('+$ -5', '$5')).toBeUndefined();
		expect(releaseSurprise('TBD', '50.0')).toBeUndefined();
	});
});

describe('meetingDetail', () => {
	it('uses a single Rate decision phrase for the next meeting without repeating decision', () => {
		expect(meetingDetail({ start: '2027-01-26', end: '2027-01-27', projections: false }, 'next')).toBe(
			'Rate decision Jan 27'
		);
		expect(meetingDetail({ start: '2027-03-16', end: '2027-03-17', projections: true }, 'next')).toBe(
			'Rate decision Mar 17 · projections and press conference'
		);
	});

	it('prefers the Board note when present and labels projections for other rows', () => {
		expect(
			meetingDetail({ start: '2026-01-27', end: '2026-01-28', projections: false, note: 'notation vote' }, 'next')
		).toBe('notation vote');
		expect(meetingDetail({ start: '2026-03-17', end: '2026-03-18', projections: true }, 'scheduled')).toBe(
			'Projections'
		);
		expect(meetingDetail({ start: '2026-04-28', end: '2026-04-29', projections: false }, 'scheduled')).toBe('');
		expect(meetingDetail({ start: '2026-01-27', end: '2026-01-28', projections: false }, 'past')).toBe('');
	});
});
