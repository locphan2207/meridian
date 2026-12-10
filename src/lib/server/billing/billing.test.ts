/**
 * The billing operations, against the in-memory drivers.
 *
 * No network, no Stripe account, no tunnel forwarding webhooks to a laptop. The
 * operations take a session and a raw body, so the whole lifecycle — subscribe,
 * be served, lapse, be refused — runs in the same process as the pure tests.
 * That is the entire reason `ports.ts` exists.
 *
 * The properties under test are the ones that cost money or give the product
 * away if they are wrong:
 *
 * - a forged webhook grants nothing
 * - a *stale* webhook cannot revive a subscription that was cancelled after it
 * - reaching `success_url` is not what grants access; a signed event is
 * - the customer-to-account mapping exists before any event can refer to it
 * - deleting an account stops the billing before the record that could is erased
 * - a deployment that sells nothing withholds nothing
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

// The tape seeds a new account's watchlist and is a live upstream read.
// Stubbed so the suite stays offline, exactly as `accounts.test.ts` does.
vi.mock('$lib/server/tape', () => ({
	screenerUniverse: vi.fn(async (limit: number) =>
		['NVDA', 'AAPL', 'MSFT'].slice(0, limit).map((symbol) => ({
			symbol,
			name: symbol,
			px: 1,
			pct: 0,
			marketCap: 1,
			sector: '',
			industry: ''
		}))
	)
}));

const { setDrivers, accounts: drivers } = await import('$lib/server/accounts/drivers');
const { memoryIdentity } = await import('$lib/server/accounts/identity-memory');
const { memoryStore } = await import('$lib/server/accounts/store-memory');
const { sessionCookieName } = await import('$lib/server/accounts/session');
const { resetThrottles } = await import('$lib/server/accounts/throttle');
const accountOps = await import('$lib/server/accounts');

const { setPayments } = await import('./drivers');
const { memoryPayments, MEMORY_WEBHOOK_SECRET } = await import('./payments-memory');
const { resetBillingConfig } = await import('./config');
const { resetOfferConfig } = await import('./offer');
const { resetPlanMemo } = await import('./entitlements');
const { signPayload } = await import('./signature');
const billing = await import('./index');

import type { Payments } from './ports';
import type { Session } from '$lib/server/accounts/ports';

/* ---- Harness ------------------------------------------------------------ */

function jar() {
	const store = new Map<string, string>();
	const cookies = {
		get: (name: string) => store.get(name),
		getAll: () => [...store].map(([name, value]) => ({ name, value })),
		set: (name: string, value: string) => store.set(name, value),
		delete: (name: string) => store.delete(name),
		serialize: () => ''
	} as unknown as Cookies;

	return { cookies, store };
}

const ACCOUNT = { fullName: 'Ada Lovelace', email: 'ada@desk.com', password: 'analytical1engine' };

/** Signs someone up and hands back their uid and verified session. */
async function signedUp(email = ACCOUNT.email) {
	const { cookies, store } = jar();
	const caller = { cookies, ip: '198.51.100.7' };
	const account = await accountOps.signUp({ ...ACCOUNT, email }, caller);

	const raw = store.get(sessionCookieName()) ?? '';
	const session = await drivers().identity.verifySession(raw, false);

	return { uid: account.user.uid, session: session as Session, caller };
}

/**
 * Ahead of the wall clock, deliberately.
 *
 * Checkout settles through the memory driver stamped `Date.now()`, and every
 * event delivered afterwards has to be *newer* than that or `supersedes` will
 * correctly drop it as stale. A fixed date in the past would make this suite
 * test the ordering guard by accident and nothing else.
 */
const NOW = Date.now() + 60_000;

/** A checkout body as the upgrade sheet sends it. */
const MONTHLY = { interval: 'month', returnTo: '/terminal/NVDA/earnings' } as const;

/** A Stripe `customer.subscription.*` body, as Stripe would send it. */
function eventBody(input: {
	type?: string;
	customerId: string;
	subscriptionId?: string;
	status: string;
	at: number;
	cancelAtPeriodEnd?: boolean;
	uid?: string;
}): string {
	return JSON.stringify({
		id: `evt_${input.at}`,
		type: input.type ?? 'customer.subscription.updated',
		created: Math.floor(input.at / 1000),
		data: {
			object: {
				id: input.subscriptionId ?? 'sub_test',
				customer: input.customerId,
				status: input.status,
				cancel_at_period_end: input.cancelAtPeriodEnd ?? false,
				current_period_end: Math.floor((input.at + 30 * 86_400_000) / 1000),
				...(input.uid ? { metadata: { uid: input.uid } } : {})
			}
		}
	});
}

/** Delivers a body the way Stripe would, correctly signed. */
async function deliver(body: string, at = NOW) {
	await billing.handleWebhook(body, signPayload(body, MEMORY_WEBHOOK_SECRET, at), at);
}

const planOf = async (uid: string) =>
	billing.entitlementsFor((await drivers().store.read(uid))?.subscription).plan;

/** The customer id checkout recorded for an account. */
const customerOf = async (uid: string) =>
	(await drivers().store.read(uid))?.subscription?.customerId;

