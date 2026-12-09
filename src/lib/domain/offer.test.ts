import { describe, expect, it } from 'vitest';
import type { ApiSubscription } from '$lib/data/api';
import {
	calendarDate,
	cornerCardDue,
	dismissalStamp,
	dismissedToday,
	noteOpened,
	offerOn,
	offerRunning,
	offerTerms,
	parseOffer,
	readCorner,
	reminderText,
	signupOffer,
	trialReminder,
	type CornerInputs
} from './offer';

const DAY = 86_400_000;
const TZ = 'America/New_York';
/** 9 Dec 2026, 12:00 in New York. */
const NOW = Date.UTC(2026, 11, 9, 17, 0);
const PRICES = { month: { amount: 200, currency: 'usd' }, year: { amount: 2000, currency: 'usd' } };

describe('parseOffer', () => {
	it('is off unset, empty or off', () => {
		expect(parseOffer({})).toEqual({ on: false });
		expect(parseOffer({ LAUNCH_OFFER: '' })).toEqual({ on: false });
		expect(parseOffer({ LAUNCH_OFFER: 'off' })).toEqual({ on: false });
	});

	it('is on for on, trimmed and in any case', () => {
		expect(parseOffer({ LAUNCH_OFFER: 'on' })).toEqual({ on: true });
		expect(parseOffer({ LAUNCH_OFFER: ' ON ' })).toEqual({ on: true });
	});

	it('logs and turns off anything else, never on', () => {
		for (const v of ['true', '1', 'yes', 'enabled']) {
			const c = parseOffer({ LAUNCH_OFFER: v });
			expect(c.on).toBe(false);
			expect(c.problem).toContain(v);
		}
	});

	it('reads a real end date', () => {
		expect(parseOffer({ LAUNCH_OFFER: 'on', LAUNCH_OFFER_UNTIL: '2027-03-31' })).toEqual({ on: true, until: '2027-03-31' });
	});

	it('turns the whole offer off for an end date that is not one — a typo never runs it forever', () => {
		for (const v of ['2027-02-30', '2027-13-01', '31/03/2027', '2027-3-31', 'soon']) {
			const c = parseOffer({ LAUNCH_OFFER: 'on', LAUNCH_OFFER_UNTIL: v });
			expect(c).toMatchObject({ on: false });
			expect(c.problem).toContain(v);
		}
	});

	it('ignores an end date while the switch is off', () => {
		expect(parseOffer({ LAUNCH_OFFER_UNTIL: 'garbage' })).toEqual({ on: false });
	});
});

describe('calendarDate', () => {
	it('takes leap days only in leap years', () => {
		expect(calendarDate('2028-02-29')).toBe('2028-02-29');
		expect(calendarDate('2027-02-29')).toBeUndefined();
	});
});

describe('offerOn / offerRunning', () => {
	const until = (d: string) => ({ LAUNCH_OFFER: 'on', LAUNCH_OFFER_UNTIL: d });

	it('runs with no end date', () => {
		expect(offerRunning({ LAUNCH_OFFER: 'on' }, NOW)).toBe(true);
	});

	it('runs through the end date, New York, inclusive', () => {
		expect(offerRunning(until('2026-12-09'), NOW)).toBe(true);
		expect(offerRunning(until('2026-12-08'), NOW)).toBe(false);
	});

	it('ends at New York midnight, not UTC midnight', () => {
		// 03:30 UTC on 10 Dec is still 22:30 on 9 Dec in New York.
		const lateNight = Date.UTC(2026, 11, 10, 3, 30);
		expect(offerRunning(until('2026-12-09'), lateNight)).toBe(true);
		// 05:30 UTC on 10 Dec is 00:30 on the 10th in New York.
		expect(offerRunning(until('2026-12-09'), Date.UTC(2026, 11, 10, 5, 30))).toBe(false);
	});

	it('is off when unset or malformed', () => {
		expect(offerRunning({}, NOW)).toBe(false);
		expect(offerRunning({ LAUNCH_OFFER: 'true' }, NOW)).toBe(false);
		expect(offerOn({ on: false, until: '2099-01-01' }, NOW)).toBe(false);
	});
});

