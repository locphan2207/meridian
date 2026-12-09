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
 * webhook secret — and, since #358, one more writer: **our server's own
 * authenticated call to Stripe** that creates the launch trial (`startTrial`).
 * That answer is as trustworthy as the webhook — our secret key, Stripe's TLS
 * — and it is stored through the same merge (`withSubscription`), stamped
 * with the subscription's `created`, so the webhook for the same
 * subscription, stamped no earlier, lands on it as a no-op or an update.
 * Never the browser.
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

import type { ApiPlusTerms, ApiRedirect, ApiSubscription, PlusFeature } from '$lib/data/api';
import {
	allows,
	denialFor,
	isBillingInterval,
	planOf,
	returnPath,
	withCard,
	withSubscription
} from '$lib/domain/billing';
import { InvalidInput } from '$lib/domain/account';
import { accountFailure, privateJson } from '$lib/server/accounts';
import { accounts } from '$lib/server/accounts/drivers';
import { AccountError } from '$lib/server/accounts/ports';
import type { Session, StoredAccount, StoredSubscription } from '$lib/server/accounts/ports';
import { throttle, Throttled } from '$lib/server/accounts/throttle';
import type { Limit } from '$lib/server/accounts/throttle';
import { billable, billingConfig } from './config';
import { forgetPlan, memoPlan, subscriptionFor } from './entitlements';
import { payments } from './drivers';
import { BillingError } from './ports';
import type { BillingEvent, PortalFlow, SubscriptionEvent } from './ports';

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
 *
 * While billing is on it is also `max-age=0`: the answer depends on the
 * reader's plan, and the plan changes. Held in the browser for its TTL (six
 * hours for Earnings), the slice a Free reader saw kept drawing the lock
 * after they paid, until the hour passed (#364). Revalidating costs one
 * request to our own server; `cache.ts` still holds the upstream read.
 */
export function gatedCache<T extends { maxAge: number; swr?: number }>(spec: T): T & { private: boolean } {
	return billable() ? { ...spec, maxAge: 0, swr: 0, private: true } : { ...spec, private: false };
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
			cardOnFile: false,
			// Zero, so the first real event from Stripe always supersedes it.
			updatedAt: 0
		});
	}

	return customerId;
}

/**
 * `POST /api/billing/checkout` `{ interval, returnTo }`.
 *
 * `interval` is `month` or `year`, or a 422 naming it — never a default,
 * because a checkout for the price the reader did not choose is a charge they
 * did not agree to. `returnTo` is the page the upgrade sheet opened on,
 * reduced by `returnPath` to one of the app's own routes or `/terminal`: it
 * becomes part of the URLs Stripe sends the browser to, so it is never a URL.
 *
 * Checkout opens on the account's customer, which locks the email. Reaching
 * `success_url` (`/plus/welcome`) writes nothing; the welcome page waits on
 * `/api/me` until the signed webhook has landed.
 */
export async function startCheckout(
	session: Session | null,
	body: { interval?: unknown; returnTo?: unknown } = {}
): Promise<ApiRedirect> {
	const stored = await require_(session);

	if (!isBillingInterval(body.interval)) {
		throw new InvalidInput('Choose monthly or yearly', 'interval_invalid', 'interval');
	}
	const interval = body.interval;
	const back = returnPath(body.returnTo);

	throttle(`checkout:${stored.uid}`, CHECKOUT_PER_ACCOUNT);

	if (planOf(stored.subscription) === 'plus') {
		// A second checkout would open a second subscription against the same
		// customer and bill for both. A trialing account is here too: it keeps
		// Plus by adding a card in the portal, which converts the trial it
		// already has. The client shows "Manage subscription" in this state;
		// the code says so too rather than trusting it to.
		throw new BillingError(409, 'This account already has Meridian Plus', 'already_subscribed');
	}

	const { siteUrl } = billingConfig();
	const customerId = await customerFor(stored);

	const result = await payments().checkoutUrl({
		customerId,
		uid: stored.uid,
		interval,
		successUrl: `${siteUrl}/plus/welcome?return=${encodeURIComponent(back)}`,
		cancelUrl: `${siteUrl}${back}?checkout=closed`
	});

	// Only the memory driver sets this — it has no Stripe to send the webhook
	// that would otherwise do it. Applied through the same function the webhook
	// path uses, so the interesting code is exercised rather than bypassed.
	if (result.settled) await applyEvent(result.settled);

	return { url: result.url };
}

/**
 * `POST /api/billing/portal`, with an optional `{ flow: 'payment_method_update' }`
 * that opens the portal straight on adding a card — the trial's "Keep Plus"
 * and a past-due renewal. Any other `flow` is a 422 naming it. It returns to
 * Account › Plan & billing.
 */
export async function openPortal(
	session: Session | null,
	body: { flow?: unknown } = {}
): Promise<ApiRedirect> {
	const stored = await require_(session);

	let flow: PortalFlow | undefined;
	if (body.flow !== undefined) {
		if (body.flow !== 'payment_method_update') {
			throw new InvalidInput('That is not a portal page Meridian opens', 'flow_invalid', 'flow');
		}
		flow = body.flow;
	}

	throttle(`portal:${stored.uid}`, CHECKOUT_PER_ACCOUNT);

	const customerId = stored.subscription?.customerId;
	if (!customerId) {
		throw new BillingError(404, 'This account has never subscribed', 'no_subscription');
	}

	const url = await payments().portalUrl({
		customerId,
		returnUrl: `${billingConfig().siteUrl}/account#billing`,
		...(flow ? { flow } : {})
	});

	return { url };
}

/* ---- The launch trial (#366 calls it) ------------------------------------ */

/**
 * Creates the launch trial for an account: 90 days of Plus on the monthly
 * price, no card, cancelled by Stripe at `trial_end` unless one is added.
 *
 * **Not called from sign-up here.** Wiring it into `signUp`, the offer
 * switch and the retry on the next sign-in are #366's; this is the plumbing
 * it calls (design §4).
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

/* ---- The terms ----------------------------------------------------------- */

/**
 * The two prices as the provider publishes them, or `undefined` when the
 * read failed — `/api/plus` then carries no `prices`, never a literal. Held
 * an hour in `cache.ts` by the Stripe driver.
 */
export async function plusPrices(): Promise<ApiPlusTerms['prices']> {
	if (!billable()) return undefined;
	try {
		return await payments().prices();
	} catch (e) {
		console.warn('[meridian] could not read the Plus prices', e instanceof Error ? e.message : e);
		return undefined;
	}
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
async function applyEvent(event: SubscriptionEvent): Promise<void> {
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

	const record = withSubscription(stored.subscription, event);
	if (!record) return;

	await store.putSubscription(stored.uid, record);
	forgetPlan(stored.uid);
}

/**
 * Applies one `customer.updated`: whether the customer has a default payment
 * method, under its own stamp (`withCard`). It changes no access — `cardOnFile`
 * only decides what the account page says about a trial's end — so the plan
 * memo is left alone.
 */
async function applyCard(event: Extract<BillingEvent, { kind: 'customer' }>): Promise<void> {
	const store = accounts().store;
	const stored = await store.readByCustomer(event.customerId);
	if (!stored) return;

	const record = withCard(stored.subscription, event);
	if (!record) return;

	await store.putCard(stored.uid, { cardOnFile: record.cardOnFile, cardUpdatedAt: event.at });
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
	else if (event.kind === 'customer') await applyCard(event);
}

/** Re-exported so routes have one import for the failure path. */
export { BillingError, Throttled };