beforeEach(() => {
	setDrivers({ identity: memoryIdentity(), store: memoryStore() });
	setPayments(memoryPayments());
	resetThrottles();
	resetPlanMemo();

	process.env.BILLING_DRIVER = 'memory';
	delete process.env.STRIPE_WEBHOOK_SECRET;
	delete process.env.LAUNCH_OFFER;
	delete process.env.LAUNCH_OFFER_UNTIL;
	resetBillingConfig();
	resetOfferConfig();
});

/* ---- Checkout ------------------------------------------------------------ */

describe('startCheckout', () => {
	it('refuses without a session', async () => {
		await expect(billing.startCheckout(null)).rejects.toMatchObject({ status: 401 });
	});

	/*
	 * The mapping has to exist before any webhook can refer to it. Learning it
	 * from `checkout.session.completed` instead leaves a window where
	 * `customer.subscription.created` names a customer nothing can resolve, and
	 * the subscription is silently dropped.
	 */
	it('records the customer before sending anyone to pay', async () => {
		const { uid } = await signedUp();
		expect(await customerOf(uid)).toBeUndefined();

		await billing.startCheckout((await signedUp('two@desk.com')).session, MONTHLY);
		const { session, uid: mine } = await signedUp('three@desk.com');
		await billing.startCheckout(session, MONTHLY);

		expect(await customerOf(mine)).toBeTruthy();
	});

	/*
	 * A second checkout opens a second subscription against the same customer and
	 * bills for both.
	 */
	it('refuses when the account is already Plus', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		expect(await planOf(uid)).toBe('plus');

		await expect(billing.startCheckout(session, MONTHLY)).rejects.toMatchObject({
			status: 409,
			code: 'already_subscribed'
		});
	});

	it('throttles a script clicking Upgrade in a loop', async () => {
		const { session } = await signedUp();
		// `Throttled` carries no `code` of its own — that is added when it becomes
		// a response — so the class name is what identifies it here.
		const outcomes = await Promise.all(
			Array.from({ length: 12 }, () =>
				billing.startCheckout(session, MONTHLY).then(
					() => 'ok',
					(e: Error) => e.name
				)
			)
		);
		expect(outcomes).toContain('Throttled');
	});
});

/* ---- Webhooks ------------------------------------------------------------ */

describe('handleWebhook', () => {
	it('refuses a body that is not signed', async () => {
		const { uid } = await signedUp();
		const body = eventBody({ customerId: `cus_memory_${uid}`, status: 'active', at: NOW });

		await expect(billing.handleWebhook(body, 't=1,v1=deadbeef', NOW)).rejects.toMatchObject({
			status: 400,
			code: 'bad_signature'
		});
		expect(await planOf(uid)).toBe('free');
	});

	/*
	 * The forgery that matters: a real customer id, a real event shape, a real
	 * status — and no valid signature.
	 */
	it('grants nothing on a forged upgrade', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		await deliver(eventBody({ customerId: (await customerOf(uid))!, status: 'canceled', at: NOW }));
		expect(await planOf(uid)).toBe('free');

		const forged = eventBody({ customerId: (await customerOf(uid))!, status: 'active', at: NOW + 1000 });
		await expect(
			billing.handleWebhook(forged, signPayload(forged, 'whsec_attacker', NOW + 1000), NOW + 1000)
		).rejects.toMatchObject({ code: 'bad_signature' });

		expect(await planOf(uid)).toBe('free');
	});

	it('drives the subscription lifecycle', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		const customerId = (await customerOf(uid))!;

		expect(await planOf(uid)).toBe('plus');

		// Renewal fails; Stripe is still retrying, so the product keeps serving.
		await deliver(eventBody({ customerId, status: 'past_due', at: NOW + 1000 }), NOW + 1000);
		expect(await planOf(uid)).toBe('plus');

		// Retries exhausted.
		await deliver(eventBody({ customerId, status: 'unpaid', at: NOW + 2000 }), NOW + 2000);
		expect(await planOf(uid)).toBe('free');

		// Paid again.
		await deliver(eventBody({ customerId, status: 'active', at: NOW + 3000 }), NOW + 3000);
		expect(await planOf(uid)).toBe('plus');

		await deliver(
			eventBody({
				type: 'customer.subscription.deleted',
				customerId,
				status: 'canceled',
				at: NOW + 4000
			}),
			NOW + 4000
		);
		expect(await planOf(uid)).toBe('free');
	});

	/*
	 * Cancelling in the portal leaves the subscription `active` with
	 * `cancel_at_period_end` set. Someone who paid for the month keeps the month.
	 */
	it('keeps serving a subscription cancelled at period end', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		const customerId = (await customerOf(uid))!;

		await deliver(
			eventBody({ customerId, status: 'active', cancelAtPeriodEnd: true, at: NOW + 1000 }),
			NOW + 1000
		);

		expect(await planOf(uid)).toBe('plus');
		expect(billing.subscriptionFor((await drivers().store.read(uid))?.subscription)).toMatchObject({
			status: 'active',
			cancelAtPeriodEnd: true
		});
	});

	/*
	 * Stripe delivers out of order. Without the guard, a late `updated` overwrites
	 * the `deleted` that came after it and a cancelled account is served again.
	 */
	it('refuses a stale event that would revive a cancelled subscription', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		const customerId = (await customerOf(uid))!;

		await deliver(
			eventBody({
				type: 'customer.subscription.deleted',
				customerId,
				status: 'canceled',
				at: NOW + 5000
			}),
			NOW + 5000
		);
		expect(await planOf(uid)).toBe('free');

		// Genuine, correctly signed, and older than what we already applied.
		await deliver(eventBody({ customerId, status: 'active', at: NOW + 2000 }), NOW + 2000);
		expect(await planOf(uid)).toBe('free');
	});

	/* Stripe retries anything it does not get a 2xx for. */
	it('is idempotent under redelivery', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		const customerId = (await customerOf(uid))!;

		const body = eventBody({ customerId, status: 'active', at: NOW + 1000 });
		await deliver(body, NOW + 1000);
		await deliver(body, NOW + 1000);
		await deliver(body, NOW + 1000);

		expect(await planOf(uid)).toBe('plus');
	});

	it('ignores an event for a customer with no account, without throwing', async () => {
		await expect(
			deliver(eventBody({ customerId: 'cus_someone_else', status: 'active', at: NOW }))
		).resolves.toBeUndefined();
	});

	/*
	 * Most of what a Stripe account emits has nothing to do with us, and every
	 * one of those still has to be acknowledged or Stripe retries it for days.
	 */
	it('accepts an event type it does not act on', async () => {
		const body = JSON.stringify({
			id: 'evt_x',
			type: 'invoice.paid',
			created: Math.floor(NOW / 1000),
			data: { object: {} }
		});
		await expect(deliver(body)).resolves.toBeUndefined();
	});

	/* A status we cannot recognise must cost access, never grant it. */
	it('ignores a subscription carrying an unknown status', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		const customerId = (await customerOf(uid))!;

		await deliver(eventBody({ customerId, status: 'transcended', at: NOW + 1000 }), NOW + 1000);

		// Unreadable, so the stored record is left exactly as it was.
		expect(await planOf(uid)).toBe('plus');
	});
});

