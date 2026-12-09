import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_STATUSES, type ApiSubscription, type SubscriptionStatus } from '$lib/data/api';
import { planOf } from './billing';
import { billingState, dayOf, listUse, planView, priceWords } from './plan';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 17, 0); // 9 Dec 2026, 12:00 in New York
const TZ = 'America/New_York';
const PRICES = { month: { amount: 200, currency: 'usd' }, year: { amount: 2000, currency: 'usd' } };

function sub(status: SubscriptionStatus, more: Partial<ApiSubscription> = {}): ApiSubscription {
	return { status, cancelAtPeriodEnd: false, cardOnFile: false, ...more };
}

const view = (s: ApiSubscription | undefined, prices: typeof PRICES | undefined = PRICES) =>
	planView({ subscription: s, prices, now: NOW, timeZone: TZ });

describe('billingState', () => {
	const expected: Record<SubscriptionStatus, string> = {
		active: 'active',
		trialing: 'trial',
		past_due: 'past_due',
		incomplete: 'free',
		incomplete_expired: 'free',
		canceled: 'free',
		unpaid: 'free',
		paused: 'free'
	};

	it.each(SUBSCRIPTION_STATUSES.map((s) => [s]))('%s', (status) => {
		expect(billingState(sub(status))).toBe(expected[status]);
	});

	it('is a Plus state exactly when planOf entitles, for every status and either cancel flag', () => {
		for (const status of SUBSCRIPTION_STATUSES) {
			for (const cancelAtPeriodEnd of [false, true]) {
				const s = sub(status, { cancelAtPeriodEnd });
				expect(billingState(s) !== 'free').toBe(planOf(s) === 'plus');
			}
		}
	});

	it('is Free with no subscription at all', () => {
		expect(billingState(undefined)).toBe('free');
		expect(billingState(null)).toBe('free');
	});

	it('is ending when an active subscription or a trial will not renew', () => {
		expect(billingState(sub('active', { cancelAtPeriodEnd: true }))).toBe('ending');
		expect(billingState(sub('trialing', { cancelAtPeriodEnd: true }))).toBe('ending');
	});

	it('keeps past_due ahead of a cancellation — the card is what needs doing', () => {
		expect(billingState(sub('past_due', { cancelAtPeriodEnd: true }))).toBe('past_due');
	});

	it('reads a cancelled subscription as Free whatever its stale flag says', () => {
		expect(billingState(sub('canceled', { cancelAtPeriodEnd: true }))).toBe('free');
	});

	it('reads an ended trial by its status, not by the clock', () => {
		// Stripe cancelled it at trial_end: Free.
		expect(billingState(sub('canceled', { trialEnd: NOW - DAY, endedAt: NOW - DAY }))).toBe('free');
		// Its end has passed but the webhook has not landed: still a trial, as on the server.
		expect(billingState(sub('trialing', { trialEnd: NOW - DAY }))).toBe('trial');
	});
});

describe('priceWords', () => {
	it('drops cents only when there are none', () => {
		expect(priceWords({ amount: 200, currency: 'usd' })).toBe('$2');
		expect(priceWords({ amount: 2000, currency: 'usd' })).toBe('$20');
		expect(priceWords({ amount: 250, currency: 'usd' })).toBe('$2.50');
		expect(priceWords({ amount: 200, currency: 'eur' })).toBe('€2');
	});
});

describe('dayOf', () => {
	it('is the reader’s day, not UTC’s', () => {
		const lateEvening = Date.UTC(2027, 2, 10, 3, 0); // 10 Mar 03:00 UTC
		expect(dayOf(lateEvening, 'America/Los_Angeles')).toBe('Mar 09 2027');
		expect(dayOf(lateEvening, 'Europe/London')).toBe('Mar 10 2027');
	});
});