describe('offerTerms', () => {
	it('is present only while it runs and billing sells', () => {
		expect(offerTerms({ on: true }, true, NOW)).toEqual({ trialDays: 90 });
		expect(offerTerms({ on: true, until: '2027-01-31' }, true, NOW)).toEqual({ trialDays: 90, until: '2027-01-31' });
		expect(offerTerms({ on: true }, false, NOW)).toBeUndefined();
		expect(offerTerms({ on: true, until: '2026-12-01' }, true, NOW)).toBeUndefined();
		expect(offerTerms({ on: false }, true, NOW)).toBeUndefined();
	});
});

describe('signupOffer', () => {
	it("is #366's box: the trial's end 90 days on, and the offer's end", () => {
		const box = signupOffer({ trialDays: 90, until: '2027-01-31' }, NOW, TZ);
		expect(box.title).toBe('Your first 3 months of Plus are free');
		expect(box.text).toBe(
			'No card. On March 9, 2027 you move to Free, unless you choose a plan. Launch offer ends January 31, 2027.'
		);
		expect(box.button).toBe('Create account — start free months');
	});

	it('leaves the last sentence out with no end date', () => {
		const box = signupOffer({ trialDays: 90 }, NOW, TZ);
		expect(box.text).toBe('No card. On March 9, 2027 you move to Free, unless you choose a plan.');
		expect(box.text).not.toContain('Launch offer ends');
	});

	it("dates the trial's end on the reader's calendar", () => {
		// 23:30 on 9 Dec in Los Angeles is 10 Dec in Tokyo.
		const late = Date.UTC(2026, 11, 10, 7, 30);
		expect(signupOffer({ trialDays: 90 }, late, 'America/Los_Angeles').text).toContain('March 9, 2027');
		expect(signupOffer({ trialDays: 90 }, late, 'Asia/Tokyo').text).toContain('March 10, 2027');
	});

	it('never prints a bracket', () => {
		expect(signupOffer({ trialDays: 90, until: '2027-01-31' }, NOW, TZ).text).not.toMatch(/\[|\]/);
	});
});

describe('trialReminder', () => {
	const trial = (more: Partial<ApiSubscription> = {}): ApiSubscription => ({
		status: 'trialing',
		cancelAtPeriodEnd: false,
		cardOnFile: false,
		trialEnd: NOW + 5 * DAY,
		...more
	});

	it('is due from seven days before the end', () => {
		expect(trialReminder(trial(), NOW)).toBe(NOW + 5 * DAY);
		expect(trialReminder(trial({ trialEnd: NOW + 7 * DAY }), NOW)).toBe(NOW + 7 * DAY);
		expect(trialReminder(trial({ trialEnd: NOW + 7 * DAY + 1 }), NOW)).toBeUndefined();
		expect(trialReminder(trial({ trialEnd: NOW + 60 * DAY }), NOW)).toBeUndefined();
	});

	it('is not due once the end has passed', () => {
		expect(trialReminder(trial({ trialEnd: NOW }), NOW)).toBeUndefined();
		expect(trialReminder(trial({ trialEnd: NOW - DAY }), NOW)).toBeUndefined();
	});

	it('is not due with a card on file, cancelled, not trialing, or no end date', () => {
		expect(trialReminder(trial({ cardOnFile: true }), NOW)).toBeUndefined();
		expect(trialReminder(trial({ cancelAtPeriodEnd: true }), NOW)).toBeUndefined();
		expect(trialReminder(trial({ status: 'active' }), NOW)).toBeUndefined();
		expect(trialReminder(trial({ status: 'canceled' }), NOW)).toBeUndefined();
		expect(trialReminder(trial({ trialEnd: undefined }), NOW)).toBeUndefined();
		expect(trialReminder(undefined, NOW)).toBeUndefined();
	});
});

