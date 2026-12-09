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
	sessionFromCalendar,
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
