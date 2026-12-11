import { describe, expect, it } from 'vitest';
import { clockSession, dayMove } from './dayMove';
import { extendedMove } from './extendedBasis';

/**
 * INTC on Saturday 31 October 2026. Friday's session closed at 65.76, down
 * 26.31 from Thursday's 92.07 (−28.58%); the last after-hours trade was 64.89
 * on a delayed quote and 64.88 on Nasdaq's extended-trading row.
 */
const INTC_DELAYED = { px: 64.89, prevClose: 65.76 };
const INTC_CLOSE = { date: '2026-10-30', px: 65.76, change: -26.31, pct: -28.58 };
const SATURDAY = new Date('2026-10-31T06:57:00Z');

describe('dayMove', () => {
	it("INTC on Saturday: Friday's close and Friday's move, not the after-hours trade", () => {
		expect(dayMove('closed', INTC_DELAYED, INTC_CLOSE)).toEqual({
			px: 65.76,
			pct: -28.58,
			prevClose: 92.07,
			closed: true
		});
	});

	it('the after-hours line beside it is measured from that same close', () => {
		expect(extendedMove('post', 64.88, { date: INTC_CLOSE.date, px: INTC_CLOSE.px }, SATURDAY)).toEqual({
			change: -0.88,
			pct: -1.34
		});
	});

	it('after hours and before the open lock the same way', () => {
		expect(dayMove('post', INTC_DELAYED, INTC_CLOSE).px).toBe(65.76);
		expect(dayMove('pre', { px: 66.1, prevClose: 65.76 }, INTC_CLOSE)).toMatchObject({
			px: 65.76,
			pct: -28.58,
			prevClose: 92.07
		});
	});

	it('mid-session it is the live quote against the previous close', () => {
		const m = dayMove('regular', { px: 67.1, prevClose: 65.76 }, undefined);
		expect(m.px).toBe(67.1);
		expect(m.prevClose).toBe(65.76);
		expect(m.pct).toBeCloseTo(2.0377, 4);
		expect(m.closed).toBe(false);
	});

	it('mid-session a stray close block is ignored', () => {
		expect(dayMove('regular', { px: 67.1, prevClose: 65.76 }, INTC_CLOSE).px).toBe(67.1);
	});

	it('outside the session with no close, the move is absent rather than a delayed quote\'s', () => {
		const m = dayMove('closed', INTC_DELAYED, undefined);
		expect(m).toEqual({ px: 64.89, closed: false });
		expect(m.pct).toBeUndefined();
		expect(m.prevClose).toBeUndefined();
	});

	it('an unknown session never reports a move', () => {
		expect(dayMove(undefined, INTC_DELAYED, INTC_CLOSE)).toEqual({ px: 64.89, closed: false });
	});

	it('an unchanged session is a zero, not an absence', () => {
		const m = dayMove('closed', INTC_DELAYED, { date: '2026-10-30', px: 65.76, change: 0, pct: 0 });
		expect(m).toMatchObject({ pct: 0, prevClose: 65.76 });
	});

	it('mid-session with no previous close the move is absent', () => {
		expect(dayMove('regular', { px: 67.1 }, undefined)).toEqual({ px: 67.1, closed: false });
	});
});

describe('clockSession', () => {
	it('answers regular inside a weekday session, in Eastern time', () => {
		expect(clockSession(new Date('2026-10-30T14:00:00Z'))).toBe('regular'); // Fri 10:00 EDT
		expect(clockSession(new Date('2026-11-02T15:00:00Z'))).toBe('regular'); // Mon 10:00 EST
	});

	it('answers nothing outside it, and nothing on a weekend', () => {
		expect(clockSession(new Date('2026-10-30T13:29:00Z'))).toBeUndefined(); // 09:29
		expect(clockSession(new Date('2026-10-30T20:00:00Z'))).toBeUndefined(); // 16:00
		expect(clockSession(SATURDAY)).toBeUndefined();
	});
});

describe('dayMove in the Night Session', () => {
	// ARKK at 01:47 ET on 11 December 2026, read live: the quote page's
	// primaryData was the night print, $68.10 at 1:22 AM; its secondaryData
	// "Closed at Dec 10, 2026 4:00 PM ET", $68.90 −3.16 (−4.39%). Its status,
	// "Global Trading Session", names no session, so the calendar's
	// "POST_MID_GT" decides: `night`.
	const ARKK_CLOSE = {
		date: '2026-12-10',
		px: 68.9,
		change: -3.16,
		pct: -4.39
	};

	it('is the close and its move, never the night print (A1)', () => {
		expect(dayMove('night', { px: 68.1 }, ARKK_CLOSE)).toEqual({
			px: 68.9,
			pct: -4.39,
			prevClose: 72.06,
			closed: true
		});
	});

	it('with no close to lock to, is the last trade with no move, as after hours', () => {
		expect(dayMove('night', { px: 68.1 }, undefined)).toEqual({
			px: 68.1,
			closed: false
		});
	});
});

