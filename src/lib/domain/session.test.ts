import { describe, expect, it } from 'vitest';

import {
	closeBasis,
	closeTag,
	isExtended,
	isRegularSession,
	moveBasis,
	prevailing,
	sessionDay,
	sessionOf,
	calendarWall,
	sessionAt,
	sessionFromCalendar,
	sessionNow,
	sessionTag,
	sessionWord
} from './session';

describe('sessionOf', () => {
	it("reads the batch quote's words", () => {
		expect(sessionOf('Pre Market')).toBe('pre');
		expect(sessionOf('After Hours')).toBe('post');
		expect(sessionOf('Market Open')).toBe('regular');
		expect(sessionOf('Market Closed')).toBe('closed');
	});

	it("reads the per-symbol quote's words", () => {
		expect(sessionOf('Pre-Market')).toBe('pre');
		expect(sessionOf('Open')).toBe('regular');
		expect(sessionOf('Closed')).toBe('closed');
	});

	it('leaves a word it does not know unknown rather than guessing', () => {
		expect(sessionOf('Halted')).toBeUndefined();
		expect(sessionOf('')).toBeUndefined();
		expect(sessionOf(undefined)).toBeUndefined();
	});
});

describe('isExtended', () => {
	it('is the two sessions whose moves run from the last close', () => {
		expect(isExtended('pre')).toBe(true);
		expect(isExtended('post')).toBe(true);
		expect(isExtended('regular')).toBe(false);
		expect(isExtended('closed')).toBe(false);
		expect(isExtended(undefined)).toBe(false);
	});
});

describe('prevailing', () => {
	it('takes what most rows say, so a batch either side of the open does not flip the caption', () => {
		expect(prevailing(['pre', 'regular', 'regular', undefined, 'regular'])).toBe('regular');
	});

	it('is nothing when no row knows', () => {
		expect(prevailing([undefined, undefined])).toBeUndefined();
		expect(prevailing([])).toBeUndefined();
	});
});

describe('sessionTag and moveBasis', () => {
	it('say nothing new during the session', () => {
		expect(sessionTag('regular')).toBeUndefined();
		expect(moveBasis('regular')).toBe("today's move");
	});

	it('fall back to the day when the session is unknown, as the caption read before', () => {
		expect(sessionTag(undefined)).toBeUndefined();
		expect(moveBasis(undefined)).toBe("today's move");
	});

	it('name an extended session and say the flat tiles have not traded', () => {
		expect(sessionTag('pre')).toBe('Pre-market');
		expect(sessionTag('post')).toBe('After hours');
		expect(moveBasis('pre')).toBe('the move since the last close, flat where nothing has traded since');
		expect(moveBasis('post')).toBe(moveBasis('pre'));
	});

	it("call a closed market's moves the last session's", () => {
		expect(sessionTag('closed')).toBe('Market closed');
		expect(moveBasis('closed')).toBe("the last session's move");
	});
});

describe('the map: closeTag, closeBasis and sessionDay', () => {
	it('names the day of a session from its date alone', () => {
		expect(sessionDay('2026-10-20')).toBe('Tue Oct 20');
		expect(sessionDay('2026-10-16')).toBe('Fri Oct 16');
		expect(sessionDay('not a date')).toBeUndefined();
	});

	it('adds nothing during the session, when the colours are today', () => {
		expect(closeTag('regular', undefined)).toBeUndefined();
		expect(closeBasis('regular', undefined)).toBe("today's move");
	});

	it('names the completed session outside it, whatever the clock says', () => {
		for (const session of ['pre', 'post', 'closed'] as const) {
			expect(closeTag(session, '2026-10-20')).toBe('Tue Oct 20 close');
			expect(closeBasis(session, '2026-10-20')).toBe("the Tue Oct 20 session's move");
		}
	});

	it('still says it is a close when the session could not be dated', () => {
		expect(closeTag('post', undefined)).toBe('Last close');
		expect(closeBasis('post', undefined)).toBe("the last session's move");
	});
});

describe('sessionWord', () => {
	it('keeps the exchange\'s own word where it is one we know', () => {
		expect(sessionWord('Open', 'regular')).toBe('Open');
		expect(sessionWord('After-Hours', 'post')).toBe('After-Hours');
		expect(sessionWord('Pre Market', 'pre')).toBe('Pre Market');
	});

	it('gives the short word for a long one that names no session', () => {
		expect(sessionWord('U.S. Trading Session', 'regular')).toBe('Open');
		expect(sessionWord('Global Trading Session', 'post')).toBe('After Hours');
		expect(sessionWord('Global Trading Session', 'pre')).toBe('Pre Market');
		expect(sessionWord('Global Trading Session', 'closed')).toBe('Closed');
	});

	it('prints a short word that claims no session when none is known', () => {
		expect(sessionWord('Global Trading Session', undefined)).toBe('Market');
		expect(sessionWord('Some Brand New Long Phrase', undefined)).toBe('Market');
		expect(sessionWord('Halted', undefined)).toBe('Halted');
		expect(sessionWord('', undefined)).toBe('');
		expect(sessionWord('U.S. Trading Session', undefined)).toBe('Open');
		expect(sessionWord(undefined, undefined)).toBe('');
	});
});

