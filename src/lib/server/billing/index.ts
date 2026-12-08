/**
 * The billing operations, and the one place a payment failure becomes a
 * response.
 *
 * Routes under `src/routes/api/billing/` are four lines each: read what they
 * need, call one of these, hand back JSON. Everything interesting is here, which
 * is what makes it testable without a request and without Stripe — the suite in
 * `billing.test.ts` calls these functions directly against the in-memory
 * drivers.
 *
 * ## Access is granted by a webhook and nothing else
 *
 * `startCheckout` returns a URL and writes no subscription. The browser coming
 * back to `success_url` writes no subscription either — that URL is a redirect
 * target anyone can visit, and treating it as proof of payment is the classic
 * way to give a product away. The only thing in this file that can make somebody
 * Plus is `applyEvent`, reached from a body whose HMAC verified against the
 * webhook secret.
 *
 * The one exception is the memory driver, which has no Stripe behind it to call
 * back and therefore settles checkout in place — and it does so by handing the
 * same `applyEvent` the same shape the webhook would have produced, rather than
 * through a side door that tests would then be the only user of.
 *
 * ## Where the plan comes from
 *
 * Nowhere in this file decides what Plus is worth. `domain/billing.ts` owns that
 * table and this layer reads it, so the refusal in `requireFeature` and the
 * entitlements reported by `/api/me` cannot drift apart.
 */

import type { ApiRedirect, PlusFeature } from '$lib/data/api';
import { allows, denialFor, planOf, supersedes } from '$lib/domain/billing';
import { accountFailure, privateJson } from '$lib/server/accounts';
import { accounts } from '$lib/server/accounts/drivers';
import { AccountError } from '$lib/server/accounts/ports';
import type { Session, StoredAccount, StoredSubscription } from '$lib/server/accounts/ports';
import { throttle, Throttled } from '$lib/server/accounts/throttle';
import type { Limit } from '$lib/server/accounts/throttle';
import { billable, billingConfig } from './config';
import { forgetPlan, memoPlan } from './entitlements';
import { payments } from './drivers';
import { BillingError } from './ports';
import type { BillingEvent } from './ports';

export { entitlementsFor, forgetPlan, subscriptionFor } from './entitlements';

/**
 * Opening a checkout or a portal session is a call to Stripe on someone else's
 * behalf, so it is worth counting even though it needs a session to reach. Ten
 * an hour is far more than anyone legitimately clicks and far less than a
 * script would like.
 */
const CHECKOUT_PER_ACCOUNT: Limit = { limit: 10, windowMs: 3_600_000 };

/* ---- Responses ---------------------------------------------------------- */

/**
 * Every failure the billing layer can produce, as one body shape.
 *
 * Delegates to `accountFailure` for everything it does not own, so the two
 * halves of the private API answer identically — same `ApiError` shape, same
 * `no-store`, same refusal to put a stack frame in a response body.
 */
export function billingFailure(e: unknown): Response {
	if (e instanceof BillingError && e.status !== 402) {
		return privateJson({ error: e.message, status: e.status, code: e.code }, e.status);
	}
	// A 402 is rendered by `accountFailure`, which the list and note gates in
	// the accounts layer throw through too: `{ error, source: 'plus', status:
	// 402, code: 'payment_required' }`, one shape wherever it is refused.
	return accountFailure(e);
}

/* ---- Reading the plan --------------------------------------------------- */

/** The stored account for a verified session, or a 401. Mirrors accounts' own. */
async function require_(session: Session | null): Promise<StoredAccount> {
	if (!session) throw new AccountError(401, 'Sign in to continue', 'unauthenticated');

	const stored = await accounts().store.read(session.uid);
	if (!stored) throw new AccountError(401, 'Sign in again', 'unauthenticated');
	return stored;
}

/** The features the X poster's token reaches. Never notes or lists: it has no account. */
const POSTER_FEATURES: readonly PlusFeature[] = ['earnings', 'ownership', 'macro', 'congress'];

