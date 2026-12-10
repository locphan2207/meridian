/**
 * What an account may do, as the wire reports it.
 *
 * Split out from `index.ts` for one structural reason: `accounts/index.ts` needs
 * this to build `/api/me`, and `billing/index.ts` needs the accounts store to do
 * anything at all. Importing the whole billing layer into accounts would close
 * that loop. This module imports the accounts *types* and nothing else from it,
 * so the cycle does not exist rather than merely being survivable.
 */

import type { ApiEntitlements, ApiPlusPreview, ApiSubscription, Plan } from '$lib/data/api';
import { entitlements, planOf } from '$lib/domain/billing';
import { previewSubscription } from '$lib/domain/plusPreview';
import type { StoredSubscription } from '$lib/server/accounts/ports';
import { billable } from './config';

/* ---- The plan memo -------------------------------------------------------- */

/**
 * A signed-in reader's plan, held sixty seconds per uid, so a terminal that
 * opens a name — earnings, ownership and the Flow at once — costs one
 * accounts-store read rather than three (`design/plus.md` §2).
 *
 * **It assumes one server process**, which is how production runs (one VM,
 * `deploy/README.md`). A second instance would hold its own memo, and a
 * webhook landing on one would leave the other a minute behind; moving to two
 * means moving this (lead, 8 December 2026).
 *
 * Dropped by the webhook's write (`applyEvent`) and by sign-up, so a change
 * Stripe reports is seen on the next request, not a minute later. Here rather
 * than in `index.ts` because `accounts/index.ts` imports this module and must
 * not import the billing layer whole.
 */
export const PLAN_MEMO_MS = 60_000;
const memo = new Map<string, { plan: Plan; at: number }>();

export async function memoPlan(uid: string, read: () => Promise<Plan>, now = Date.now()): Promise<Plan> {
	const held = memo.get(uid);
	if (held && now - held.at < PLAN_MEMO_MS) return held.plan;
	const plan = await read();
	memo.set(uid, { plan, at: now });
	return plan;
}

/** Forgets one reader's plan; the next request reads the store. */
export function forgetPlan(uid: string): void {
	memo.delete(uid);
}

/** Test seam. */
export function resetPlanMemo(): void {
	memo.clear();
}

/**
 * The subtle case is a deployment with **no payment provider configured**. There
 * is no checkout page, so nobody can become Plus, so gating would not be a
 * paywall — it would be a feature that stopped working on `git clone`. In that
 * state every feature is handed out and `billable` is `false`.
 *
 * Note what that produces: `plan: 'free'` alongside a full `features` list. That
 * is not a contradiction, it is the honest reading — nobody is paying, and
 * nothing is gated. It is also why clients must branch on `features` rather than
 * on `plan`, and why `features` is on the wire at all.
 */
/**
 * `preview` is a `PLUS_PREVIEW` account's chosen state (`session.preview`):
 * the answer is then built from the subscription that state stands for, as if
 * billing were on — never from the stored one, and never written.
 */
export function entitlementsFor(
	subscription: StoredSubscription | undefined,
	preview?: ApiPlusPreview,
	now = Date.now()
): ApiEntitlements {
	const selling = billable() || preview !== undefined;
	const plan = planOf(preview ? previewSubscription(preview, now) : subscription);
	const table = entitlements(selling ? plan : 'plus');

	return {
		plan,
		features: table.features,
		lists: table.lists,
		watchlistSize: table.watchlistSize,
		billable: selling
	};
}

/**
 * The subscription as its owner sees it.
 *
 * No customer id, subscription id or price id. The browser has no use for any — it
 * asks our server for a portal URL rather than addressing Stripe itself — and
 * every identifier left out of a response is one that cannot leak from it.
 */
export function subscriptionFor(
	stored: StoredSubscription | undefined,
	preview?: ApiPlusPreview,
	now = Date.now()
): ApiSubscription | undefined {
	const subscription = preview ? previewSubscription(preview, now) : stored;
	if (!subscription) return undefined;

	const view: ApiSubscription = {
		status: subscription.status,
		cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
		cardOnFile: subscription.cardOnFile
	};
	if (subscription.interval !== undefined) view.interval = subscription.interval;
	if (subscription.trialEnd !== undefined) view.trialEnd = subscription.trialEnd;
	if (subscription.currentPeriodEnd !== undefined) {
		view.currentPeriodEnd = subscription.currentPeriodEnd;
	}
	if (subscription.endedAt !== undefined) view.endedAt = subscription.endedAt;
	return view;
}
