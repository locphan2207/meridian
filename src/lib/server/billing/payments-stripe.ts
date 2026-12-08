/**
 * Stripe, driven from this server over its REST API.
 *
 * No SDK, for the reason `identity-gcp.ts` calls Identity Platform's REST
 * endpoints by hand: everything this app needs is a handful of form-encoded
 * `POST`s, two price reads and one HMAC, and a dependency that ships a retry policy, a telemetry client and a
 * pinned HTTP stack is a large thing to take on for that.
 *
 * ## The browser never talks to Stripe with anything we gave it
 *
 * No publishable key, no client secret, no Elements, no card form. Checkout and
 * the Customer Portal are Stripe-hosted pages; this server asks for a URL and
 * the browser follows it. So Meridian never sees a card number, `/api/*` stays
 * the only origin the page talks to, and PCI scope stays where Stripe's hosted
 * pages put it — which is the same argument that keeps the session in an
 * `httpOnly` cookie rather than in the Firebase SDK's IndexedDB.
 *
 * ## The API version is not pinned here, deliberately
 *
 * Stripe pins each *account* to the version it was created under and only moves
 * it when someone upgrades in the dashboard, so omitting `Stripe-Version` is
 * stable rather than floating. Guessing a version string in source would be the
 * riskier choice — a version that does not exist fails every call. What this
 * does instead is read `current_period_end` from both the places it has lived
 * (the subscription, and its items in later versions), so either answer works.
 */

import { TRIAL_DAYS } from '$lib/domain/billing';
import { priceFacts, subscriptionFacts } from '$lib/domain/stripe';
import { cached } from '$lib/server/cache';
import { billingConfig } from './config';
import { readStripeEvent } from './event';
import { BillingError } from './ports';
import type { Payments, PlusPrices } from './ports';

/** How long a price is held: it changes when the owner edits the dashboard, which is rarely. */
const PRICE_TTL_MS = 3_600_000;


const API = 'https://api.stripe.com/v1';

/** Test seam: the `fetch` this driver calls, so a suite can assert every request body. */
let send: typeof fetch = (...args) => fetch(...args);
export function setStripeFetch(next: typeof fetch | undefined): void {
	send = next ?? ((...args) => fetch(...args));
}

/** Long enough to fail a hung socket, short enough not to hold a handler open. */
const TIMEOUT_MS = 10_000;

/**
 * Flattens into Stripe's bracket notation: `{ metadata: { uid: 'x' } }` becomes
 * `metadata[uid]=x`, and an array becomes `line_items[0][price]=…`.
 *
 * `undefined` values are dropped rather than sent as the string `"undefined"`,
 * which is what a naive encoder does and which Stripe stores verbatim.
 */
function form(input: Record<string, unknown>, prefix = ''): URLSearchParams {
	const params = new URLSearchParams();

	const walk = (value: unknown, key: string): void => {
		if (value === undefined || value === null) return;

		if (Array.isArray(value)) {
			value.forEach((entry, index) => walk(entry, `${key}[${index}]`));
		} else if (typeof value === 'object') {
			for (const [name, entry] of Object.entries(value as Record<string, unknown>)) {
				walk(entry, `${key}[${name}]`);
			}
		} else {
			params.append(key, String(value));
		}
	};

	for (const [name, value] of Object.entries(input)) walk(value, prefix ? `${prefix}[${name}]` : name);
	return params;
}

interface StripeFailure {
	error?: { type?: string; code?: string; message?: string };
}

/**
 * One call.
 *
 * Stripe's own message is logged and not returned. It is written for the
 * integrator — "No such price: price_123" names configuration — and neither half
 * of that belongs in a response to whoever clicked Upgrade.
 */
async function call<T>(
	path: string,
	options: { method?: string; body?: URLSearchParams; idempotencyKey?: string } = {}
): Promise<T> {
	const { secretKey } = billingConfig();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

	const headers: Record<string, string> = {
		Authorization: `Bearer ${secretKey}`,
		'Content-Type': 'application/x-www-form-urlencoded'
	};
	if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

	if (options.body === undefined && (options.method ?? 'POST') === 'GET') delete headers['Content-Type'];

	let response: Response;
	try {
		response = await send(`${API}${path}`, {
			method: options.method ?? 'POST',
			headers,
			body: options.body,
			signal: controller.signal
		});
	} catch (e) {
		const aborted = e instanceof Error && e.name === 'AbortError';
		throw new BillingError(
			503,
			aborted ? 'Payments timed out — try again' : 'Payments are unavailable — try again',
			'stripe_unreachable'
		);
	} finally {
		clearTimeout(timer);
	}

	const payload = (await response.json().catch(() => ({}))) as StripeFailure & T;

	if (!response.ok) {
		console.error(
			`[meridian] stripe ${path} ${response.status}`,
			payload.error?.code ?? payload.error?.type ?? '',
			payload.error?.message ?? ''
		);
		throw new BillingError(
			response.status >= 500 ? 503 : 502,
			'Payments are unavailable — try again',
			'stripe_error'
		);
	}

	return payload;
}

