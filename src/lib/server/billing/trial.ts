/**
 * The launch trial (#358's plumbing, #366's offer; `design/plus.md` §4).
 *
 * A module of its own for the reason `entitlements.ts` and `customer.ts` are:
 * `accounts/index.ts` starts the trial at sign-up and retries it on the next
 * sign-in or `/api/me`, and `billing/index.ts` imports the accounts layer, so
 * importing that file there would close a cycle. This imports the accounts
 * *drivers* and *ports* only.
 *
 * Our server's own authenticated call to Stripe is the second writer of a
 * subscription beside the signed webhook — never the browser.
 */

import type { ApiSubscription } from '$lib/data/api';
import { withSubscription } from '$lib/domain/billing';
import { accounts } from '$lib/server/accounts/drivers';
import { AccountError } from '$lib/server/accounts/ports';
import type { StoredAccount } from '$lib/server/accounts/ports';
import { billable } from './config';
import { forgetPlan, subscriptionFor } from './entitlements';
import { payments } from './drivers';
import { launchOffer } from './offer';
import { BillingError } from './ports';

/**
 * The Stripe customer for an account, created and recorded if there is not one.
 *
 * Recorded **before** the browser is sent to Stripe, which is what guarantees
 * the customer-to-account mapping exists before any webhook can refer to it. The
 * alternative — learning it from `checkout.session.completed` — leaves a window
 * where `customer.subscription.created` arrives for a customer nothing can
 * resolve, and the subscription is then silently dropped.
 *
 * The placeholder written here has status `incomplete`, which entitles nothing.
 * It is a mapping, not a grant.
 */
export async function customerFor(stored: StoredAccount): Promise<string> {
	const existing = stored.subscription?.customerId;

	const customerId = await payments().ensureCustomer({
		uid: stored.uid,
		email: stored.email,
		...(stored.displayName ? { displayName: stored.displayName } : {}),
		...(existing ? { existing } : {})
	});

	if (!existing) {
		await accounts().store.putSubscription(stored.uid, {
			customerId,
			status: 'incomplete',
			cancelAtPeriodEnd: false,
			cardOnFile: false,
			// Zero, so the first real event from Stripe always supersedes it.
			updatedAt: 0
		});
	}

	return customerId;
}

/**
 * Creates the launch trial for an account: 90 days of Plus on the monthly
 * price, no card, cancelled by Stripe at `trial_end` unless one is added.
 *
 * Called through `launchTrial`, which adds the offer's switch and the
 * logging; never from a browser's request (design §4).
 *
 * 1. The customer, created and mapped first (`customerFor`, idempotency key
 *    `customer:<uid>`).
 * 2. The subscription, created by our own authenticated call (idempotency key
 *    `trial:<uid>`, so a retry after a call Stripe completed answers the same
 *    one).
 * 3. Its answer stored through `withSubscription`, the webhook's merge, with
 *    `trialUsedAt` in the same write.
 *
 * One trial an account: an account that has used one, or has ever held a
 * subscription, gets nothing new — it answers what is stored.
 * Throws `BillingError` when Stripe fails, and writes nothing then: the
 * caller (sign-up) logs it and the account stays Free.
 */
export async function startTrial(uid: string, now = Date.now()): Promise<ApiSubscription | undefined> {
	if (!billable()) throw new BillingError(404, 'This deployment does not sell subscriptions', 'billing_off');

	const stored = await accounts().store.read(uid);
	if (!stored) throw new AccountError(404, 'No such account', 'not_found');
	// A placeholder customer mapping (no `subscriptionId`) is not a subscription.
	if (stored.trialUsedAt !== undefined || stored.subscription?.subscriptionId) {
		return subscriptionFor(stored.subscription);
	}

	const customerId = await customerFor(stored);
	const trial = await payments().createTrial({ customerId, uid });

	// Read again: `customerFor` may just have written the placeholder, and a
	// webhook for this very subscription may already have landed.
	const current = (await accounts().store.read(uid))?.subscription;
	const record = withSubscription(current, trial) ?? current;
	if (!record) throw new AccountError(404, 'No such account', 'not_found');

	await accounts().store.putSubscription(uid, record, { trialUsedAt: now });
	forgetPlan(uid);
	return subscriptionFor(record);
}

/**
 * The trial sign-up owes an account, while the offer runs (#366).
 *
 * Called by `signUp` straight after the account is stored, and again by the
 * next sign-in and every `GET /api/me` — the retry — and it does nothing
 * unless all of these hold: the offer runs now (`launchOffer`, which is also
 * "billing sells"), the account was created while it ran (`trialOwedAt`), it
 * has not used a trial (`trialUsedAt`), and it holds no subscription. So an
 * account made before or after the offer is never handed one, and a reader
 * whose sign-up met a slow Stripe still gets the three months.
 *
 * Never throws: a failure is logged and the account answers Free — a sign-up
 * or a sign-in must not fail because Stripe was slow. Single-flight per uid,
 * so a burst of `/api/me` reads is one call to Stripe. Answers the account as
 * stored afterwards.
 */
export async function launchTrial(stored: StoredAccount, now = Date.now()): Promise<StoredAccount> {
	if (!owed(stored, now)) return stored;

	const running = inFlight.get(stored.uid);
	if (running) return running;

	const attempt = (async () => {
		try {
			await startTrial(stored.uid, now);
			return (await accounts().store.read(stored.uid)) ?? stored;
		} catch (e) {
			console.warn(
				'[meridian] the launch trial did not start; the account stays Free until the next sign-in retries it:',
				e instanceof Error ? e.message : e
			);
			return stored;
		} finally {
			inFlight.delete(stored.uid);
		}
	})();
	inFlight.set(stored.uid, attempt);
	return attempt;
}

const inFlight = new Map<string, Promise<StoredAccount>>();

/** Whether this account is owed the launch trial now. */
function owed(stored: StoredAccount, now: number): boolean {
	return (
		stored.trialOwedAt !== undefined &&
		stored.trialUsedAt === undefined &&
		!stored.subscription?.subscriptionId &&
		launchOffer(now) !== undefined
	);
}
