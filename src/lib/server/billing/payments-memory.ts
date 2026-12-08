/**
 * Payments, in this process, for development and tests.
 *
 * It exists so that a clone of this repository can exercise the paywall — click
 * Upgrade, become Plus, open the portal, cancel, watch the features close again —
 * with no Stripe account, no keys and no tunnel forwarding webhooks to a laptop.
 * `npm test` drives the whole subscription lifecycle through it in about a
 * second, which is the entire reason `ports.ts` exists.
 *
 * **It is not a fake protocol.** `readEvent` is the same `readStripeEvent` the
 * real driver uses, verifying a real HMAC over a real Stripe event body. What is
 * substituted is the network, not the wire format — so a test that drives a
 * subscription through this driver is testing the parser that will meet Stripe,
 * rather than a convenient fiction that agrees with the test.
 *
 * ## What it does differently, and says so
 *
 * Checkout settles **in place**. There is no Stripe to call back, so
 * `checkoutUrl` returns the success URL with the subscription it just created
 * attached, and the operations layer applies that through the same function the
 * webhook path uses. The real driver never does this: reaching `success_url`
 * proves someone's browser followed a redirect, not that a card was charged.
 *
 * It refuses to run under `NODE_ENV=production` — see `config.ts`. A deployment
 * that hands out the paid tier to whoever clicks the button, and forgets every
 * subscription at the next revision, is not a thing to discover from a support
 * mail.
 */

import { TRIAL_DAYS } from '$lib/domain/billing';
import type { PlusPriceIds } from '$lib/domain/stripe';
import { billingConfig } from './config';
import { readStripeEvent } from './event';
import type { CheckoutResult, Payments } from './ports';


/**
 * The secret this driver verifies webhooks against when none is configured.
 *
 * A constant is fine precisely because this driver may not run in production:
 * there is nothing here worth forging, and a signature check that could not be
 * satisfied at all would leave the webhook path untestable.
 */
export const MEMORY_WEBHOOK_SECRET = 'whsec_memory';

/** The two periods, as long as the prices this stands in for bill at. */
const PERIOD_MS = { month: 30 * 86_400_000, year: 365 * 86_400_000 } as const;

/**
 * The price ids this driver subscribes to, unless real ones are configured
 * beside it — what a signed test webhook names to be read as monthly or
 * yearly.
 */
export const MEMORY_PRICES: PlusPriceIds = { month: 'price_memory_month', year: 'price_memory_year' };

/** What the memory driver says Plus costs: $2 a month, $20 a year, in cents. */
export const MEMORY_AMOUNTS = { month: 200, year: 2000 } as const;

export function memoryPayments(): Payments {
	let sequence = 0;
	const trials = new Map<string, Awaited<ReturnType<Payments['createTrial']>>>();
	const next = () => `${Date.now().toString(36)}${(sequence++).toString(36)}`;

	const secret = () => billingConfig().webhookSecret || MEMORY_WEBHOOK_SECRET;
	const priceIds = (): PlusPriceIds => {
		const configured = billingConfig().prices;
		return configured.month && configured.year ? configured : MEMORY_PRICES;
	};

	return {
		name: 'memory',

		async ensureCustomer({ uid, existing }) {
			// Derived from the uid rather than random, so the same account resolves
			// to the same customer across a restart — which is what makes a
			// hand-written test fixture and a manual dev session both reproducible.
			return existing ?? `cus_memory_${uid}`;
		},

		async updateCustomerEmail() {
			// No customer object to follow the address onto.
		},

		async checkoutUrl({ customerId, uid, interval, successUrl }): Promise<CheckoutResult> {
			const at = Date.now();
			return {
				url: successUrl,
				settled: {
					kind: 'subscription',
					at,
					customerId,
					subscriptionId: `sub_memory_${next()}`,
					status: 'active',
					priceId: priceIds()[interval],
					interval,
					currentPeriodEnd: at + PERIOD_MS[interval],
					cancelAtPeriodEnd: false,
					uid
				}
			};
		},

		async createTrial({ customerId, uid }) {
			// Keyed by uid, as Stripe's idempotency key is: a second call for the
			// same account answers the first trial, never a second one.
			const held = trials.get(uid);
			if (held) return held;

			const at = Date.now();
			const trial = {
				kind: 'subscription' as const,
				at,
				customerId,
				subscriptionId: `sub_memory_trial_${next()}`,
				status: 'trialing' as const,
				priceId: priceIds().month,
				interval: 'month' as const,
				trialEnd: at + TRIAL_DAYS * 86_400_000,
				currentPeriodEnd: at + TRIAL_DAYS * 86_400_000,
				cancelAtPeriodEnd: false,
				uid
			};
			trials.set(uid, trial);
			return trial;
		},

		async prices() {
			return {
				month: { amount: MEMORY_AMOUNTS.month, currency: 'usd' },
				year: { amount: MEMORY_AMOUNTS.year, currency: 'usd' }
			};
		},

		async portalUrl({ returnUrl }) {
			// There is no portal to host. Returning where Stripe would have sent
			// them back to keeps the round trip intact and visibly does nothing,
			// which is better than a dead link that looks like a bug.
			return returnUrl;
		},

		async cancelSubscription() {
			// Nothing is billing, so there is nothing to stop. The subscription
			// record itself is the accounts store's, and the caller clears it.
		},

		readEvent(raw, signature, now) {
			return readStripeEvent({ raw, signature, secret: secret(), now, prices: priceIds() });
		}
	} satisfies Payments;
}
