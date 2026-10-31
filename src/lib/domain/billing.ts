/**
 * What a subscription is worth, as pure functions.
 *
 * Plain TypeScript over plain arguments, like everything else in this folder —
 * no `fetch`, no Stripe client, no cookies. The billing routes are thin because
 * the judgement lives here, and it lives here because "does this account get the
 * option chain" is a question that must have exactly one answer, callable from a
 * test, from the route that enforces it and from the response that reports it.
 *
 * The vocabulary — `Plan`, `SubscriptionStatus`, `ProFeature` — comes from
 * `data/api.ts`, because all three cross the wire. This file is the part that
 * cannot: the mapping from a Stripe status to access, and the table of what each
 * plan may reach.
 *
 * ## One table, three readers
 *
 * `entitlements()` is read by the server when it refuses a request, by
 * `/api/me` when it tells the browser what this account may do, and by the UI
 * when it decides what to draw. A second copy of that table anywhere would be a
 * paywall that disagrees with itself — a button that is drawn and then refused,
 * or worse, one that is hidden over a feature the server would have served.
 *
 * ## The plan is derived, never stored
 *
 * There is no `plan: 'pro'` field that a webhook sets and something else has to
 * remember to clear. There is a Stripe subscription status, and `planOf()` is
 * the only thing that turns one into access. A subscription that lapses stops
 * entitling the moment its status changes, with no second write to forget.
 */

import { PRO_FEATURES, SUBSCRIPTION_STATUSES } from '$lib/data/api';
import type { Plan, ProFeature, SubscriptionStatus } from '$lib/data/api';
import { MAX_WATCHLIST } from './account';

/**
 * The wire's `ApiEntitlements` minus `billable`, which is a fact about the
 * deployment rather than about the plan. The server adds it on the way out.
 */
interface Entitlements {
	plan: Plan;
	watchlistSize: number;
	features: ProFeature[];
}

/**
 * A guard rather than a cast.
 *
 * The mapping below is the whole security boundary of the paid tier, so a
 * status invented in a later Stripe API version has to arrive as "not one of
 * ours" and fail closed — never fall through a default that happens to grant
 * access.
 */
export function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
	return typeof value === 'string' && (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

/**
 * The statuses that carry access, and the one judgement call in this file.
 *
 * `active` and `trialing` are uncontroversial. **`past_due` is deliberate**: it
 * means a renewal payment failed and Stripe is still retrying, which it does for
 * about two weeks. The overwhelmingly common cause is a card that expired, and
 * cutting a paying customer off on the first failed retry — while Stripe is
 * mailing them about it and the next attempt may well succeed — costs more in
 * goodwill than two weeks of service costs in money. `unpaid` is what the
 * subscription becomes when those retries are exhausted, and that one does not
 * entitle.
 *
 * `paused` does not entitle either: a paused subscription is not being billed,
 * and serving it would be giving the product away with the customer's own
 * agreement that they are not paying for it.
 */
const ENTITLING: readonly SubscriptionStatus[] = ['active', 'trialing', 'past_due'];

/** Whether a status is one that should be serving the paid product. */
export function statusEntitles(status: SubscriptionStatus): boolean {
	return ENTITLING.includes(status);
}

/**
 * The plan a subscription record confers.
 *
 * `undefined` — no subscription was ever created — is `free`, which is the state
 * every account starts in and most stay in.
 */
export function planOf(subscription: { status: SubscriptionStatus } | undefined | null): Plan {
	return subscription && statusEntitles(subscription.status) ? 'pro' : 'free';
}

/* ---- What Pro would buy (dormant: with no Stripe keys nothing is gated) --- */

/**
 * The sentence a refusal renders, per feature.
 *
 * These are `ApiError.error` values and the UI prints them verbatim, so they say
 * what is behind the wall rather than "402 Payment Required". Each names the
 * thing the reader was reaching for, because a paywall that does not say what it
 * is guarding reads as a bug.
 *
 * Which features are gated, and why these: the core of the terminal — a quote, a
 * chart, the company record, the map, fear & greed, search and news — stays
 * free. What is charged for is the expensive and the differentiated: the option
 * chain, which is a 1.6 MB upstream read reduced per request; the screener's
 * per-symbol columns, which are five upstream reads *each*; extended-hours
 * prints; and the accumulated chatter history, which is the one dataset this app
 * pays to collect around the clock.
 *
 * Note what is deliberately **not** gated. The poll interval is the obvious perk
 * to sell and is not sold: `MIN_REFRESH_SECONDS` exists to protect upstreams
 * that publish no rate limit of their own, and selling permission to hammer
 * Nasdaq harder would be charging money for someone else's bandwidth.
 */
const DENIALS: Record<ProFeature, string> = {
	chain: 'The option chain is part of Meridian Pro',
	'screener-columns': 'Screener columns are part of Meridian Pro',
	'extended-hours': 'Extended-hours prices are part of Meridian Pro',
	'chatter-history': 'Chatter history is part of Meridian Pro'
};

export function denialFor(feature: ProFeature): string {
	return DENIALS[feature];
}

/**
 * How many symbols one watchlist may hold, per plan.
 *
 * The free figure is `MAX_WATCHLIST` itself — the cap the app already shipped
 * with — rather than a second number that happens to match it today. Raising a
 * limit for Pro is additive; *lowering* the free one to make room for it would
 * take something away from every account that already exists, which is a
 * different and much worse thing to do to people, and deriving the constant is
 * how that stays true when someone edits one of them.
 */
export const FREE_WATCHLIST = MAX_WATCHLIST;
export const PRO_WATCHLIST = 250;

export function entitlements(plan: Plan): Entitlements {
	return plan === 'pro'
		? { plan, watchlistSize: PRO_WATCHLIST, features: [...PRO_FEATURES] }
		: { plan, watchlistSize: FREE_WATCHLIST, features: [] };
}

/** Whether a plan may reach a feature. The one question the route layer asks. */
export function allows(plan: Plan, feature: ProFeature): boolean {
	return entitlements(plan).features.includes(feature);
}

/* ---- Ordering ------------------------------------------------------------ */

/**
 * Whether an incoming webhook is newer than what is already stored.
 *
 * **Stripe does not guarantee delivery order.** A `customer.subscription.deleted`
 * can arrive before the `updated` that preceded it, and applying them in arrival
 * order would leave a cancelled subscription looking active — or, worse, the
 * reverse. Every write is therefore guarded by the *event's* timestamp rather
 * than by when we happened to receive it.
 *
 * This is also what makes the webhook idempotent for free. Stripe retries any
 * delivery it does not get a 2xx for, and a redelivered event is by definition
 * not newer than the write it already produced, so it lands here and changes
 * nothing. There is no processed-event table to keep, and no window in which a
 * retry can undo a later state.
 *
 * Ties go to the incoming event: two events stamped the same second are
 * genuinely ambiguous, and preferring the newer arrival at least converges on
 * whatever Stripe sent last.
 */
export function supersedes(eventAt: number, storedAt: number | undefined): boolean {
	return storedAt === undefined || eventAt >= storedAt;
}
