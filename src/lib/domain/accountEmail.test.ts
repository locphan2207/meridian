import { describe, expect, it } from 'vitest';
import { canResend, changeSentLine, VERIFY_RESEND_MS, verifySentLine } from './accountEmail';

const NOV_27 = Date.UTC(2026, 10, 27, 15, 0);
const DEC_1 = Date.UTC(2026, 11, 1, 15, 0);

describe('the confirm banner', () => {
	it('names the day the store recorded, on the reader’s calendar', () => {
		expect(verifySentLine('ada@desk.com', NOV_27, DEC_1, 'America/New_York')).toBe(
			'We sent a link to ada@desk.com on Nov 27.'
		);
	});

	it('says the year only when it is not this one', () => {
		expect(verifySentLine('ada@desk.com', Date.UTC(2025, 11, 30, 15), DEC_1, 'UTC')).toBe(
			'We sent a link to ada@desk.com on Dec 30, 2025.'
		);
	});

	it('takes the reader’s day, not New York’s', () => {
		const late = Date.UTC(2026, 10, 27, 23, 30);
		expect(verifySentLine('a@b.co', late, DEC_1, 'America/Los_Angeles')).toContain('Nov 27');
		expect(verifySentLine('a@b.co', late, DEC_1, 'Asia/Tokyo')).toContain('Nov 28');
	});

	it('never invents a date it was not given', () => {
		expect(verifySentLine('ada@desk.com', undefined, DEC_1)).toBe('We can send a link to ada@desk.com.');
		expect(verifySentLine('ada@desk.com', Number.NaN, DEC_1)).not.toMatch(/sent/);
	});

	it('offers Send again once a minute', () => {
		expect(canResend(undefined, DEC_1)).toBe(true);
		expect(canResend(DEC_1, DEC_1 + VERIFY_RESEND_MS - 1)).toBe(false);
		expect(canResend(DEC_1, DEC_1 + VERIFY_RESEND_MS)).toBe(true);
	});
});

describe('the change answer', () => {
	it('keeps the current address and says nothing about the new one', () => {
		expect(changeSentLine('ada@desk.com')).toBe(
			'If that address can receive it, a link is on its way. Your email stays ada@desk.com until the link is followed, within 24 hours.'
		);
	});
});
