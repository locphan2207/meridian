/**
 * Which payment driver this process is running on, decided once.
 *
 * The selection is in `config.ts`; this is where it is acted on, and where the
 * one line of startup logging lives. That line matters for the same reason the
 * accounts one does: the difference between "this deployment charges for Plus",
 * "this deployment gives Plus to anyone who asks" and "this deployment gates
 * nothing" is invisible from the outside — the app serves either way — so the
 * process says which it is rather than leaving it to be discovered.
 *
 * `off` has no driver at all. Calling `payments()` in that state is a bug in the
 * caller rather than a configuration problem, so it throws: every route that
 * could reach a driver checks `billable()` first and answers 404, because an
 * endpoint that cannot do anything should not pretend to exist.
 */

import { billingConfig } from './config';
import { memoryPayments } from './payments-memory';
import { stripePayments } from './payments-stripe';
import { BillingError } from './ports';
import type { Payments } from './ports';

let driver: Payments | undefined | null;

export function payments(): Payments {
	if (driver) return driver;

	const config = billingConfig();

	if (config.driver === 'off') {
		throw new BillingError(404, 'This deployment does not sell subscriptions', 'billing_off');
	}

	driver = config.driver === 'stripe' ? stripePayments() : memoryPayments();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] billing is in-memory: Meridian Plus is granted to anyone who asks and every ' +
				'subscription is lost when this process stops. Set STRIPE_SECRET_KEY, ' +
				'STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PLUS_MONTHLY and STRIPE_PRICE_PLUS_YEARLY to charge for it.'
		);
	} else {
		console.info(
			`[meridian] billing on ${driver.name}, prices ${config.prices.month} (month) and ` +
				`${config.prices.year} (year), returning to ${config.siteUrl}`
		);
	}

	return driver;
}

/**
 * Test seam: installs a driver directly.
 *
 * Tests use this rather than environment variables so that two suites can each
 * have their own isolated payments driver in the same process, with no reset
 * step between them.
 */
export function setPayments(next: Payments | undefined): void {
	driver = next;
}