/* ---- The gate ------------------------------------------------------------ */

const locals = (session: Session | null, poster = false): App.Locals => ({ session, poster, preview: null });

describe('requireFeature', () => {
	it('refuses a signed-out caller', async () => {
		await expect(billing.requireFeature(locals(null), 'earnings')).rejects.toMatchObject({
			status: 402,
			code: 'payment_required'
		});
	});

	it('refuses a free account and names what is behind the wall', async () => {
		const { session } = await signedUp();
		await expect(billing.requireFeature(locals(session), 'earnings')).rejects.toMatchObject({
			status: 402,
			message: expect.stringContaining('income statement')
		});
	});

	it('serves a Plus account every feature', async () => {
		const { session } = await signedUp();
		await billing.startCheckout(session, MONTHLY);

		for (const feature of ['earnings', 'ownership', 'macro', 'congress', 'notes', 'lists'] as const) {
			await expect(billing.requireFeature(locals(session), feature)).resolves.toBeUndefined();
		}
	});

	it('closes again when the subscription lapses, without waiting out the memo', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		await expect(billing.requireFeature(locals(session), 'earnings')).resolves.toBeUndefined();

		await deliver(
			eventBody({ customerId: (await customerOf(uid))!, status: 'canceled', at: NOW + 9000 }),
			NOW + 9000
		);

		await expect(billing.requireFeature(locals(session), 'earnings')).rejects.toMatchObject({ status: 402 });
	});

	it('answers a 402 in the repo\'s shape, with source plus', async () => {
		let response: Response | undefined;
		try {
			await billing.requireFeature(locals(null), 'congress');
		} catch (e) {
			response = billing.billingFailure(e);
		}
		expect(response!.status).toBe(402);
		expect(response!.headers.get('Cache-Control')).toBe('no-store, private');
		expect(await response!.json()).toEqual({
			error: 'Congress member pages are part of Meridian Plus',
			source: 'plus',
			status: 402,
			code: 'payment_required'
		});
	});
});

describe('access', () => {
	it('gives a signed-out caller the slice, without a store read', async () => {
		const read = vi.spyOn(drivers().store, 'read');
		expect(await billing.access(locals(null), 'ownership')).toBe('preview');
		expect(read).not.toHaveBeenCalled();
		read.mockRestore();
	});

	it('gives a free account the slice and a Plus account the whole', async () => {
		const { session } = await signedUp();
		expect(await billing.access(locals(session), 'macro')).toBe('preview');
		await billing.startCheckout(session, MONTHLY);
		expect(await billing.access(locals(session), 'macro')).toBe('whole');
	});

	it('reads the plan once a minute per reader, not once a request', async () => {
		const { session } = await signedUp();
		const read = vi.spyOn(drivers().store, 'read');
		await billing.access(locals(session), 'earnings');
		await billing.access(locals(session), 'ownership');
		await billing.access(locals(session), 'earnings');
		expect(read).toHaveBeenCalledTimes(1);
		read.mockRestore();
	});

	it('gives the poster\'s token the four market features and never notes or lists', async () => {
		for (const feature of ['earnings', 'ownership', 'macro', 'congress'] as const) {
			expect(await billing.access(locals(null, true), feature)).toBe('whole');
		}
		expect(await billing.access(locals(null, true), 'notes')).toBe('preview');
		expect(await billing.access(locals(null, true), 'lists')).toBe('preview');
	});

	it('marks a gated answer private, and not to be reused, while billing is on', () => {
		// A plan changes: a slice the browser held would outlive the upgrade (#364).
		expect(billing.gatedCache(locals(null), { maxAge: 60, swr: 600 })).toEqual({ maxAge: 0, swr: 0, private: true });
	});
});

