/**
 * A webhook body, verified and reduced to a `BillingEvent`.
 *
 * Shared by both drivers, and that is the point: the memory driver substitutes
 * the *network*, not the wire format. It parses and verifies exactly what Stripe
 * sends, so a test that drives a subscription through it is testing the real
 * parser rather than a convenient fiction that agrees with the test.
 *
 * Every failure mode here resolves toward "leave the stored record alone".
 * A body we cannot verify is refused outright; a body we can verify but cannot
 * read is `ignored`, which answers Stripe 2xx and changes nothing. Neither one
 * guesses, because the thing being guessed at is whether someone is paying.
 */

import { isSubscriptionStatus } from '$lib/domain/billing';
import { BillingError } from './ports';
import type { BillingEvent } from './ports';
import { verifySignature } from './signature';

/** Stripe sends ids as strings, or as expanded objects when asked to. */
function idOf(value: unknown): string {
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

interface StripeSubscription {
	id?: unknown;
	customer?: unknown;
	status?: unknown;
	cancel_at_period_end?: unknown;
	current_period_end?: unknown;
	items?: { data?: { current_period_end?: unknown }[] };
	metadata?: { uid?: unknown };
}

/**
 * The period end, from wherever this API version keeps it.
 *
 * It was a field on the subscription, and in later versions it moved onto the
 * subscription's items. Reading both means neither driver cares which version
 * the Stripe account is pinned to.
 */
function periodEnd(subscription: StripeSubscription): number | undefined {
	return toMs(subscription.current_period_end) ?? toMs(subscription.items?.data?.[0]?.current_period_end);
}

/**
 * The three event types this app acts on.
 *
 * `checkout.session.completed` is deliberately not among them. It would be the
 * obvious place to learn that someone subscribed, but the customer-to-account
 * mapping is already written before checkout opens, and Stripe sends
 * `customer.subscription.created` for the same purchase carrying the actual
 * subscription state. Acting on both would mean two writes racing to describe
 * one event, and the session object does not carry a status to settle it with.
 */
const HANDLED = new Set([
	'customer.subscription.created',
	'customer.subscription.updated',
	'customer.subscription.deleted'
]);

export function readStripeEvent(input: {
	raw: string;
	signature: string;
	secret: string;
	now: number;
}): BillingEvent {
	const failure = verifySignature({
		raw: input.raw,
		header: input.signature,
		secret: input.secret,
		now: input.now
	});

	if (failure) {
		// One message for all three reasons. An endpoint that explains how a
		// forgery was spotted is an oracle for building a better one.
		console.warn(`[meridian] rejected a webhook: signature ${failure}`);
		throw new BillingError(400, 'Signature verification failed', 'bad_signature');
	}

	let event: { type?: unknown; created?: unknown; data?: { object?: unknown } };
	try {
		event = JSON.parse(input.raw);
	} catch {
		throw new BillingError(400, 'Body is not valid JSON', 'malformed_json');
	}

	const type = typeof event.type === 'string' ? event.type : '';
	// Falls back to now rather than 0: a missing `created` on a body that already
	// passed signature verification is not worth reasoning about, and 0 would
	// make the event lose every ordering comparison it is ever part of.
	const at = toMs(event.created) ?? input.now;

	if (!HANDLED.has(type)) return { kind: 'ignored', at, type };

	const object = (event.data?.object ?? {}) as StripeSubscription;
	const customerId = idOf(object.customer);
	const subscriptionId = idOf(object.id);
	const status = object.status;

	// A subscription event we cannot read is not one to guess at. Ignoring it
	// leaves the stored record exactly as it was, which is the state we already
	// believed and the only safe thing to believe about someone's money.
	if (!customerId || !subscriptionId || !isSubscriptionStatus(status)) {
		console.warn(`[meridian] unreadable ${type} — customer ${customerId || '?'}`);
		return { kind: 'ignored', at, type };
	}

	const signal: Extract<BillingEvent, { kind: 'subscription' }> = {
		kind: 'subscription',
		at,
		customerId,
		subscriptionId,
		status,
		cancelAtPeriodEnd: object.cancel_at_period_end === true
	};

	const ends = periodEnd(object);
	if (ends !== undefined) signal.currentPeriodEnd = ends;
	if (typeof object.metadata?.uid === 'string') signal.uid = object.metadata.uid;

	return signal;
}
