import { describe, expect, it } from 'vitest';

import {
	BILLING_HREF,
	currencyLine,
	longDate,
	planCtas,
	plansReader,
	priceNote,
	SIGNUP_HREF
} from './plusPlans';
import { TRIAL_HREF } from './plusLock';

const USD = { month: { amount: 200, currency: 'usd' }, year: { amount: 2000, currency: 'usd' } };

describe('priceNote', () => {
	it("says the yearly saving in words, from the prices", () => {
		expect(priceNote('year', USD)).toBe(
			'Two months free against monthly. Billed once a year; renews on the same date unless you cancel.'
		);
		expect(priceNote('month', USD)).toBe('Billed monthly. Renews on the same day each month unless you cancel.');
	});

	it('leaves the saving out without prices', () => {
		expect(priceNote('year', undefined)).toBe('Billed once a year; renews on the same date unless you cancel.');
	});
});

describe('currencyLine', () => {
	it('names the currency, and nothing without prices', () => {
		expect(currencyLine(USD)).toBe('Prices in USD.');
		expect(currencyLine(undefined)).toBeUndefined();
	});
});

describe('longDate', () => {
	it('splits rather than parses', () => {
		expect(longDate('2027-03-31')).toBe('March 31, 2027');
		expect(longDate('2027-01-01')).toBe('January 1, 2027');
		expect(longDate('31/03/2027')).toBeUndefined();
		expect(longDate('2027-13-01')).toBeUndefined();
	});
});

describe('plansReader', () => {
	it('waits for the session and the plan', () => {
		expect(plansReader(false, false, undefined)).toBe('unknown');
		expect(plansReader(true, true, undefined)).toBe('unknown');
		expect(plansReader(true, false, undefined)).toBe('signedOut');
		expect(plansReader(true, true, 'free')).toBe('free');
		expect(plansReader(true, true, 'plus')).toBe('plus');
	});
});

describe('planCtas', () => {
	it('signed in on Free: the current plan, then checkout through the sheet', () => {
		const c = planCtas('free', undefined);
		expect(c.free).toEqual({ kind: 'current', label: 'Your current plan' });
		expect(c.plus).toEqual({ kind: 'sheet', label: 'Continue to checkout' });
		expect(c.offer).toBeUndefined();
	});

	it('signed out with no offer: an account, or the sheet', () => {
		const c = planCtas('signedOut', undefined);
		expect(c.free).toEqual({ kind: 'link', label: 'Create a free account', href: SIGNUP_HREF });
		expect(c.plus).toEqual({ kind: 'sheet', label: 'Unlock with Plus' });
		expect(c.offer).toBeUndefined();
	});

	it("signed out during the offer: the trial, with the offer's own date", () => {
		const c = planCtas('signedOut', { trialDays: 90, until: '2027-03-31' });
		expect(c.plus).toEqual({ kind: 'link', label: 'Start 3 months free', href: TRIAL_HREF });
		expect(c.offer).toEqual({
			lead: 'New accounts: first 3 months free.',
			text: 'No card — it ends by itself. Offer ends March 31, 2027.'
		});
	});

	it('an offer with no end date says no end date, and never a bracket', () => {
		const c = planCtas('signedOut', { trialDays: 90 });
		expect(c.offer?.text).toBe('No card — it ends by itself.');
		expect(JSON.stringify(c)).not.toMatch(/\[/);
	});

	it("a Plus reader's card is the current plan and links to Plan & billing", () => {
		const c = planCtas('plus', { trialDays: 90, until: '2027-03-31' });
		expect(c.plusCurrent).toBe(true);
		expect(c.plus).toEqual({ kind: 'link', label: 'Manage in Account', href: BILLING_HREF });
		expect(c.free).toBeUndefined();
		expect(c.offer).toBeUndefined();
	});
});
