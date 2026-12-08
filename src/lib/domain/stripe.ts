/**
 * Stripe's objects, read into the facts billing stores — pure.
 *
 * The webhook (`server/billing/event.ts`, after the signature verified) and
 * our own call that creates the launch trial (`payments-stripe.ts`
 * `createTrial`) both meet a Stripe subscription object, and both reduce it
 * here, so the field mapping is one function with one set of tests rather
 * than two readers that could disagree about what a subscription says.
 *
 * Every reader fails toward "leave the stored record alone": an object
 * missing its id, its customer or a status we know is `null`, and the caller
 * ignores it. A field that is not the type Stripe documents is absent, never
 * a substitute — the same rule as everywhere else in this repository, and
 * here the thing being guessed at would be whether someone is paying.
 */

import { isBillingInterval, isSubscriptionStatus } from './billing';
import type { BillingInterval, SubscriptionFacts } from './billing';

/** Stripe sends ids as strings, or as expanded objects when asked to. */
export function idOf(value: unknown): string {
	if (typeof value === 'string') return value;
	if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
		return (value as { id: string }).id;
	}
	return '';
}

/** Unix seconds to epoch ms, or `undefined` for anything that is not a number. */
export function toMs(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value * 1000 : undefined;
}

/** The configured Plus prices, by interval. */
export interface PlusPriceIds {
	month: string;
	year: string;
}

interface StripePrice {
	id?: unknown;
	recurring?: { interval?: unknown } | null;
}

interface StripeSubscription {
	id?: unknown;
	customer?: unknown;
	status?: unknown;
	created?: unknown;
	cancel_at_period_end?: unknown;
	current_period_end?: unknown;
	trial_end?: unknown;
	ended_at?: unknown;
	items?: { data?: { current_period_end?: unknown; price?: StripePrice | null }[] };
	metadata?: { uid?: unknown };
}

/**
 * The subscription's interval, only when its price is one of ours.
 *
 * Read from `items.data[0].price.recurring.interval` (design §4), and kept
 * only when that price is the configured monthly or yearly Plus price and the
 * interval agrees with which one it is. A subscription someone made by hand in
 * the dashboard on another price says nothing we could print as "Monthly" or
 * "Yearly", so it stores no `interval` — the account page then names neither.
 */
export function intervalOf(priceId: string | undefined, raw: unknown, prices: PlusPriceIds): BillingInterval | undefined {
	if (!priceId || !isBillingInterval(raw)) return undefined;
	return prices[raw] === priceId ? raw : undefined;
}

/**
 * The period end, from wherever this API version keeps it: on the
 * subscription in older versions, on its items in later ones.
 */
function periodEnd(subscription: StripeSubscription): number | undefined {
	return toMs(subscription.current_period_end) ?? toMs(subscription.items?.data?.[0]?.current_period_end);
}

/**
 * A subscription object as stored facts, stamped `at`; `null` when it lacks
 * an id, a customer or a status we know.
 *
 * `uid` is the metadata we stamped at checkout or at the trial, when it
 * survived — a cross-check for the caller, never the key.
 */
export function subscriptionFacts(
	object: unknown,
	at: number,
	prices: PlusPriceIds
): (SubscriptionFacts & { uid?: string }) | null {
	const subscription = (object && typeof object === 'object' ? object : {}) as StripeSubscription;
	const customerId = idOf(subscription.customer);
	const subscriptionId = idOf(subscription.id);
	const status = subscription.status;

	if (!customerId || !subscriptionId || !isSubscriptionStatus(status)) return null;

	const facts: SubscriptionFacts & { uid?: string } = {
		at,
		customerId,
		subscriptionId,
		status,
		cancelAtPeriodEnd: subscription.cancel_at_period_end === true
	};

	const price = subscription.items?.data?.[0]?.price;
	const priceId = idOf(price) || undefined;
	if (priceId) facts.priceId = priceId;
	const interval = intervalOf(priceId, price?.recurring?.interval, prices);
	if (interval) facts.interval = interval;

	const trialEnd = toMs(subscription.trial_end);
	if (trialEnd !== undefined) facts.trialEnd = trialEnd;
	const ends = periodEnd(subscription);
	if (ends !== undefined) facts.currentPeriodEnd = ends;
	const endedAt = toMs(subscription.ended_at);
	if (endedAt !== undefined) facts.endedAt = endedAt;
	if (typeof subscription.metadata?.uid === 'string') facts.uid = subscription.metadata.uid;

	return facts;
}

/**
 * A customer object as the one fact billing keeps of it: whether it has a
 * default payment method (`invoice_settings.default_payment_method` set) —
 * which is what decides whether a trial converts at `trial_end` or is
 * cancelled. `null` without a customer id.
 */
export function customerFacts(object: unknown): { customerId: string; cardOnFile: boolean } | null {
	const customer = (object && typeof object === 'object' ? object : {}) as {
		id?: unknown;
		object?: unknown;
		invoice_settings?: { default_payment_method?: unknown } | null;
	};
	const customerId = idOf(customer.id);
	if (!customerId || (customer.object !== undefined && customer.object !== 'customer')) return null;
	return { customerId, cardOnFile: idOf(customer.invoice_settings?.default_payment_method) !== '' };
}

/** What a reader is told a price costs: minor units and an ISO currency, lower-case. */
export interface PriceFacts {
	amount: number;
	currency: string;
}

/**
 * A price object as its amount, `null` unless it is the recurring price at
 * the interval it is configured as, with a whole, non-negative amount.
 *
 * A misconfigured price — the yearly id set as monthly, a one-off price, a
 * metered one with no `unit_amount` — reads as no price, so `/api/plus`
 * prints nothing rather than the wrong figure under the right word.
 */
export function priceFacts(object: unknown, interval: BillingInterval): PriceFacts | null {
	const price = (object && typeof object === 'object' ? object : {}) as {
		unit_amount?: unknown;
		currency?: unknown;
		recurring?: { interval?: unknown } | null;
	};
	const amount = price.unit_amount;
	if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0) return null;
	if (typeof price.currency !== 'string' || !/^[a-z]{3}$/i.test(price.currency)) return null;
	if (price.recurring?.interval !== interval) return null;
	return { amount, currency: price.currency.toLowerCase() };
}