describe('the per-symbol quote\'s new words (8 December 2026)', () => {
	it('reads "U.S. Trading Session" as the regular session', () => {
		expect(sessionOf('U.S. Trading Session')).toBe('regular');
		expect(sessionOf('US Trading Session')).toBe('regular');
	});

	it('leaves "Global Trading Session" unknown, as it names no session', () => {
		expect(sessionOf('Global Trading Session')).toBeUndefined();
	});

	it('isRegularSession follows the tape\'s session, then the word', () => {
		expect(isRegularSession('U.S. Trading Session', 'regular')).toBe(true);
		expect(isRegularSession('U.S. Trading Session', undefined)).toBe(true);
		expect(isRegularSession('Global Trading Session', 'post')).toBe(false);
		expect(isRegularSession('Global Trading Session', undefined)).toBe(false);
		expect(isRegularSession('Open', undefined)).toBe(true);
	});
});

describe('sessionFromCalendar', () => {
	it("reads the calendar's indicator, in the batch quote's words", () => {
		expect(sessionFromCalendar({ indicator: 'Pre Market' })).toBe('pre');
		expect(sessionFromCalendar({ indicator: 'After Hours', isBusinessDay: true })).toBe('post');
		expect(sessionFromCalendar({ indicator: 'Market Closed' })).toBe('closed');
	});

	it('is closed on a day the calendar says is not a business day', () => {
		expect(sessionFromCalendar({ isBusinessDay: false })).toBe('closed');
		expect(sessionFromCalendar({ indicator: 'Global Trading Session', isBusinessDay: false })).toBe('closed');
	});

	it('is nothing when the calendar names no session and the day is a business day', () => {
		expect(sessionFromCalendar({ indicator: 'Global Trading Session', isBusinessDay: true })).toBeUndefined();
		expect(sessionFromCalendar({})).toBeUndefined();
		expect(sessionFromCalendar(null)).toBeUndefined();
	});
});

/** Wednesday 9 December 2026's calendar, as `/market-info` answered it. */
const DEC9 = {
	indicator: 'Market Open',
	isBusinessDay: true,
	preOpen: 'Dec 9, 2026 04:00 AM ET',
	open: '2026-12-09T09:30:00',
	closeRaw: '2026-12-09T16:00:00',
	afterClose: '2026-12-09T20:00:00'
};
const at = (date: string, hh: number, mm = 0) => ({ date, minutes: hh * 60 + mm });

describe('calendarWall', () => {
	it("reads both of the calendar's spellings as Eastern wall clock", () => {
		expect(calendarWall('2026-12-09T09:30:00')).toBe('2026-12-09T09:30');
		expect(calendarWall('Dec 9, 2026 04:00 AM ET')).toBe('2026-12-09T04:00');
		expect(calendarWall('Dec 8, 2026 09:00 PM ET')).toBe('2026-12-08T21:00');
		expect(calendarWall('Dec 9, 2026 12:00 AM ET')).toBe('2026-12-09T00:00');
		expect(calendarWall('Dec 9, 2026 12:30 PM ET')).toBe('2026-12-09T12:30');
		expect(calendarWall('soon')).toBeUndefined();
		expect(calendarWall(undefined)).toBeUndefined();
	});
});