export function stripePayments(): Payments {
	return {
		name: 'stripe',

		async ensureCustomer({ uid, email, displayName, existing }) {
			if (existing) return existing;

			const created = await call<{ id?: string }>('/customers', {
				body: form({
					email,
					name: displayName,
					// The uid is recorded on the customer so that anyone looking at the
					// Stripe dashboard can get back to an account. It is not what the
					// webhook resolves by — see `BillingEvent.uid`.
					metadata: { uid }
				}),
				// Survives a retry after a timeout, which would otherwise leave one
				// account owning two customers and a subscription on the wrong one.
				idempotencyKey: `customer:${uid}`
			});

			if (!created.id) {
				throw new BillingError(502, 'Payments are unavailable — try again', 'stripe_error');
			}
			return created.id;
		},

		async updateCustomerEmail(customerId, email) {
			await call(`/customers/${encodeURIComponent(customerId)}`, { body: form({ email }) });
		},

		async checkoutUrl({ customerId, uid, interval, successUrl, cancelUrl }) {
			const price = billingConfig().prices[interval];

			const session = await call<{ url?: string }>('/checkout/sessions', {
				body: form({
					mode: 'subscription',
					// Opening on the customer is what locks the email: Checkout shows
					// the customer's address and does not let it be changed, so the
					// receipt goes to the account's address (design §4).
					customer: customerId,
					line_items: [{ price, quantity: 1 }],
					success_url: successUrl,
					cancel_url: cancelUrl,
					client_reference_id: uid,
					// Stamped on the subscription itself, so every later webhook about
					// it carries the uid even though the customer id is what resolves it.
					subscription_data: { metadata: { uid } },
					customer_update: { name: 'never' },
					allow_promotion_codes: false
					// No `automatic_tax` (lead, 8 December 2026): Stripe Tax is an
					// optional dashboard step, and turning it on is its own change.
				})
				// No idempotency key: a fresh click after abandoning a checkout is a
				// genuinely new session, and replaying an expired one is worse UX than
				// paying for another API call.
			});

			if (!session.url) {
				throw new BillingError(502, 'Payments are unavailable — try again', 'stripe_error');
			}
			// No `settled`. Reaching `success_url` is not proof of payment — a
			// browser can be pointed at it directly — so the only thing that grants
			// Plus here is a signed `customer.subscription.*` webhook.
			return { url: session.url };
		},

		async createTrial({ customerId, uid }) {
			const { prices } = billingConfig();

			const created = await call<Record<string, unknown>>('/subscriptions', {
				body: form({
					customer: customerId,
					items: [{ price: prices.month }],
					trial_period_days: TRIAL_DAYS,
					// No card is asked for. With none on file at `trial_end`, Stripe
					// cancels rather than invoicing a customer who cannot pay.
					trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
					payment_settings: { save_default_payment_method: 'on_subscription' },
					metadata: { uid }
				}),
				// One trial an account: a retry after a call Stripe completed answers
				// that subscription, never a second.
				idempotencyKey: `trial:${uid}`
			});

			// Our own authenticated call's answer, read by the same mapping as the
			// webhook, stamped with the subscription's `created` so the webhook
			// for it (stamped no earlier) supersedes it or matches it.
			const at = typeof created.created === 'number' ? created.created * 1000 : Date.now();
			const facts = subscriptionFacts(created, at, prices);
			if (!facts) {
				throw new BillingError(502, 'Payments are unavailable — try again', 'stripe_error');
			}
			return { kind: 'subscription', ...facts };
		},

		async prices() {
			const { prices } = billingConfig();
			const read = (interval: 'month' | 'year') =>
				cached(`stripe:price:${prices[interval]}`, { ttl: PRICE_TTL_MS }, async () => {
					const object = await call<unknown>(`/prices/${encodeURIComponent(prices[interval])}`, {
						method: 'GET'
					});
					const facts = priceFacts(object, interval);
					if (!facts) {
						// The id names a price, but not a recurring one at this interval:
						// configuration, said in the log and never printed as a figure.
						console.error(`[meridian] stripe price ${prices[interval]} is not a ${interval}ly recurring price`);
						throw new BillingError(502, 'Prices are unavailable', 'stripe_price');
					}
					return facts;
				});
			const [month, year] = await Promise.all([read('month'), read('year')]);
			return { month, year } satisfies PlusPrices;
		},

		async portalUrl({ customerId, returnUrl, flow }) {
			const session = await call<{ url?: string }>('/billing_portal/sessions', {
				body: form({
					customer: customerId,
					return_url: returnUrl,
					...(flow ? { flow_data: { type: flow } } : {})
				})
			});

			if (!session.url) {
				throw new BillingError(502, 'Payments are unavailable — try again', 'stripe_error');
			}
			return session.url;
		},

		async cancelSubscription(subscriptionId) {
			if (!subscriptionId) return;

			try {
				await call(`/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'DELETE' });
			} catch (e) {
				// A subscription that is already gone is the outcome this asked for.
				// Stripe answers 404 for it, which `call` has already flattened to a
				// 502 — so this re-reads the status rather than the code.
				if (e instanceof BillingError && e.status === 502) return;
				throw e;
			}
		},

		readEvent(raw, signature, now) {
			const { webhookSecret, prices } = billingConfig();
			return readStripeEvent({ raw, signature, secret: webhookSecret, now, prices });
		}
	} satisfies Payments;
}
