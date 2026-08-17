/**
 * What an account may do, as the wire reports it.
 *
 * Split out from `index.ts` for one structural reason: `accounts/index.ts` needs
 * this to build `/api/me`, and `billing/index.ts` needs the accounts store to do
 * anything at all. Importing the whole billing layer into accounts would close
 * that loop. This module imports the accounts *types* and nothing else from it,
 * so the cycle does not exist rather than merely being survivable.
 */

import type { ApiEntitlements, ApiSubscription } from '$lib/data/api';
import { entitlements, planOf } from '$lib/domain/billing';
import type { StoredSubscription } from '$lib/server/accounts/ports';
import { billable } from './config';

/**
 * The subtle case is a deployment with **no payment provider configured**. There
 * is no checkout page, so nobody can become Pro, so gating would not be a
 * paywall — it would be a feature that stopped working on `git clone`. In that
 * state every feature is handed out and `billable` is `false`.
 *
 * Note what that produces: `plan: 'free'` alongside a full `features` list. That
 * is not a contradiction, it is the honest reading — nobody is paying, and
 * nothing is gated. It is also why clients must branch on `features` rather than
 * on `plan`, and why `features` is on the wire at all.
 */
export function entitlementsFor(subscription: StoredSubscription | undefined): ApiEntitlements {
	const selling = billable();
	const plan = planOf(subscription);
	const table = entitlements(selling ? plan : 'pro');

	return {
		plan,
		watchlistSize: table.watchlistSize,
		features: table.features,
		billable: selling
	};
}

/**
 * The subscription as its owner sees it.
 *
 * No customer id and no subscription id. The browser has no use for either — it
 * asks our server for a portal URL rather than addressing Stripe itself — and
 * every identifier left out of a response is one that cannot leak from it.
 */
export function subscriptionFor(
	subscription: StoredSubscription | undefined
): ApiSubscription | undefined {
	if (!subscription) return undefined;

	const view: ApiSubscription = {
		status: subscription.status,
		cancelAtPeriodEnd: subscription.cancelAtPeriodEnd
	};
	if (subscription.currentPeriodEnd !== undefined) {
		view.currentPeriodEnd = subscription.currentPeriodEnd;
	}
	return view;
}