/**
 * What a caller gets of a Plus feature: the whole answer or the free slice.
 *
 * **This is the paywall**, with `requireFeature` below. The app is
 * `ssr = false`, so anything the client does with `ApiEntitlements` is
 * presentation — a hidden button is a hidden button, not a locked door, and
 * `/api/ownership/NVDA` is one `curl` away regardless. The enforcement can
 * only live in the route layer, and routes ask here.
 *
 * In order, the first three without a store read:
 *
 * 1. **Billing off** — nothing configured, nothing gated. A deployment that
 *    cannot sell anything must not withhold anything.
 * 2. **The poster's token on a GET** (`locals.poster`) — whole, for the four
 *    market features only.
 * 3. **No session** — the slice. Signed out is free by definition.
 * 4. **A session** — the plan from the accounts store, through the sixty-second
 *    memo (`memoPlan`, which assumes one server process).
 *
 * Routes call this **after** their cached full read and trim with
 * `domain/previews.ts`, so `cache.ts` still single-flights one composition
 * per key for every caller.
 */
export async function access(locals: App.Locals, feature: PlusFeature): Promise<'whole' | 'preview'> {
	if (!billable()) return 'whole';
	if (locals.poster && POSTER_FEATURES.includes(feature)) return 'whole';
	if (!locals.session) return 'preview';

	const uid = locals.session.uid;
	const plan = await memoPlan(uid, async () => planOf((await accounts().store.read(uid))?.subscription));
	return allows(plan, feature) ? 'whole' : 'preview';
}

/**
 * Refuses outright what has no honest slice — the income statement, a
 * Congress member page: `402 payment_required`. Called **before** the read,
 * so a refusal costs Nasdaq, the SEC and Firestore nothing.
 */
export async function requireFeature(locals: App.Locals, feature: PlusFeature): Promise<void> {
	if ((await access(locals, feature)) === 'whole') return;
	// 402 rather than 403: the request was understood and the caller is who
	// they say they are — what is missing is a payment, which is precisely
	// what this status was reserved for.
	throw new BillingError(402, denialFor(feature), 'payment_required');
}

/**
 * A gated route's cache header: `private` whenever billing is on — entitled
 * or not, since the answer depends on who asked and a CDN must not hand one
 * reader's whole answer to the next reader's slice — and `public` as before
 * while it is off. `cache.ts` underneath is untouched either way.
 */
export function gatedCache<T extends { maxAge: number; swr?: number }>(spec: T): T & { private: boolean } {
	return { ...spec, private: billable() };
}

/* ---- Checkout and the portal -------------------------------------------- */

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
async function customerFor(stored: StoredAccount): Promise<string> {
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
			// Zero, so the first real event from Stripe always supersedes it.
			updatedAt: 0
		});
	}

	return customerId;
}

export async function startCheckout(session: Session | null): Promise<ApiRedirect> {
	const stored = await require_(session);
	throttle(`checkout:${stored.uid}`, CHECKOUT_PER_ACCOUNT);

	if (planOf(stored.subscription) === 'plus') {
		// A second checkout would open a second subscription against the same
		// customer and bill for both. The client shows "Manage subscription" in
		// this state; the code says so too rather than trusting it to.
		throw new BillingError(409, 'This account already has Meridian Plus', 'already_subscribed');
	}

	const { siteUrl } = billingConfig();
	const customerId = await customerFor(stored);

	const result = await payments().checkoutUrl({
		customerId,
		uid: stored.uid,
		successUrl: `${siteUrl}/terminal?checkout=done`,
		cancelUrl: `${siteUrl}/terminal?checkout=cancelled`
	});

	// Only the memory driver sets this — it has no Stripe to send the webhook
	// that would otherwise do it. Applied through the same function the webhook
	// path uses, so the interesting code is exercised rather than bypassed.
	if (result.settled) await applyEvent(result.settled);

	return { url: result.url };
}