describe('planView', () => {
	it('active: the price for its interval, Monthly, and the renewal day', () => {
		const v = view(sub('active', { interval: 'month', currentPeriodEnd: Date.UTC(2027, 0, 9, 17) }));
		expect(v).toMatchObject({
			cap: 'Plus · active',
			name: 'Meridian Plus',
			line: '$2 a month',
			billing: 'Monthly',
			date: { label: 'Renews on', value: 'Jan 09 2027' },
			manage: true,
			alert: false,
			included: 'Included'
		});
		expect(v.primary).toBeUndefined();
	});

	it('active yearly says $20 a year', () => {
		expect(view(sub('active', { interval: 'year' }))).toMatchObject({ line: '$20 a year', billing: 'Yearly' });
	});

	it('leaves out what it was not told: no interval, no prices, no period end', () => {
		const v = view(sub('active'), undefined);
		expect(v.line).toBeUndefined();
		expect(v.billing).toBeUndefined();
		expect(v.date).toBeUndefined();
		expect(JSON.stringify(v)).not.toMatch(/\[|undefined/);
	});

	it('leaves out a renewal date already past', () => {
		expect(view(sub('active', { interval: 'month', currentPeriodEnd: NOW - 1 })).date).toBeUndefined();
	});

	it('trial without a card: the offer sentence, the trial end, and Keep Plus to the card page', () => {
		const v = view(sub('trialing', { interval: 'month', trialEnd: Date.UTC(2027, 2, 9, 17) }));
		expect(v).toMatchObject({
			cap: 'Plus · free trial',
			billing: 'Free trial',
			date: { label: 'Trial ends', value: 'Mar 09 2027' },
			primary: { label: 'Keep Plus after the trial', to: 'card' }
		});
		expect(v.line).toMatch(/^Free for your first 3 months\. Nothing is charged/);
	});

	it('trial with a card on file: says it will be charged, and no Keep Plus', () => {
		const v = view(sub('trialing', { interval: 'month', cardOnFile: true, trialEnd: NOW + DAY }));
		expect(v.line).toBe('Free until the date below, then $2 a month on the card you added.');
		expect(v.primary).toBeUndefined();
	});

	it('past due: the alert, the price, no invented retry date', () => {
		const v = view(sub('past_due', { interval: 'month', currentPeriodEnd: NOW + 30 * DAY }));
		expect(v).toMatchObject({ cap: 'Plus · payment due', alert: true, line: '$2 a month', billing: 'Monthly' });
		expect(v.date).toBeUndefined();
	});

	it('ending: Plus · ending, Ends on the period end, Keep Plus to the portal', () => {
		const v = view(sub('active', { interval: 'month', cancelAtPeriodEnd: true, currentPeriodEnd: Date.UTC(2027, 0, 9, 17) }));
		expect(v).toMatchObject({
			cap: 'Plus · ending',
			line: 'You cancelled. Plus stays on until the date below, then the account moves to Free.',
			date: { label: 'Ends on', value: 'Jan 09 2027' },
			primary: { label: 'Keep Plus', to: 'portal' }
		});
	});

	it('ending with no date does not point at one', () => {
		const v = view(sub('active', { cancelAtPeriodEnd: true }));
		expect(v.date).toBeUndefined();
		expect(v.line).not.toMatch(/date below/);
	});

	it('a cancelled trial ends on the trial’s end', () => {
		const v = view(sub('trialing', { cancelAtPeriodEnd: true, trialEnd: Date.UTC(2027, 2, 9, 17) }));
		expect(v).toMatchObject({ state: 'ending', billing: 'Free trial', date: { label: 'Ends on', value: 'Mar 09 2027' } });
	});

	it('free: See Plus, no manage, and the day Plus ended when there was one', () => {
		expect(view(undefined)).toMatchObject({
			state: 'free',
			cap: 'Current plan',
			name: 'Free',
			line: 'Plus opens everything below, and 8 more watchlists.',
			primary: { label: 'See Plus', to: 'plans' },
			manage: false,
			included: 'On Plus'
		});
		expect(view(sub('canceled', { endedAt: Date.UTC(2026, 10, 30, 17) })).line).toBe(
			'Plus ended on Nov 30 2026. Plus opens everything below, and 8 more watchlists.'
		);
	});
});

describe('listUse', () => {
	it('counts the open lists against the cap', () => {
		expect(listUse(3, 10)).toBe('3 of 10');
		expect(listUse(2, 2)).toBe('2 of 2');
		expect(listUse(1, 2)).toBe('1 of 2');
	});
});

describe('planView — the launch trial reminder (#366)', () => {
	it('puts the reminder in the trial line, and only there', () => {
		const reminder = 'Your free Plus ends on December 14, 2026. Keep it for $2 a month or $20 a year.';
		const trial = sub('trialing', { trialEnd: NOW + 5 * DAY });
		expect(planView({ subscription: trial, prices: PRICES, now: NOW, timeZone: TZ, reminder }).line).toBe(reminder);
		expect(view(trial).line).toContain('Free for your first 3 months');
		const carded = sub('trialing', { trialEnd: NOW + 5 * DAY, cardOnFile: true });
		expect(planView({ subscription: carded, prices: PRICES, now: NOW, timeZone: TZ, reminder }).line).not.toBe(reminder);
	});
});
