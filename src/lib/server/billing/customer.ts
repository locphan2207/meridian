/**
 * The account's email, followed onto its Stripe customer (#358).
 *
 * Checkout is opened on the customer, which locks the email it shows, and
 * receipts go to the customer's address — so when the account's address
 * changes, the customer's follows (`POST /v1/customers/{id}`).
 *
 * A module of its own for the reason `entitlements.ts` is one:
 * `accounts/index.ts` calls this from its email-change path, and
 * `billing/index.ts` imports the accounts layer, so importing that file here
 * would close a cycle. This imports the driver and the config only.
 */

import { billable } from './config';
import { payments } from './drivers';

/**
 * Best effort: the email change already happened and must be reported as
 * done; a failure is logged and the next change tries again. Nothing to do
 * for an account that never reached checkout, for an address that did not
 * change, or while billing is off.
 */
export async function syncCustomerEmail(
	customerId: string | undefined,
	previous: string | undefined,
	email: string | undefined
): Promise<void> {
	if (!billable() || !customerId || !email || previous === email) return;
	try {
		await payments().updateCustomerEmail(customerId, email);
	} catch (e) {
		console.error(
			`[meridian] could not update customer ${customerId}'s email at the payment provider`,
			e instanceof Error ? e.message : e
		);
	}
}