export async function openPortal(session: Session | null): Promise<ApiRedirect> {
	const stored = await require_(session);
	throttle(`portal:${stored.uid}`, CHECKOUT_PER_ACCOUNT);

	const customerId = stored.subscription?.customerId;
	if (!customerId) {
		throw new BillingError(404, 'This account has never subscribed', 'no_subscription');
	}

	const url = await payments().portalUrl({
		customerId,
		returnUrl: `${billingConfig().siteUrl}/terminal`
	});

	return { url };
}

/**
 * Stops the billing for an account that is being deleted.
 *
 * Called by `DELETE /api/me` *before* the account goes, and allowed to fail the
 * deletion. Cancelling a subscription needs the customer id, which lives in the
 * record about to be erased — and once it is gone there is nothing left that can
 * reach the portal to stop the charges. A card that keeps being billed for a
 * product whose account no longer exists is the worst outcome in this file, so
 * it is the one thing here that is ordered rather than best-effort.
 */
export async function stopBillingForDeletion(session: Session | null): Promise<void> {
	if (!billable() || !session) return;

	// Read directly rather than through `require_`: a session with no account
	// behind it is `deleteAccount`'s 401 to raise, not this function's, and
	// there is plainly no subscription to cancel either way.
	const stored = await accounts().store.read(session.uid);
	const subscriptionId = stored?.subscription?.subscriptionId;
	if (!subscriptionId) return;

	await payments().cancelSubscription(subscriptionId);
}

/* ---- Webhooks ----------------------------------------------------------- */

/**
 * Applies one subscription event.
 *
 * The whole write path for access, and every branch that does not write is a
 * deliberate no-op rather than an error:
 *
 * - **Unknown customer.** Someone deleted their account, or the event belongs to
 *   another deployment sharing this Stripe account. Nothing to do, and retrying
 *   would never find them.
 * - **Stale event.** Stripe delivers out of order and retries what it has
 *   already delivered. `supersedes` is what stops a redelivered `updated` from
 *   reviving a subscription that was cancelled afterwards.
 */
async function applyEvent(event: Extract<BillingEvent, { kind: 'subscription' }>): Promise<void> {
	const store = accounts().store;
	const stored = await store.readByCustomer(event.customerId);

	if (!stored) {
		console.warn(`[meridian] webhook for unknown customer ${event.customerId} — ignored`);
		return;
	}

	// The uid on the subscription's metadata is a cross-check, never the key: it
	// can be edited in the Stripe dashboard and the customer mapping cannot. A
	// disagreement means someone has been editing metadata, which is worth
	// saying out loud, but the customer mapping still wins.
	if (event.uid && event.uid !== stored.uid) {
		console.warn(
			`[meridian] subscription metadata names ${event.uid} but customer ${event.customerId} is ${stored.uid} — trusting the customer`
		);
	}

	if (!supersedes(event.at, stored.subscription?.updatedAt)) return;

	const subscription: StoredSubscription = {
		customerId: event.customerId,
		subscriptionId: event.subscriptionId,
		status: event.status,
		cancelAtPeriodEnd: event.cancelAtPeriodEnd,
		updatedAt: event.at
	};
	if (event.currentPeriodEnd !== undefined) subscription.currentPeriodEnd = event.currentPeriodEnd;

	await store.putSubscription(stored.uid, subscription);
	forgetPlan(stored.uid);
}

/**
 * The webhook endpoint's whole job.
 *
 * Throws only for a body that did not come from Stripe, or for a write that
 * failed. Everything else resolves — including events this app does not act on,
 * which are the majority of what a Stripe account emits and every one of which
 * must be answered 2xx or Stripe retries it for days.
 *
 * A failed *write*, by contrast, must not be answered 2xx: that is the one case
 * where a retry is exactly what should happen, and swallowing it would leave
 * someone who paid without the thing they paid for.
 */
export async function handleWebhook(raw: string, signature: string, now: number): Promise<void> {
	const event = payments().readEvent(raw, signature, now);
	if (event.kind === 'subscription') await applyEvent(event);
}

/** Re-exported so routes have one import for the failure path. */
export { BillingError, Throttled };