/* ---- A deployment that sells nothing ------------------------------------- */

describe('with no payment provider configured', () => {
	beforeEach(() => {
		process.env.BILLING_DRIVER = 'off';
		resetBillingConfig();
	});

	/*
	 * There is no checkout page, so nobody can become Plus. Gating here would not
	 * be a paywall — it would be a feature that stopped working on `git clone`.
	 */
	it('gates nothing, for anyone, signed in or not', async () => {
		const { session } = await signedUp();
		await expect(billing.requireFeature(locals(session), 'earnings')).resolves.toBeUndefined();
		await expect(billing.requireFeature(locals(null), 'congress')).resolves.toBeUndefined();
		expect(await billing.access(locals(null), 'ownership')).toBe('whole');
		// And says so to the edge: the same answer for everyone is `public`.
		expect(billing.gatedCache(locals(null), { maxAge: 60 }).private).toBe(false);
	});

	it('reports every feature, on the free plan, and says it is not billable', () => {
		const view = billing.entitlementsFor(undefined);
		expect(view.billable).toBe(false);
		expect(view.plan).toBe('free');
		expect(view.features).toContain('earnings');
		expect(view.lists).toBe(10);
	});

	it('leaves account deletion alone', async () => {
		const { session } = await signedUp();
		await expect(billing.stopBillingForDeletion(session)).resolves.toBeUndefined();
	});
});

/* ---- Deletion ------------------------------------------------------------ */

describe('stopBillingForDeletion', () => {
	/*
	 * The customer id lives in the record that deletion erases. If the charges
	 * are not stopped first there is nothing left that can reach the portal to
	 * stop them later.
	 */
	it('cancels the subscription at the provider', async () => {
		const cancelSubscription = vi.fn(async (_subscriptionId: string) => {});
		const base = memoryPayments();
		setPayments({ ...base, cancelSubscription } satisfies Payments);

		const { session } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		await billing.stopBillingForDeletion(session);

		expect(cancelSubscription).toHaveBeenCalledOnce();
		expect(cancelSubscription.mock.calls[0]?.[0]).toMatch(/^sub_memory_/);
	});

	it('does nothing for an account that never subscribed', async () => {
		const cancelSubscription = vi.fn(async (_subscriptionId: string) => {});
		setPayments({ ...memoryPayments(), cancelSubscription } satisfies Payments);

		const { session } = await signedUp();
		await billing.stopBillingForDeletion(session);

		expect(cancelSubscription).not.toHaveBeenCalled();
	});
});

/* ---- The portal ---------------------------------------------------------- */

describe('openPortal', () => {
	it('refuses without a session', async () => {
		await expect(billing.openPortal(null)).rejects.toMatchObject({ status: 401 });
	});

	it('refuses an account that has never subscribed', async () => {
		const { session } = await signedUp();
		await expect(billing.openPortal(session)).rejects.toMatchObject({
			status: 404,
			code: 'no_subscription'
		});
	});

	it('opens once there is a customer to manage', async () => {
		const { session } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		await expect(billing.openPortal(session)).resolves.toMatchObject({ url: expect.any(String) });
	});
});

/* ---- #358: two prices, the trial, the card ------------------------------- */

const { MEMORY_PRICES } = await import('./payments-memory');
const { plusTerms } = await import('./terms');

/** A subscription event naming a price, a trial and an end, as Stripe sends it. */
function fullBody(input: {
	type?: string;
	customerId: string;
	status: string;
	at: number;
	priceId?: string;
	interval?: string;
	trialEnd?: number;
	endedAt?: number;
}): string {
	return JSON.stringify({
		id: `evt_${input.at}_full`,
		type: input.type ?? 'customer.subscription.updated',
		created: Math.floor(input.at / 1000),
		data: {
			object: {
				id: 'sub_full',
				object: 'subscription',
				customer: input.customerId,
				status: input.status,
				cancel_at_period_end: false,
				trial_end: input.trialEnd ? Math.floor(input.trialEnd / 1000) : null,
				ended_at: input.endedAt ? Math.floor(input.endedAt / 1000) : null,
				items: {
					data: [
						{
							current_period_end: Math.floor((input.at + 30 * 86_400_000) / 1000),
							price: { id: input.priceId ?? MEMORY_PRICES.month, recurring: { interval: input.interval ?? 'month' } }
						}
					]
				}
			}
		}
	});
}

/** A `customer.updated`, with or without a default payment method. */
function customerBody(customerId: string, at: number, card: boolean): string {
	return JSON.stringify({
		id: `evt_${at}_cus`,
		type: 'customer.updated',
		created: Math.floor(at / 1000),
		data: {
			object: {
				id: customerId,
				object: 'customer',
				invoice_settings: { default_payment_method: card ? 'pm_card_visa' : null }
			}
		}
	});
}

const stored = async (uid: string) => (await drivers().store.read(uid))!;

