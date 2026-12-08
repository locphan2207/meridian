import { describe, expect, it } from 'vitest';

import { customerFacts, idOf, intervalOf, priceFacts, subscriptionFacts, toMs } from './stripe';

/**
 * Stripe's objects, read into the facts billing stores (#358).
 *
 * The fixtures are trimmed to the fields Stripe's API reference documents
 * for a subscription, a customer and a price; nothing here reached Stripe.
 * The rule under test everywhere: a field that is not what Stripe documents
 * is absent, and an object we cannot identify is `null` — never a guess.
 */

const PRICES = { month: 'price_plus_month', year: 'price_plus_year' };

/** A `customer.subscription.*` object as Stripe sends it, trimmed. */
function subscription(extra: Record<string, unknown> = {}, price: unknown = undefined) {
	return {
		id: 'sub_1',
		object: 'subscription',
		customer: 'cus_1',
		status: 'trialing',
		created: 1_765_000_000,
		cancel_at_period_end: false,
		trial_end: 1_772_776_000,
		ended_at: null,
		items: {
			object: 'list',
			data: [
				{
					id: 'si_1',
					current_period_end: 1_772_776_000,
					price: price ?? { id: 'price_plus_month', object: 'price', recurring: { interval: 'month' } }
				}
			]
		},
		metadata: { uid: 'uid_1' },
		...extra
	};
}

describe('subscriptionFacts', () => {
	it('maps every field billing stores', () => {
		expect(subscriptionFacts(subscription(), 5, PRICES)).toEqual({
			at: 5,
			customerId: 'cus_1',
			subscriptionId: 'sub_1',
			status: 'trialing',
			priceId: 'price_plus_month',
			interval: 'month',
			trialEnd: 1_772_776_000_000,
			currentPeriodEnd: 1_772_776_000_000,
			cancelAtPeriodEnd: false,
			uid: 'uid_1'
		});
	});

	it('reads the yearly price as year', () => {
		const facts = subscriptionFacts(
			subscription({}, { id: 'price_plus_year', recurring: { interval: 'year' } }),
			5,
			PRICES
		);
		expect(facts).toMatchObject({ priceId: 'price_plus_year', interval: 'year' });
	});

	it('stores no interval for a price that is neither configured price', () => {
		const facts = subscriptionFacts(
			subscription({}, { id: 'price_someone_else', recurring: { interval: 'month' } }),
			5,
			PRICES
		);
		expect(facts?.priceId).toBe('price_someone_else');
		expect(facts).not.toHaveProperty('interval');
	});

	it('reads ended_at and cancel_at_period_end', () => {
		const facts = subscriptionFacts(
			subscription({ status: 'canceled', ended_at: 1_770_000_000, cancel_at_period_end: true }),
			5,
			PRICES
		);
		expect(facts).toMatchObject({ status: 'canceled', endedAt: 1_770_000_000_000, cancelAtPeriodEnd: true });
	});

	it('reads the period end from the subscription in older API versions', () => {
		const facts = subscriptionFacts(
			subscription({ current_period_end: 1_700_000_000, items: { data: [] } }),
			5,
			PRICES
		);
		expect(facts?.currentPeriodEnd).toBe(1_700_000_000_000);
		expect(facts).not.toHaveProperty('priceId');
	});

	it('reads an expanded customer', () => {
		expect(subscriptionFacts(subscription({ customer: { id: 'cus_9' } }), 5, PRICES)?.customerId).toBe('cus_9');
	});

	it('leaves out fields of the wrong type rather than substituting', () => {
		const facts = subscriptionFacts(subscription({ trial_end: '1772776000', metadata: { uid: 7 } }), 5, PRICES);
		expect(facts).not.toHaveProperty('trialEnd');
		expect(facts).not.toHaveProperty('uid');
	});

	it.each([
		['no id', { id: undefined }],
		['no customer', { customer: null }],
		['a status Stripe might invent', { status: 'suspended' }]
	])('is null with %s', (_, extra) => {
		expect(subscriptionFacts(subscription(extra), 5, PRICES)).toBeNull();
	});

	it('is null for something that is not an object', () => {
		expect(subscriptionFacts('sub_1', 5, PRICES)).toBeNull();
		expect(subscriptionFacts(null, 5, PRICES)).toBeNull();
	});
});

describe('intervalOf', () => {
	it('needs the price to be the configured one for that interval', () => {
		expect(intervalOf('price_plus_month', 'month', PRICES)).toBe('month');
		// The yearly id carrying a monthly interval is misconfiguration, not "month".
		expect(intervalOf('price_plus_year', 'month', PRICES)).toBeUndefined();
		expect(intervalOf('price_plus_month', 'week', PRICES)).toBeUndefined();
		expect(intervalOf(undefined, 'month', PRICES)).toBeUndefined();
	});
});

describe('customerFacts', () => {
	it('has a card when a default payment method is set, as an id or expanded', () => {
		expect(
			customerFacts({ id: 'cus_1', object: 'customer', invoice_settings: { default_payment_method: 'pm_1' } })
		).toEqual({ customerId: 'cus_1', cardOnFile: true });
		expect(
			customerFacts({ id: 'cus_1', object: 'customer', invoice_settings: { default_payment_method: { id: 'pm_1' } } })
		).toEqual({ customerId: 'cus_1', cardOnFile: true });
	});

	it('has none when it is null or missing', () => {
		expect(customerFacts({ id: 'cus_1', invoice_settings: { default_payment_method: null } })?.cardOnFile).toBe(false);
		expect(customerFacts({ id: 'cus_1' })?.cardOnFile).toBe(false);
	});

	it('is null without an id, or for an object that is not a customer', () => {
		expect(customerFacts({ invoice_settings: {} })).toBeNull();
		expect(customerFacts({ id: 'sub_1', object: 'subscription' })).toBeNull();
	});
});

describe('priceFacts', () => {
	const price = (extra: Record<string, unknown> = {}) => ({
		id: 'price_plus_month',
		object: 'price',
		currency: 'usd',
		unit_amount: 200,
		recurring: { interval: 'month' },
		...extra
	});

	it('reads the amount in minor units and the currency', () => {
		expect(priceFacts(price(), 'month')).toEqual({ amount: 200, currency: 'usd' });
		expect(priceFacts(price({ unit_amount: 2000, currency: 'USD', recurring: { interval: 'year' } }), 'year')).toEqual({
			amount: 2000,
			currency: 'usd'
		});
	});

	it.each([
		['the wrong interval', { recurring: { interval: 'year' } }],
		['a one-off price', { recurring: null }],
		['no unit amount (metered or tiered)', { unit_amount: null }],
		['a fractional amount', { unit_amount: 1.5 }],
		['a negative amount', { unit_amount: -200 }],
		['no currency', { currency: undefined }]
	])('is null for %s', (_, extra) => {
		expect(priceFacts(price(extra), 'month')).toBeNull();
	});
});

describe('idOf and toMs', () => {
	it('reads ids and seconds, and nothing else', () => {
		expect(idOf('x')).toBe('x');
		expect(idOf({ id: 'x' })).toBe('x');
		expect(idOf(7)).toBe('');
		expect(toMs(2)).toBe(2000);
		expect(toMs(Number.NaN)).toBeUndefined();
		expect(toMs('2')).toBeUndefined();
	});
});
