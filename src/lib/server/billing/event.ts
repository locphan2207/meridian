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

import { customerFacts, subscriptionFacts, toMs } from '$lib/domain/stripe';
import type { PlusPriceIds } from '$lib/domain/stripe';
import { BillingError } from './ports';
import type { BillingEvent } from './ports';
import { verifySignature } from './signature';

/**
 * The four event types this app acts on — and the four the dashboard's
 * webhook endpoint subscribes to, exactly.
 *
 * The three subscription events write the subscription's half of the record;
 * `customer.updated` writes the card's half (`cardOnFile`), under its own
 * stamp so the two cannot overwrite each other (`withCard` in
 * `domain/billing.ts`). `customer.subscription.trial_will_end` is not here:
 * the trial reminder is in-app, computed from `trialEnd`.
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
	'customer.subscription.deleted',
	'customer.updated'
]);

export function readStripeEvent(input: {
	raw: string;
	signature: string;
	secret: string;
	now: number;
	/** The configured Plus prices: a subscription on any other price stores no `interval`. */
	prices: PlusPriceIds;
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

	const object = event.data?.object;

	if (type === 'customer.updated') {
		const customer = customerFacts(object);
		if (!customer) {
			console.warn(`[meridian] unreadable ${type}`);
			return { kind: 'ignored', at, type };
		}
		return { kind: 'customer', at, ...customer };
	}

	// A subscription event we cannot read is not one to guess at. Ignoring it
	// leaves the stored record exactly as it was, which is the state we already
	// believed and the only safe thing to believe about someone's money.
	const facts = subscriptionFacts(object, at, input.prices);
	if (!facts) {
		console.warn(`[meridian] unreadable ${type}`);
		return { kind: 'ignored', at, type };
	}

	return { kind: 'subscription', ...facts };
}