describe('startCheckout (#358)', () => {
	it.each([undefined, 'weekly', 'MONTH', 1])('refuses interval %s with a 422 naming interval', async (interval) => {
		const { session } = await signedUp();
		await expect(billing.startCheckout(session, { interval, returnTo: '/macro' })).rejects.toMatchObject({
			name: 'InvalidInput',
			field: 'interval'
		});
		// Nothing was created on the way to the refusal.
		expect((await stored(session.uid)).subscription).toBeUndefined();
	});

	it('answers the 422 in the repo\'s shape', async () => {
		const { session } = await signedUp();
		const response = await billing
			.startCheckout(session, { interval: 'fortnight' })
			.then(() => new Response(), billing.billingFailure);
		expect(response.status).toBe(422);
		expect(await response.json()).toMatchObject({ status: 422, field: 'interval', code: 'interval_invalid' });
	});

	it.each(['month', 'year'] as const)('subscribes on the %sly price, returning to the welcome page', async (interval) => {
		const { session, uid } = await signedUp();
		const { url } = await billing.startCheckout(session, { interval, returnTo: '/politicians/P000197' });
		// The memory driver sends the browser straight to `success_url`.
		expect(url).toBe('http://localhost:5173/plus/welcome?return=%2Fpoliticians%2FP000197');
		expect((await stored(uid)).subscription).toMatchObject({
			status: 'active',
			interval,
			priceId: MEMORY_PRICES[interval]
		});
	});

	it('hands Stripe a same-site path or /terminal, never a URL', async () => {
		const checkoutUrl = vi.fn(memoryPayments().checkoutUrl);
		setPayments({ ...memoryPayments(), checkoutUrl } satisfies Payments);
		const { session } = await signedUp();

		await billing.startCheckout(session, { interval: 'month', returnTo: 'https://evil.example/' });
		expect(checkoutUrl.mock.calls[0][0]).toMatchObject({
			successUrl: 'http://localhost:5173/plus/welcome?return=%2Fterminal',
			cancelUrl: 'http://localhost:5173/terminal?checkout=closed'
		});
	});

	it('cancels back to the page the sheet opened on', async () => {
		const checkoutUrl = vi.fn(memoryPayments().checkoutUrl);
		setPayments({ ...memoryPayments(), checkoutUrl } satisfies Payments);
		const { session } = await signedUp();

		await billing.startCheckout(session, { interval: 'year', returnTo: '/terminal/nvda/earnings' });
		expect(checkoutUrl.mock.calls[0][0]).toMatchObject({
			interval: 'year',
			cancelUrl: 'http://localhost:5173/terminal/NVDA/earnings?checkout=closed'
		});
	});

	it('refuses a trialing account with 409 — it keeps Plus through the portal', async () => {
		const { session, uid } = await signedUp();
		await billing.startTrial(uid);
		await expect(billing.startCheckout(session, MONTHLY)).rejects.toMatchObject({
			status: 409,
			code: 'already_subscribed'
		});
	});
});

describe('startTrial (#358, for #366)', () => {
	it('stores a 90-day trial on the monthly price and trialUsedAt in the same write', async () => {
		const { uid } = await signedUp();
		const put = vi.spyOn(drivers().store, 'putSubscription');

		const view = await billing.startTrial(uid, 1_000);

		expect(put).toHaveBeenLastCalledWith(uid, expect.objectContaining({ status: 'trialing' }), { trialUsedAt: 1_000 });
		const account = await stored(uid);
		expect(account.trialUsedAt).toBe(1_000);
		expect(account.subscription).toMatchObject({
			status: 'trialing',
			interval: 'month',
			priceId: MEMORY_PRICES.month,
			cardOnFile: false
		});
		const days = (account.subscription!.trialEnd! - account.subscription!.updatedAt) / 86_400_000;
		expect(days).toBe(90);
		expect(view).toMatchObject({ status: 'trialing', interval: 'month', cardOnFile: false });
		expect(await planOf(uid)).toBe('plus');
	});

	it('gives one trial an account: a second call creates nothing', async () => {
		const { uid } = await signedUp();
		const createTrial = vi.fn(memoryPayments().createTrial);
		setPayments({ ...memoryPayments(), createTrial } satisfies Payments);

		await billing.startTrial(uid);
		await billing.startTrial(uid);
		expect(createTrial).toHaveBeenCalledOnce();
	});

	it('creates none for an account that has held a subscription', async () => {
		const { session, uid } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		const createTrial = vi.fn(memoryPayments().createTrial);
		setPayments({ ...memoryPayments(), createTrial } satisfies Payments);

		await billing.startTrial(uid);
		expect(createTrial).not.toHaveBeenCalled();
	});

	it('writes nothing when the provider fails, so the account stays Free', async () => {
		const { uid } = await signedUp();
		setPayments({
			...memoryPayments(),
			createTrial: async () => {
				throw new billing.BillingError(503, 'Payments are unavailable — try again', 'stripe_unreachable');
			}
		} satisfies Payments);

		await expect(billing.startTrial(uid)).rejects.toMatchObject({ status: 503 });
		const account = await stored(uid);
		expect(account.trialUsedAt).toBeUndefined();
		expect(await planOf(uid)).toBe('free');
	});

	it('lets the webhook for the same trial land on it as an update', async () => {
		const { uid } = await signedUp();
		await billing.startTrial(uid);
		const customerId = (await customerOf(uid))!;

		const trialEnd = NOW + 90 * 86_400_000;
		await deliver(fullBody({ type: 'customer.subscription.created', customerId, status: 'trialing', at: NOW, trialEnd }));
		expect((await stored(uid)).subscription).toMatchObject({ status: 'trialing', trialEnd: Math.floor(trialEnd / 1000) * 1000 });
		expect((await stored(uid)).trialUsedAt).toBeDefined();
	});
});

