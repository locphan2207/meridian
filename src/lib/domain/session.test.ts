import { describe, expect, it } from 'vitest';

import { isExtended, moveBasis, prevailing, sessionOf, sessionTag } from './session';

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