describe('sessionAt', () => {
	it("puts the moment in the calendar's stated hours, whatever its held indicator says", () => {
		// 09:12 New York, 14:12 UTC: the morning the top bar said "After Hours".
		expect(sessionAt({ ...DEC9, indicator: 'Market Closed' }, at('2026-12-09', 9, 12))).toBe('pre');
		expect(sessionAt({ ...DEC9, indicator: 'Pre Market' }, at('2026-12-09', 9, 31))).toBe('regular');
		expect(sessionAt(DEC9, at('2026-12-09', 15, 59))).toBe('regular');
		expect(sessionAt(DEC9, at('2026-12-09', 16, 0))).toBe('post');
		expect(sessionAt(DEC9, at('2026-12-09', 19, 59))).toBe('post');
	});

	it('is closed overnight, before the pre-market and after the after-hours close', () => {
		expect(sessionAt(DEC9, at('2026-12-09', 20, 30))).toBe('closed');
		expect(sessionAt(DEC9, at('2026-12-09', 3, 59))).toBe('closed');
		// The evening before, once the calendar has rolled to the next day.
		expect(sessionAt(DEC9, at('2026-12-08', 22, 0))).toBe('closed');
	});

	it('follows an early close the calendar states', () => {
		const dayAfterThanksgiving = {
			isBusinessDay: true,
			preOpen: 'Nov 27, 2026 04:00 AM ET',
			open: '2026-11-27T09:30:00',
			closeRaw: '2026-11-27T13:00:00',
			afterClose: '2026-11-27T17:00:00'
		};
		expect(sessionAt(dayAfterThanksgiving, at('2026-11-27', 12, 59))).toBe('regular');
		expect(sessionAt(dayAfterThanksgiving, at('2026-11-27', 13, 0))).toBe('post');
		expect(sessionAt(dayAfterThanksgiving, at('2026-11-27', 17, 30))).toBe('closed');
	});

	it('is closed on a weekend or a holiday, whatever hours it carries', () => {
		// Saturday 12 December, the calendar stating Monday's hours.
		const monday = {
			isBusinessDay: false,
			preOpen: 'Dec 14, 2026 04:00 AM ET',
			open: '2026-12-14T09:30:00',
			closeRaw: '2026-12-14T16:00:00',
			afterClose: '2026-12-14T20:00:00'
		};
		expect(sessionAt(monday, at('2026-12-12', 11, 0))).toBe('closed');
		// Christmas Day, a Friday.
		expect(sessionAt({ isBusinessDay: false, indicator: 'Market Closed' }, at('2026-12-25', 10, 0))).toBe('closed');
	});

	it("leaves hours that cannot place the moment to the indicator", () => {
		// Yesterday's hours read on Thursday morning: they say nothing about now.
		expect(sessionAt({ ...DEC9, indicator: 'Pre Market' }, at('2026-12-10', 8, 0))).toBe('pre');
		expect(sessionAt({ ...DEC9, indicator: 'Global Trading Session' }, at('2026-12-10', 8, 0))).toBeUndefined();
		// No hours at all: the indicator alone, as before.
		expect(sessionAt({ indicator: 'After Hours' }, at('2026-12-09', 17, 0))).toBe('post');
		expect(sessionAt(null, at('2026-12-09', 17, 0))).toBeUndefined();
	});
});

describe('sessionNow', () => {
	it("is the calendar's session, not the session the store's rows were read in", () => {
		// Pre-market with the store resting on last night's `post` capture.
		expect(sessionNow('pre', 'post')).toBe('pre');
		expect(sessionNow('closed', 'post')).toBe('closed');
		expect(sessionNow('regular', 'regular')).toBe('regular');
		expect(sessionNow('post', 'regular')).toBe('post');
	});

	it("believes the store's `regular` alone without a calendar, since only then is it sweeping", () => {
		expect(sessionNow(undefined, 'regular')).toBe('regular');
		expect(sessionNow(undefined, 'post')).toBeUndefined();
		expect(sessionNow(undefined, 'closed')).toBeUndefined();
		expect(sessionNow(undefined, undefined)).toBeUndefined();
	});

	it('gives the top bar the word for the session now', () => {
		// Live, 14:12 UTC 9 December: SPY's quote said "Global Trading Session",
		// the store's rows `post`, the calendar's hours `pre`.
		expect(sessionWord('Global Trading Session', sessionNow('pre', 'post'))).toBe('Pre Market');
		expect(sessionWord('U.S. Trading Session', sessionNow('regular', 'regular'))).toBe('Open');
		expect(sessionWord('Global Trading Session', sessionNow('post', 'regular'))).toBe('After Hours');
		expect(sessionWord('Global Trading Session', sessionNow('closed', 'post'))).toBe('Closed');
		// A held quote word naming a session that is over gives way.
		expect(sessionWord('After Hours', 'pre')).toBe('Pre Market');
	});
});

/**
 * Thursday 10 December 2026's calendar in the 20:00–21:00 pause, and the one it
 * rolled to at 21:00, as `/market-info` answered them (20:30 and 21:40 ET, and
 * read again at 01:38 ET: the same but for the indicator, "POST_MID_GT"). Its
 * `preMidOpeningTime` is "Dec 10, 2026 09:00 PM ET", `pmOpenRaw` the same.
 */
const DEC10_PAUSE = {
	indicator: 'Market Closed',
	isBusinessDay: true,
	preOpen: 'Dec 10, 2026 04:00 AM ET',
	open: '2026-12-10T09:30:00',
	closeRaw: '2026-12-10T16:00:00',
	afterClose: '2026-12-10T20:00:00',
	nightOpen: '2026-12-09T21:00:00'
};
const DEC11_NIGHT = {
	indicator: 'PRE_MID_GT',
	isBusinessDay: true,
	preOpen: 'Dec 11, 2026 04:00 AM ET',
	open: '2026-12-11T09:30:00',
	closeRaw: '2026-12-11T16:00:00',
	afterClose: '2026-12-11T20:00:00',
	nightOpen: '2026-12-10T21:00:00'
};