describe('handleWebhook (#358 fields)', () => {
	async function trialing() {
		const { session, uid } = await signedUp();
		await billing.startTrial(uid);
		return { session, uid, customerId: (await customerOf(uid))! };
	}

	it('stores trial_end, ended_at, interval and the price', async () => {
		const { uid, customerId } = await trialing();
		const trialEnd = NOW + 10 * 86_400_000;
		const endedAt = NOW + 1_000;

		await deliver(fullBody({ customerId, status: 'trialing', at: NOW, trialEnd, interval: 'month' }));
		expect((await stored(uid)).subscription).toMatchObject({
			trialEnd: Math.floor(trialEnd / 1000) * 1000,
			interval: 'month',
			priceId: MEMORY_PRICES.month
		});

		await deliver(
			fullBody({
				type: 'customer.subscription.deleted',
				customerId,
				status: 'canceled',
				at: NOW + 2_000,
				endedAt,
				priceId: MEMORY_PRICES.year,
				interval: 'year'
			}),
			NOW + 2_000
		);
		expect((await stored(uid)).subscription).toMatchObject({
			status: 'canceled',
			endedAt: Math.floor(endedAt / 1000) * 1000,
			interval: 'year'
		});
		expect((await stored(uid)).subscription).not.toHaveProperty('trialEnd');
	});

	it('stores no interval for a price that is neither configured price', async () => {
		const { uid, customerId } = await trialing();
		await deliver(fullBody({ customerId, status: 'active', at: NOW, priceId: 'price_made_by_hand', interval: 'month' }));
		const subscription = (await stored(uid)).subscription!;
		expect(subscription.priceId).toBe('price_made_by_hand');
		expect(subscription).not.toHaveProperty('interval');
	});

	it('stores cardOnFile from customer.updated, and /api/me reports it', async () => {
		const { uid, customerId } = await trialing();
		await deliver(customerBody(customerId, NOW, true));

		const account = await stored(uid);
		expect(account.subscription).toMatchObject({ cardOnFile: true, cardUpdatedAt: Math.floor(NOW / 1000) * 1000 });
		const view = accountOps.toAccount(account, 0);
		expect(view.subscription).toMatchObject({ status: 'trialing', interval: 'month', cardOnFile: true });
		expect(view.subscription?.trialEnd).toEqual(expect.any(Number));
		// What the browser never sees.
		expect(view.subscription).not.toHaveProperty('priceId');
		expect(view.subscription).not.toHaveProperty('customerId');
	});

	it('keeps the card when a subscription event lands after it, and the reverse', async () => {
		const { uid, customerId } = await trialing();
		await deliver(customerBody(customerId, NOW, true));
		await deliver(fullBody({ customerId, status: 'active', at: NOW }));
		expect((await stored(uid)).subscription).toMatchObject({ status: 'active', cardOnFile: true });

		// A subscription event stamped later does not make an older card event stale…
		await deliver(fullBody({ customerId, status: 'active', at: NOW + 5_000 }), NOW + 5_000);
		await deliver(customerBody(customerId, NOW + 1_000, false), NOW + 1_000);
		expect((await stored(uid)).subscription).toMatchObject({ status: 'active', cardOnFile: false });
	});

	it('drops a stale card event, and a redelivered one changes nothing', async () => {
		const { uid, customerId } = await trialing();
		await deliver(customerBody(customerId, NOW + 2_000, true), NOW + 2_000);
		await deliver(customerBody(customerId, NOW, false));
		expect((await stored(uid)).subscription?.cardOnFile).toBe(true);
		await deliver(customerBody(customerId, NOW + 2_000, true), NOW + 2_000);
		expect((await stored(uid)).subscription?.cardOnFile).toBe(true);
	});

	it('ignores customer.updated for a customer with no account, and acknowledges trial_will_end', async () => {
		await expect(deliver(customerBody('cus_nobody', NOW, true))).resolves.toBeUndefined();
		const body = JSON.stringify({ id: 'evt_t', type: 'customer.subscription.trial_will_end', created: 1, data: { object: {} } });
		await expect(deliver(body)).resolves.toBeUndefined();
	});

	it('refuses a forged customer.updated', async () => {
		const { uid, customerId } = await trialing();
		const body = customerBody(customerId, NOW, true);
		await expect(billing.handleWebhook(body, signPayload(body, 'whsec_forged', NOW), NOW)).rejects.toMatchObject({
			status: 400
		});
		expect((await stored(uid)).subscription?.cardOnFile).toBe(false);
	});
});

