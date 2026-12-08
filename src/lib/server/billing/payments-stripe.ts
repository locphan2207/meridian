/**
 * Stripe, driven from this server over its REST API.
 *
 * No SDK, for the reason `identity-gcp.ts` calls Identity Platform's REST
 * endpoints by hand: everything this app needs is four form-encoded `POST`s and
 * one HMAC, and a dependency that ships a retry policy, a telemetry client and a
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

import { billingConfig } from './config';
import { readStripeEvent } from './event';
import { BillingError } from './ports';
import type { Payments } from './ports';

const API = 'https://api.stripe.com/v1';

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

	let response: Response;
	try {
		response = await fetch(`${API}${path}`, {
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

		async checkoutUrl({ customerId, uid, successUrl, cancelUrl }) {
			const { priceId } = billingConfig();

			const session = await call<{ url?: string }>('/checkout/sessions', {
				body: form({
					mode: 'subscription',
					customer: customerId,
					line_items: [{ price: priceId, quantity: 1 }],
					success_url: successUrl,
					cancel_url: cancelUrl,
					client_reference_id: uid,
					// Stamped on the subscription itself, so every later webhook about
					// it carries the uid even though the customer id is what resolves it.
					subscription_data: { metadata: { uid } },
					// Without this, a second click after an abandoned checkout can leave
					// a customer with two active subscriptions for the same product.
					// Stripe refuses the second one when this is set.
					allow_promotion_codes: false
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

		async portalUrl({ customerId, returnUrl }) {
			const session = await call<{ url?: string }>('/billing_portal/sessions', {
				body: form({ customer: customerId, return_url: returnUrl })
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
			return readStripeEvent({ raw, signature, secret: billingConfig().webhookSecret, now });
		}
	} satisfies Payments;
}