describe('the Night Session (from 6 December 2026)', () => {
	it("reads the batch quote's and the calendar's night words, before and after midnight", () => {
		expect(sessionOf('PRE_MID_GT')).toBe('night');
		expect(sessionOf('POST_MID_GT')).toBe('night');
		expect(sessionOf('pre_mid_gt')).toBe('night');
		expect(sessionFromCalendar({ indicator: 'POST_MID_GT', isBusinessDay: true })).toBe('night');
	});

	it('leaves "Global Trading Session" unknown: the quote page says it in the pre-market too', () => {
		expect(sessionOf('Global Trading Session')).toBeUndefined();
	});

	it('is outside the session, measured from the last close, as after hours is', () => {
		expect(isExtended('night')).toBe(true);
		expect(isRegularSession('POST_MID_GT', undefined)).toBe(false);
		expect(sessionTag('night')).toBe('Overnight');
		expect(moveBasis('night')).toBe(moveBasis('post'));
		// The map's tag names the close its colours are, as at every hour outside the session.
		expect(closeTag('night', '2026-12-10')).toBe('Thu Dec 10 close');
	});

	it('gives the top bar a word as short as "After Hours", never the feed\'s own', () => {
		expect(sessionWord('Global Trading Session', 'night')).toBe('Overnight');
		expect(sessionWord('PRE_MID_GT', undefined)).toBe('Overnight');
		expect(sessionWord('POST_MID_GT', 'night')).toBe('Overnight');
		expect('Overnight'.length).toBeLessThanOrEqual('After Hours'.length);
	});

	it('is the pause, closed, from 20:00 to 21:00 on the calendar before it rolls (20:30 ET)', () => {
		expect(sessionAt(DEC10_PAUSE, at('2026-12-10', 20, 30))).toBe('closed');
		expect(sessionAt(DEC10_PAUSE, at('2026-12-10', 20, 59))).toBe('closed');
		// Held five minutes, the unrolled calendar still says closed a minute into
		// the night; it says nothing it does not state.
		expect(sessionAt(DEC10_PAUSE, at('2026-12-10', 21, 2))).toBe('closed');
	});

	it("is night from the rolled calendar's `pmOpenRaw` to its 04:00 pre-market (21:42, 01:30, 04:01 ET)", () => {
		expect(sessionAt(DEC11_NIGHT, at('2026-12-10', 21, 0))).toBe('night');
		expect(sessionAt(DEC11_NIGHT, at('2026-12-10', 21, 42))).toBe('night');
		expect(sessionAt({ ...DEC11_NIGHT, indicator: 'POST_MID_GT' }, at('2026-12-11', 1, 30))).toBe(
			'night'
		);
		expect(sessionAt({ ...DEC11_NIGHT, indicator: 'POST_MID_GT' }, at('2026-12-11', 3, 59))).toBe(
			'night'
		);
		// The held indicator still says night; the hours say the pre-market has opened.
		expect(sessionAt({ ...DEC11_NIGHT, indicator: 'POST_MID_GT' }, at('2026-12-11', 4, 1))).toBe(
			'pre'
		);
		expect(sessionAt(DEC11_NIGHT, at('2026-12-11', 9, 31))).toBe('regular');
	});

	it('takes the night from the calendar alone, never from a weekday rule', () => {
		// No `pmOpenRaw`: the evening before the pre-market is closed, as before.
		const { nightOpen: _, ...stated } = DEC11_NIGHT;
		expect(sessionAt({ ...stated, indicator: 'Market Closed' }, at('2026-12-10', 21, 42))).toBe(
			'closed'
		);
		// A night open that is not the evening before the pre-market is no night.
		expect(
			sessionAt({ ...DEC11_NIGHT, nightOpen: '2026-12-08T21:00:00' }, at('2026-12-10', 21, 42))
		).not.toBe('night');
		// The calendar's own statement of the night is read before `isBusinessDay`
		// (Sunday 21:00, inferred: design/overnight-session.md, B6).
		const sunday = {
			...DEC11_NIGHT,
			isBusinessDay: false,
			preOpen: 'Dec 14, 2026 04:00 AM ET',
			open: '2026-12-14T09:30:00',
			closeRaw: '2026-12-14T16:00:00',
			afterClose: '2026-12-14T20:00:00',
			nightOpen: '2026-12-13T21:00:00'
		};
		expect(sessionAt(sunday, at('2026-12-13', 21, 30))).toBe('night');
		expect(sessionAt(sunday, at('2026-12-13', 20, 30))).toBe('closed');
	});
});