describe('openPortal (#358)', () => {
	it('returns to Account › Plan & billing, with or without the card flow', async () => {
		const portalUrl = vi.fn(memoryPayments().portalUrl);
		setPayments({ ...memoryPayments(), portalUrl } satisfies Payments);
		const { session } = await signedUp();
		await billing.startCheckout(session, MONTHLY);

		await billing.openPortal(session);
		await billing.openPortal(session, { flow: 'payment_method_update' });
		expect(portalUrl.mock.calls[0][0]).toEqual({
			customerId: expect.any(String),
			returnUrl: 'http://localhost:5173/account#billing'
		});
		expect(portalUrl.mock.calls[1][0]).toMatchObject({ flow: 'payment_method_update' });
	});

	it.each(['cancel', '', null, 7])('refuses flow %s with a 422 naming flow', async (flow) => {
		const { session } = await signedUp();
		await billing.startCheckout(session, MONTHLY);
		await expect(billing.openPortal(session, { flow })).rejects.toMatchObject({ name: 'InvalidInput', field: 'flow' });
	});
});

describe('plusTerms (#358)', () => {
	it('answers the memory driver\'s prices, USD 200 and 2000', async () => {
		expect(await plusTerms()).toEqual({
			billable: true,
			prices: { month: { amount: 200, currency: 'usd' }, year: { amount: 2000, currency: 'usd' } }
		});
	});

	it('leaves prices out when the read fails — never a literal', async () => {
		setPayments({
			...memoryPayments(),
			prices: async () => {
				throw new billing.BillingError(502, 'Prices are unavailable', 'stripe_price');
			}
		} satisfies Payments);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await plusTerms()).toEqual({ billable: true });
		warn.mockRestore();
	});

	it('is billable: false and carries no prices while billing is off', async () => {
		process.env.BILLING_DRIVER = 'off';
		resetBillingConfig();
		expect(await plusTerms()).toEqual({ billable: false });
	});
});

describe('the account email follows onto the customer (#358)', () => {
	it('updates the customer when a change-email link is applied, and only then', async () => {
		const updateCustomerEmail = vi.fn(async (_c: string, _e: string) => {});
		setPayments({ ...memoryPayments(), updateCustomerEmail } satisfies Payments);
		const { session, caller } = await signedUp();
		await billing.startCheckout(session, MONTHLY);

		const identity = drivers().identity as ReturnType<typeof memoryIdentity>;
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		const confirm = identity.mintActionCode({ mode: 'verifyEmail', email: ACCOUNT.email })!;
		await accountOps.applyActionCode({ mode: 'verifyEmail', oobCode: confirm }, caller);
		// A confirmation does not change the address: nothing to follow.
		expect(updateCustomerEmail).not.toHaveBeenCalled();

		const change = identity.mintActionCode({ mode: 'verifyAndChangeEmail', email: ACCOUNT.email, to: 'ada@engine.org' })!;
		await accountOps.applyActionCode({ mode: 'verifyAndChangeEmail', oobCode: change }, caller);
		log.mockRestore();

		expect(updateCustomerEmail).toHaveBeenCalledWith(await customerOf(session.uid), 'ada@engine.org');
	});

	it('never fails the change when the provider does', async () => {
		setPayments({
			...memoryPayments(),
			updateCustomerEmail: async () => {
				throw new Error('down');
			}
		} satisfies Payments);
		const { session, caller } = await signedUp();
		await billing.startCheckout(session, MONTHLY);

		const identity = drivers().identity as ReturnType<typeof memoryIdentity>;
		const quiet = [vi.spyOn(console, 'info'), vi.spyOn(console, 'error')].map((s) => s.mockImplementation(() => {}));
		const change = identity.mintActionCode({ mode: 'verifyAndChangeEmail', email: ACCOUNT.email, to: 'ada@engine.org' })!;
		await expect(
			accountOps.applyActionCode({ mode: 'verifyAndChangeEmail', oobCode: change }, caller)
		).resolves.toMatchObject({ email: 'ada@engine.org' });
		quiet.forEach((s) => s.mockRestore());
	});
});

