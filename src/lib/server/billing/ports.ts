/**
 * The one thing billing needs from the outside world, as an interface.
 *
 * `Payments` is checkout, the customer portal, cancellation, and reading a
 * webhook. There is no store port here on purpose: a subscription is one
 * person's private data, so it lives in `lib/server/accounts/` with the rest of
 * it, and this folder drives Stripe without a database of its own. That is what
 * keeps "the accounts layer is the only thing that can read private data" a true
 * sentence rather than an aspiration.
 *
 * It is a port for the same reason the accounts ones are: **the paid tier has to
 * be testable without a Stripe account.** `npm test` exercises checkout,
 * cancellation, every webhook transition and the whole gating table against an
 * in-process driver, with no network and no keys.
 *
 * It is not an abstraction over payment vendors and should not grow into one.
 * Every method is here because a route needs it.
 */

import type { ApiPrice } from '$lib/data/api';
import type { BillingInterval, SubscriptionFacts } from '$lib/domain/billing';

/** A failure with a status attached, mirroring `AccountError`. */
export class BillingError extends Error {
	status: number;
	code: string;

	constructor(status: number, message: string, code: string) {
		super(message);
		this.name = 'BillingError';
		this.status = status;
		this.code = code;
	}
}

/**
 * What a webhook told us, normalised.
 *
 * The driver reduces Stripe's event envelope to this so that `index.ts` never
 * touches a `data.object` or a snake_cased field, and so the memory driver can
 * produce the same transitions without fabricating Stripe payloads.
 *
 * `ignored` is not a failure. Stripe delivers whatever the account is subscribed
 * to, most of which has nothing to do with us, and every one of those still has
 * to be answered 2xx or Stripe will retry it for days.
 */
export type BillingEvent =
	| ({
			kind: 'subscription';
			/**
			 * The uid we stamped on the subscription's metadata at checkout or at
			 * the trial, when it survived. A cross-check, never the primary key:
			 * `customerId` is what the account is found by, because metadata can be
			 * edited in the Stripe dashboard and the customer mapping cannot.
			 */
			uid?: string;
	  } & SubscriptionFacts)
	| {
			/** `customer.updated`: only whether a default payment method is set. */
			kind: 'customer';
			at: number;
			customerId: string;
			cardOnFile: boolean;
	  }
	| { kind: 'ignored'; at: number; type: string };

/** A subscription event, or our own API call's answer in the same shape. */
export type SubscriptionEvent = Extract<BillingEvent, { kind: 'subscription' }>;

/** The one portal flow the app opens directly. */
export type PortalFlow = 'payment_method_update';

/**
 * Where to send the browser, and — for a driver with no webhook to send — what
 * the checkout already settled as.
 *
 * `settled` exists for the memory driver, which has no Stripe behind it to call
 * back. Carrying the outcome in the return value rather than behind a "is this
 * the fake one" flag means the operations layer applies it through the *same*
 * function the webhook does, so the interesting path is exercised in tests
 * rather than bypassed by them. Stripe never sets it: with a real provider the
 * only thing that may grant access is a signed webhook, because a browser that
 * reached `success_url` has not necessarily paid.
 */
export interface CheckoutResult {
	url: string;
	settled?: SubscriptionEvent;
}

/** The two Plus prices as Stripe publishes them. */
export interface PlusPrices {
	month: ApiPrice;
	year: ApiPrice;
}

export interface Payments {
	/** Human-readable driver name, logged once at startup. */
	readonly name: string;

	/**
	 * The Stripe customer for this account, created if there is not one yet.
	 *
	 * Called before checkout rather than discovered from the webhook afterwards,
	 * which is what makes the customer-to-account mapping exist *before* any
	 * event can arrive referring to it. The alternative — learning the mapping
	 * from `checkout.session.completed` — has a window in which a subscription
	 * event arrives for a customer nothing can resolve.
	 */
	ensureCustomer(input: {
		uid: string;
		email: string;
		displayName?: string;
		existing?: string;
	}): Promise<string>;

	/**
	 * Follows the account's email onto its customer, so receipts and the
	 * address Checkout shows (locked, because Checkout is opened on the
	 * customer) are the account's current one.
	 */
	updateCustomerEmail(customerId: string, email: string): Promise<void>;

	/**
	 * A Checkout URL to send the browser to, for the Plus price billed at
	 * `interval`. The driver knows its own two price ids; the caller names
	 * the interval the reader chose.
	 */
	checkoutUrl(input: {
		customerId: string;
		uid: string;
		interval: BillingInterval;
		successUrl: string;
		cancelUrl: string;
	}): Promise<CheckoutResult>;

	/**
	 * The launch trial (#366's offer; created here): a 90-day subscription on
	 * the monthly price with no payment method, cancelled by Stripe at
	 * `trial_end` if none is added by then. Idempotent per uid — a retry after
	 * a call Stripe completed answers the same subscription, never a second.
	 *
	 * Answers the subscription as an event stamped with its `created`, which
	 * the operations layer stores through the same merge as the webhook.
	 */
	createTrial(input: { customerId: string; uid: string }): Promise<SubscriptionEvent>;

	/** The two Plus prices, read from the provider's own price objects. */
	prices(): Promise<PlusPrices>;

	/**
	 * A Customer Portal URL — where a card is changed and a plan is cancelled.
	 * `flow: 'payment_method_update'` opens straight on adding a card: the
	 * trial's "Keep Plus" and a past-due renewal.
	 */
	portalUrl(input: { customerId: string; returnUrl: string; flow?: PortalFlow }): Promise<string>;

	/**
	 * Cancels immediately, for account deletion.
	 *
	 * Distinct from cancelling in the portal, which sets `cancel_at_period_end`
	 * and lets someone keep what they paid for. Deleting an account has to stop
	 * the billing outright: there will be nothing left that can reach the portal
	 * to stop it later. Resolves quietly when there is nothing to cancel.
	 */
	cancelSubscription(subscriptionId: string): Promise<void>;

	/**
	 * Verifies a webhook's signature and reduces it to a `BillingEvent`.
	 *
	 * Takes the **raw request body**, not a parsed object: the signature covers
	 * the exact bytes Stripe sent, and `JSON.parse` followed by `JSON.stringify`
	 * does not reliably reproduce them. Throws `BillingError` when the signature
	 * does not verify — which is the only thing standing between this endpoint
	 * and anyone on the internet granting themselves Plus.
	 */
	readEvent(raw: string, signature: string, now: number): BillingEvent;
}
