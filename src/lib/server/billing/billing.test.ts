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
	resetBillingConfig();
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

const locals = (session: Session | null, poster = false): App.Locals => ({ session, poster });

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

	it('marks a gated answer private while billing is on', () => {
		expect(billing.gatedCache({ maxAge: 60 })).toEqual({ maxAge: 60, private: true });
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
		expect(billing.gatedCache({ maxAge: 60 }).private).toBe(false);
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
