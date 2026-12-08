/**
 * What a subscription is worth, as pure functions.
 *
 * Plain TypeScript over plain arguments, like everything else in this folder —
 * no `fetch`, no Stripe client, no cookies. The billing routes are thin because
 * the judgement lives here, and it lives here because "does this account get the
 * Earnings tab" is a question that must have exactly one answer, callable from a
 * test, from the route that enforces it and from the response that reports it.
 *
 * The vocabulary — `Plan`, `SubscriptionStatus`, `PlusFeature` — comes from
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
 * There is no `plan: 'plus'` field that a webhook sets and something else has to
 * remember to clear. There is a Stripe subscription status, and `planOf()` is
 * the only thing that turns one into access. A subscription that lapses stops
 * entitling the moment its status changes, with no second write to forget.
 */

import { PLUS_FEATURES, SUBSCRIPTION_STATUSES } from '$lib/data/api';
import type { Plan, PlusFeature, SubscriptionStatus } from '$lib/data/api';
import { FREE_LISTS, MAX_WATCHLIST, PLUS_LISTS } from './account';

/**
 * The wire's `ApiEntitlements` minus `billable`, which is a fact about the
 * deployment rather than about the plan. The server adds it on the way out.
 */
interface Entitlements {
	plan: Plan;
	features: PlusFeature[];
	lists: number;
	watchlistSize: number;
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
	return subscription && statusEntitles(subscription.status) ? 'plus' : 'free';
}

/* ---- What Plus holds (owner, 4–8 December 2026) ------------------------ */

/**
 * The sentence a refusal renders, per feature.
 *
 * These are `ApiError.error` values and the UI prints them verbatim, so they say
 * what is behind the wall rather than "402 Payment Required". Each names the
 * thing the reader was reaching for, because a paywall that does not say what it
 * is guarding reads as a bug.
 *
 * Which features are Plus is the owner's table (#367): the Earnings tab, the
 * Ownership tab, Macro, Congress, Notes and ten watchlists. Everything else —
 * a quote, the chart, the company record, the map, the screener and its
 * columns, the option chain, extended hours, chatter history, news, and
 * Signal Read whole — is free to everyone. Where a feature has a free slice
 * (`domain/previews.ts`) the reader meets the slice, not this sentence; it is
 * what a full refusal says — the income statement, a member page, a note
 * write, a third list.
 *
 * Note what is deliberately **not** sold. The poll interval is the obvious perk
 * and is not: `MIN_REFRESH_SECONDS` exists to protect upstreams that publish no
 * rate limit of their own, and selling permission to hammer Nasdaq harder would
 * be charging money for someone else's bandwidth.
 */
const DENIALS: Record<PlusFeature, string> = {
	earnings: 'The income statement is part of Meridian Plus',
	ownership: 'The full ownership register is part of Meridian Plus',
	macro: 'The full macro view is part of Meridian Plus',
	congress: 'Congress member pages are part of Meridian Plus',
	notes: 'Notes are part of Meridian Plus',
	lists: 'Free keeps two watchlists — Plus keeps ten'
};

export function denialFor(feature: PlusFeature): string {
	return DENIALS[feature];
}

/**
 * What each plan may do. Lists are the one figure that differs: two open on
 * Free, ten on Plus, and fifty names a list on both (owner, 4 December 2026 —
 * the old `PRO_WATCHLIST` of 250 is gone).
 */
export function entitlements(plan: Plan): Entitlements {
	return plan === 'plus'
		? { plan, features: [...PLUS_FEATURES], lists: PLUS_LISTS, watchlistSize: MAX_WATCHLIST }
		: { plan, features: [], lists: FREE_LISTS, watchlistSize: MAX_WATCHLIST };
}

/** Whether a plan may reach a feature. The one question the route layer asks. */
export function allows(plan: Plan, feature: PlusFeature): boolean {
	return entitlements(plan).features.includes(feature);
}

/**
 * Which lists are open — writable and shown with their symbols — for a cap.
 *
 * The first `cap` **in stored order** (the first is always `watchlist`), so on
 * Free after Plus ends lists 3–10 are kept behind the lock and deleting an open
 * list opens the next: Free keeps two, whichever two are first (lead, 8
 * December 2026). Nothing is deleted when Plus ends; this is computed on
 * every read.
 */
export function openLists(lists: readonly { id: string }[], cap: number): Set<string> {
	return new Set(lists.slice(0, Math.max(0, cap)).map((list) => list.id));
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
