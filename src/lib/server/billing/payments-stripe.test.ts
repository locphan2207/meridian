/**
 * The Stripe driver's requests, against a fake `fetch` (#358).
 *
 * No key in this file reaches Stripe, and none is real: the secret is a
 * placeholder string and every request is answered by `respond` below. What
 * is asserted is what would be sent — the path, the method, the idempotency
 * key and every form field — because that is the half of the integration this
 * repository owns. Stripe's answers are trimmed fixtures in the shapes its API
 * reference documents.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clearCache } from '$lib/server/cache';
import { resetBillingConfig } from './config';
import { setStripeFetch, stripePayments } from './payments-stripe';

const ENV = {
	BILLING_DRIVER: 'stripe',
	STRIPE_SECRET_KEY: 'sk_test_placeholder_not_a_key',
	STRIPE_WEBHOOK_SECRET: 'whsec_placeholder',
	STRIPE_PRICE_PLUS_MONTHLY: 'price_plus_month',
	STRIPE_PRICE_PLUS_YEARLY: 'price_plus_year',
	SITE_URL: 'https://meridian.example.com'
} as const;

interface Sent {
	url: string;
	method: string;
	headers: Record<string, string>;
	body: Record<string, string>;
}

let sent: Sent[];
let respond: (url: string, method: string) => { status?: number; body: unknown };
let saved: Record<string, string | undefined>;

beforeEach(() => {
	saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
	Object.assign(process.env, ENV);
	resetBillingConfig();
	clearCache();
	sent = [];
	respond = () => ({ body: {} });
	setStripeFetch((async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
		const body = init?.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
		sent.push({ url, method, headers: { ...(init?.headers as Record<string, string>) }, body });
		const answer = respond(url, method);
		return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
	}) as typeof fetch);
});

afterEach(() => {
	setStripeFetch(undefined);
	for (const [k, v] of Object.entries(saved)) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	resetBillingConfig();
});

describe('checkoutUrl', () => {
	it.each([
		['month', 'price_plus_month'],
		['year', 'price_plus_year']
	] as const)('opens a %s checkout on the customer, field by field', async (interval, price) => {
		respond = () => ({ body: { url: 'https://checkout.stripe.com/c/pay/cs_test_1' } });

		const result = await stripePayments().checkoutUrl({
			customerId: 'cus_1',
			uid: 'uid_1',
			interval,
			successUrl: 'https://meridian.example.com/plus/welcome?return=%2Fmacro',
			cancelUrl: 'https://meridian.example.com/macro?checkout=closed'
		});

		expect(result).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
		expect(sent).toHaveLength(1);
		expect(sent[0].url).toBe('https://api.stripe.com/v1/checkout/sessions');
		expect(sent[0].method).toBe('POST');
		expect(sent[0].headers.Authorization).toBe('Bearer sk_test_placeholder_not_a_key');
		expect(sent[0].headers).not.toHaveProperty('Idempotency-Key');
		expect(sent[0].body).toEqual({
			mode: 'subscription',
			customer: 'cus_1',
			'line_items[0][price]': price,
			'line_items[0][quantity]': '1',
			success_url: 'https://meridian.example.com/plus/welcome?return=%2Fmacro',
			cancel_url: 'https://meridian.example.com/macro?checkout=closed',
			client_reference_id: 'uid_1',
			'subscription_data[metadata][uid]': 'uid_1',
			'customer_update[name]': 'never',
			allow_promotion_codes: 'false'
		});
		// Lead's call, 8 December 2026: no tax line, no automatic tax.
		expect(Object.keys(sent[0].body).some((k) => k.startsWith('automatic_tax'))).toBe(false);
	});

	it('is a 502 when Stripe answers without a URL, and a 503 when it is down', async () => {
		const input = { customerId: 'cus_1', uid: 'u', interval: 'month' as const, successUrl: 's', cancelUrl: 'c' };
		respond = () => ({ body: {} });
		await expect(stripePayments().checkoutUrl(input)).rejects.toMatchObject({ status: 502 });
		respond = () => ({ status: 500, body: { error: { message: 'boom' } } });
		await expect(stripePayments().checkoutUrl(input)).rejects.toMatchObject({ status: 503 });
	});
});

describe('createTrial', () => {
	const subscription = {
		id: 'sub_trial_1',
		object: 'subscription',
		customer: 'cus_1',
		status: 'trialing',
		created: 1_765_000_000,
		trial_end: 1_772_776_000,
		cancel_at_period_end: false,
		ended_at: null,
		items: { data: [{ current_period_end: 1_772_776_000, price: { id: 'price_plus_month', recurring: { interval: 'month' } } }] },
		metadata: { uid: 'uid_1' }
	};

	it('creates a 90-day, card-less trial on the monthly price, keyed by uid', async () => {
		respond = () => ({ body: subscription });

		const event = await stripePayments().createTrial({ customerId: 'cus_1', uid: 'uid_1' });

		expect(sent[0].url).toBe('https://api.stripe.com/v1/subscriptions');
		expect(sent[0].method).toBe('POST');
		expect(sent[0].headers['Idempotency-Key']).toBe('trial:uid_1');
		expect(sent[0].body).toEqual({
			customer: 'cus_1',
			'items[0][price]': 'price_plus_month',
			trial_period_days: '90',
			'trial_settings[end_behavior][missing_payment_method]': 'cancel',
			'payment_settings[save_default_payment_method]': 'on_subscription',
			'metadata[uid]': 'uid_1'
		});

		// The answer, read by the webhook's own mapping and stamped `created`.
		expect(event).toEqual({
			kind: 'subscription',
			at: 1_765_000_000_000,
			customerId: 'cus_1',
			subscriptionId: 'sub_trial_1',
			status: 'trialing',
			priceId: 'price_plus_month',
			interval: 'month',
			trialEnd: 1_772_776_000_000,
			currentPeriodEnd: 1_772_776_000_000,
			cancelAtPeriodEnd: false,
			uid: 'uid_1'
		});
	});

	it('is a 502 on an answer it cannot read, rather than storing a guess', async () => {
		respond = () => ({ body: { ...subscription, status: 'invented' } });
		await expect(stripePayments().createTrial({ customerId: 'cus_1', uid: 'uid_1' })).rejects.toMatchObject({
			status: 502
		});
	});
});

describe('prices', () => {
	const price = (id: string, amount: number, interval: string) => ({
		id,
		object: 'price',
		currency: 'usd',
		unit_amount: amount,
		recurring: { interval }
	});

	it('reads both price objects with a GET, and holds them an hour', async () => {
		respond = (url) =>
			url.endsWith('price_plus_month')
				? { body: price('price_plus_month', 200, 'month') }
				: { body: price('price_plus_year', 2000, 'year') };

		const payments = stripePayments();
		expect(await payments.prices()).toEqual({
			month: { amount: 200, currency: 'usd' },
			year: { amount: 2000, currency: 'usd' }
		});
		expect(sent.map((s) => [s.method, s.url]).sort()).toEqual([
			['GET', 'https://api.stripe.com/v1/prices/price_plus_month'],
			['GET', 'https://api.stripe.com/v1/prices/price_plus_year']
		]);
		expect(sent[0].headers).not.toHaveProperty('Content-Type');

		await payments.prices();
		expect(sent).toHaveLength(2);
	});

	it('fails when a configured price is not recurring at its interval', async () => {
		respond = (url) =>
			url.endsWith('price_plus_month')
				? { body: price('price_plus_month', 2000, 'year') }
				: { body: price('price_plus_year', 2000, 'year') };
		const error = console.error;
		console.error = () => {};
		await expect(stripePayments().prices()).rejects.toMatchObject({ status: 502 });
		console.error = error;
	});
});

describe('portalUrl', () => {
	it('opens the portal returning to the account page', async () => {
		respond = () => ({ body: { url: 'https://billing.stripe.com/p/session/test_1' } });
		await stripePayments().portalUrl({ customerId: 'cus_1', returnUrl: 'https://meridian.example.com/account#billing' });
		expect(sent[0].url).toBe('https://api.stripe.com/v1/billing_portal/sessions');
		expect(sent[0].body).toEqual({ customer: 'cus_1', return_url: 'https://meridian.example.com/account#billing' });
	});

	it('opens it on adding a card with the payment-method flow', async () => {
		respond = () => ({ body: { url: 'https://billing.stripe.com/p/session/test_1' } });
		await stripePayments().portalUrl({
			customerId: 'cus_1',
			returnUrl: 'https://meridian.example.com/account#billing',
			flow: 'payment_method_update'
		});
		expect(sent[0].body).toEqual({
			customer: 'cus_1',
			return_url: 'https://meridian.example.com/account#billing',
			'flow_data[type]': 'payment_method_update'
		});
	});
});

describe('updateCustomerEmail', () => {
	it('posts the new address to the customer', async () => {
		await stripePayments().updateCustomerEmail('cus_1', 'new@desk.com');
		expect(sent[0]).toMatchObject({
			url: 'https://api.stripe.com/v1/customers/cus_1',
			method: 'POST',
			body: { email: 'new@desk.com' }
		});
	});
});