describe('the launch offer (#366)', () => {
	const offer = (on: string | undefined, until?: string) => {
		if (on === undefined) delete process.env.LAUNCH_OFFER;
		else process.env.LAUNCH_OFFER = on;
		if (until === undefined) delete process.env.LAUNCH_OFFER_UNTIL;
		else process.env.LAUNCH_OFFER_UNTIL = until;
		resetOfferConfig();
	};
	const quiet = () => [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn')].map((s) => s.mockImplementation(() => {}));
	const FUTURE = '2099-12-31';
	const PAST = '2020-01-01';

	it('puts the offer on the terms only while it runs', async () => {
		const q = quiet();
		offer('on');
		expect((await plusTerms()).offer).toEqual({ trialDays: 90 });
		offer('on', FUTURE);
		expect((await plusTerms()).offer).toEqual({ trialDays: 90, until: FUTURE });
		offer('on', PAST);
		expect((await plusTerms()).offer).toBeUndefined();
		offer(undefined);
		expect((await plusTerms()).offer).toBeUndefined();
		offer('true');
		expect((await plusTerms()).offer).toBeUndefined();
		offer('on', '2027-02-30');
		expect((await plusTerms()).offer).toBeUndefined();
		q.forEach((s) => s.mockRestore());
	});

	it('changes nothing with billing off, LAUNCH_OFFER=on or not', async () => {
		const q = quiet();
		process.env.BILLING_DRIVER = 'off';
		resetBillingConfig();
		offer('on');
		expect(await plusTerms()).toEqual({ billable: false });

		const { cookies } = jar();
		const account = await accountOps.signUp(ACCOUNT, { cookies, ip: '198.51.100.9' });
		expect(account.subscription).toBeUndefined();
		expect((await stored(account.user.uid)).trialOwedAt).toBeUndefined();
		q.forEach((s) => s.mockRestore());
	});

	it('starts the trial at sign-up: an entitled account, trialing, with its end date', async () => {
		const q = quiet();
		offer('on', FUTURE);
		const { cookies } = jar();
		const before = Date.now();
		const account = await accountOps.signUp(ACCOUNT, { cookies, ip: '198.51.100.9' });

		expect(account.subscription).toMatchObject({ status: 'trialing', cardOnFile: false });
		const days = (account.subscription!.trialEnd! - before) / 86_400_000;
		expect(days).toBeGreaterThanOrEqual(90);
		expect(days).toBeLessThan(90.01);
		expect(account.entitlements.plan).toBe('plus');
		expect((await stored(account.user.uid)).trialUsedAt).toBeDefined();
		q.forEach((s) => s.mockRestore());
	});

	it('makes a Free account after the end date', async () => {
		const q = quiet();
		offer('on', PAST);
		const { uid } = await signedUp();
		expect(await planOf(uid)).toBe('free');
		expect((await stored(uid)).trialOwedAt).toBeUndefined();
		q.forEach((s) => s.mockRestore());
	});

	it('never fails a sign-up when Stripe does — Free, logged, retried on the next sign-in', async () => {
		offer('on');
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const down = async () => {
			throw new billing.BillingError(503, 'Payments are unavailable — try again', 'stripe_unreachable');
		};
		setPayments({ ...memoryPayments(), createTrial: down } satisfies Payments);

		const { cookies } = jar();
		const account = await accountOps.signUp(ACCOUNT, { cookies, ip: '198.51.100.9' });
		expect(account.entitlements.plan).toBe('free');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('launch trial did not start'), expect.anything());
		const uid = account.user.uid;
		expect((await stored(uid)).trialUsedAt).toBeUndefined();
		expect((await stored(uid)).trialOwedAt).toBeDefined();

		// Still down: the sign-in succeeds, Free.
		const again = await accountOps.signIn(ACCOUNT, { cookies: jar().cookies, ip: '198.51.100.9' });
		expect(again.entitlements.plan).toBe('free');

		// Back: the next sign-in starts it.
		setPayments(memoryPayments());
		const later = await accountOps.signIn(ACCOUNT, { cookies: jar().cookies, ip: '198.51.100.9' });
		expect(later.subscription).toMatchObject({ status: 'trialing' });
		expect(later.entitlements.plan).toBe('plus');
		log.mockRestore();
		warn.mockRestore();
	});

	it('retries on GET /api/me too, once for a burst of reads', async () => {
		offer('on');
		const q = quiet();
		setPayments({
			...memoryPayments(),
			createTrial: async () => {
				throw new billing.BillingError(503, 'down', 'stripe_unreachable');
			}
		} satisfies Payments);
		const { session } = await signedUp();

		const createTrial = vi.fn(memoryPayments().createTrial);
		setPayments({ ...memoryPayments(), createTrial } satisfies Payments);
		const reads = await Promise.all([1, 2, 3].map(() => accountOps.readAccount(session)));
		expect(createTrial).toHaveBeenCalledOnce();
		for (const r of reads) expect(r.subscription?.status).toBe('trialing');
		q.forEach((s) => s.mockRestore());
	});

	it('does not retry once the offer has ended', async () => {
		offer('on');
		const q = quiet();
		setPayments({
			...memoryPayments(),
			createTrial: async () => {
				throw new billing.BillingError(503, 'down', 'stripe_unreachable');
			}
		} satisfies Payments);
		const { session } = await signedUp();
		setPayments(memoryPayments());
		offer('on', PAST);
		const read = await accountOps.readAccount(session);
		expect(read.entitlements.plan).toBe('free');
		expect(read.subscription?.status).not.toBe('trialing');
		q.forEach((s) => s.mockRestore());
	});

	it('never hands an account made before the offer a trial', async () => {
		const { session } = await signedUp();
		const q = quiet();
		offer('on');
		const createTrial = vi.fn(memoryPayments().createTrial);
		setPayments({ ...memoryPayments(), createTrial } satisfies Payments);
		expect((await accountOps.readAccount(session)).entitlements.plan).toBe('free');
		expect(createTrial).not.toHaveBeenCalled();
		q.forEach((s) => s.mockRestore());
	});

	it('gives one trial an account: a trial that lapsed is not started again', async () => {
		offer('on');
		const q = quiet();
		const { session, uid } = await signedUp();
		const customerId = (await customerOf(uid))!;
		await deliver(eventBody({ customerId, subscriptionId: 'sub_x', status: 'canceled', at: NOW }));
		const createTrial = vi.fn(memoryPayments().createTrial);
		setPayments({ ...memoryPayments(), createTrial } satisfies Payments);
		expect((await accountOps.readAccount(session)).entitlements.plan).toBe('free');
		expect(createTrial).not.toHaveBeenCalled();
		q.forEach((s) => s.mockRestore());
	});
});