describe('reminderText', () => {
	it("says the end and Stripe's prices, through formatPrice", () => {
		expect(reminderText(NOW + 5 * DAY, PRICES, TZ)).toBe(
			'Your free Plus ends on December 14, 2026. Keep it for $2 a month or $20 a year.'
		);
		expect(
			reminderText(NOW + 5 * DAY, { month: { amount: 250, currency: 'usd' }, year: { amount: 2500, currency: 'usd' } }, TZ)
		).toContain('$2.50 a month or $25 a year');
	});

	it('leaves the prices out when they could not be read, never a literal', () => {
		expect(reminderText(NOW + 5 * DAY, undefined, TZ)).toBe('Your free Plus ends on December 14, 2026.');
	});
});

describe('the daily dismissal', () => {
	it('holds for the rest of the reader’s day, and is due again the next', () => {
		const stamp = dismissalStamp(NOW, TZ);
		expect(stamp).toBe('2026-12-09');
		expect(dismissedToday(stamp, NOW + 6 * 3_600_000, TZ)).toBe(true); // 18:00
		expect(dismissedToday(stamp, NOW + 12 * 3_600_000 + 1, TZ)).toBe(false); // past midnight
		expect(dismissedToday(null, NOW, TZ)).toBe(false);
		expect(dismissedToday('garbage', NOW, TZ)).toBe(false);
	});
});

describe('the corner card', () => {
	const base: CornerInputs = {
		signedOut: true,
		offer: true,
		opened: 2,
		openedSinceLoad: 1,
		done: undefined,
		lockOnScreen: false
	};

	it('shows on the second distinct stock opened', () => {
		let m = readCorner(null);
		m = noteOpened(m, 'AAPL');
		expect(cornerCardDue({ ...base, opened: m.opened.length, openedSinceLoad: 0 })).toBe(false);
		m = noteOpened(m, 'AAPL');
		expect(m.opened).toEqual(['AAPL']);
		m = noteOpened(m, 'NVDA');
		expect(m.opened).toEqual(['AAPL', 'NVDA']);
		expect(cornerCardDue({ ...base, opened: m.opened.length, openedSinceLoad: 1 })).toBe(true);
	});

	it('never shows as the page loads, however many stocks were opened before', () => {
		expect(cornerCardDue({ ...base, openedSinceLoad: 0 })).toBe(false);
	});

	it('is once per browser: shown, dismissed or signed up, never again', () => {
		expect(cornerCardDue({ ...base, done: 'shown' })).toBe(false);
		expect(cornerCardDue({ ...base, done: 'dismissed' })).toBe(false);
		expect(cornerCardDue({ ...base, done: 'signed-up' })).toBe(false);
	});

	it('stays through the page life it was shown in', () => {
		expect(cornerCardDue({ ...base, done: 'shown', shownHere: true, openedSinceLoad: 5 })).toBe(true);
	});

	it('never over a lock card, signed in, or without the offer', () => {
		expect(cornerCardDue({ ...base, lockOnScreen: true })).toBe(false);
		expect(cornerCardDue({ ...base, lockOnScreen: true, shownHere: true })).toBe(false);
		expect(cornerCardDue({ ...base, signedOut: false })).toBe(false);
		expect(cornerCardDue({ ...base, offer: false, shownHere: true })).toBe(false);
	});

	it('reads a malformed memory as a browser that has opened nothing', () => {
		expect(readCorner('{')).toEqual({ opened: [] });
		expect(readCorner('"x"')).toEqual({ opened: [] });
		expect(readCorner('{"opened":[1,"A"],"done":"maybe"}')).toEqual({ opened: ['A'] });
		expect(readCorner('{"opened":["A","B","C"],"done":"dismissed"}')).toEqual({ opened: ['A', 'B'], done: 'dismissed' });
	});

	it('remembers no more than two names', () => {
		expect(noteOpened({ opened: ['A', 'B'] }, 'C').opened).toEqual(['A', 'B']);
	});
});
