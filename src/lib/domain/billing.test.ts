import { describe, expect, it } from 'vitest';

import { PLUS_FEATURES, SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '$lib/data/api';
import { FREE_LISTS, MAX_WATCHLIST, PLUS_LISTS } from './account';
import {
	allows,
	denialFor,
	entitlements,
	isSubscriptionStatus,
	openLists,
	planOf,
	statusEntitles,
	supersedes
} from './billing';

/**
 * Meridian Plus's pure half.
 *
 * Everything here is a question with a security consequence, so the tests are
 * written to fail closed. Three themes:
 *
 * **An unknown status must not entitle.** The mapping is exhaustive over the
 * statuses Stripe publishes today, and the guard rejects anything else — so a
 * status invented in a later API version arrives as "not one of ours" rather
 * than falling through a default that happens to grant the product away.
 *
 * **Access is derived, never stored.** `planOf` is the only thing that turns a
 * subscription into a plan, so a lapsed subscription stops entitling without
 * anything having to remember to clear a flag.
 *
 * **Out-of-order webhooks must not resurrect a cancelled subscription.**
 * `supersedes` is what stands between Stripe's at-least-once, unordered
 * delivery and an account that cancelled last week still being served.
 */

const sub = (status: SubscriptionStatus) => ({ status });

describe('subscription status', () => {
	it('accepts every status Stripe publishes', () => {
		for (const status of SUBSCRIPTION_STATUSES) {
			expect(isSubscriptionStatus(status)).toBe(true);
		}
	});

	it('rejects anything else, including near-misses', () => {
		for (const value of ['ACTIVE', 'Active', 'live', 'pro', 'plus', '', 'active ', null, undefined, 1, {}]) {
			expect(isSubscriptionStatus(value)).toBe(false);
		}
	});

	it('entitles only active, trialing and past_due', () => {
		const entitling = SUBSCRIPTION_STATUSES.filter(statusEntitles);
		expect([...entitling].sort()).toEqual(['active', 'past_due', 'trialing']);
	});

	/*
	 * Spelled out one by one rather than as the complement of the list above, so
	 * that adding a status to `ENTITLING` cannot quietly satisfy both assertions.
	 */
	it('does not entitle a subscription that never completed, lapsed or paused', () => {
		expect(statusEntitles('incomplete')).toBe(false);
		expect(statusEntitles('incomplete_expired')).toBe(false);
		expect(statusEntitles('canceled')).toBe(false);
		expect(statusEntitles('unpaid')).toBe(false);
		expect(statusEntitles('paused')).toBe(false);
	});
});

describe('planOf', () => {
	it('is free with no subscription at all', () => {
		expect(planOf(undefined)).toBe('free');
		expect(planOf(null)).toBe('free');
	});

	it('is plus while paying, trialing, or inside the retry window', () => {
		expect(planOf(sub('active'))).toBe('plus');
		expect(planOf(sub('trialing'))).toBe('plus');
		expect(planOf(sub('past_due'))).toBe('plus');
	});

	it('drops back to free once the retries are exhausted or it is cancelled', () => {
		expect(planOf(sub('unpaid'))).toBe('free');
		expect(planOf(sub('canceled'))).toBe('free');
		expect(planOf(sub('incomplete'))).toBe('free');
		expect(planOf(sub('paused'))).toBe('free');
	});
});

describe('entitlements', () => {
	it('is the owner\'s table: six features, in order', () => {
		expect([...PLUS_FEATURES]).toEqual(['earnings', 'ownership', 'macro', 'congress', 'notes', 'lists']);
	});

	it('gives free none of them', () => {
		expect(entitlements('free').features).toEqual([]);
		for (const feature of PLUS_FEATURES) expect(allows('free', feature)).toBe(false);
	});

	it('gives plus every one', () => {
		expect(entitlements('plus').features).toEqual([...PLUS_FEATURES]);
		for (const feature of PLUS_FEATURES) expect(allows('plus', feature)).toBe(true);
	});

	/* Every status Stripe publishes, against every feature: only the three entitle. */
	it('judges every status against every feature through planOf', () => {
		for (const status of SUBSCRIPTION_STATUSES) {
			const plan = planOf(sub(status));
			for (const feature of PLUS_FEATURES) {
				expect(allows(plan, feature)).toBe(['active', 'trialing', 'past_due'].includes(status));
			}
		}
	});

	it('fails closed on a status Stripe might invent', () => {
		const invented = { status: 'grace_period' as SubscriptionStatus };
		expect(planOf(invented)).toBe('free');
		for (const feature of PLUS_FEATURES) expect(allows(planOf(invented), feature)).toBe(false);
	});

	it('keeps two lists on free and ten on plus', () => {
		expect(FREE_LISTS).toBe(2);
		expect(PLUS_LISTS).toBe(10);
		expect(entitlements('free').lists).toBe(2);
		expect(entitlements('plus').lists).toBe(10);
	});

	it('holds fifty names a list on both plans', () => {
		expect(MAX_WATCHLIST).toBe(50);
		expect(entitlements('free').watchlistSize).toBe(50);
		expect(entitlements('plus').watchlistSize).toBe(50);
	});

	it('has a sentence for every feature, naming what is behind the wall', () => {
		for (const feature of PLUS_FEATURES) {
			const sentence = denialFor(feature);
			expect(sentence).toMatch(/Plus/);
			expect(sentence).not.toMatch(/Pro\b/);
			// A refusal that does not say what it is guarding reads as a bug.
			expect(sentence.length).toBeGreaterThan('Meridian Plus'.length);
		}
	});
});

describe('openLists', () => {
	const lists = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i ? `l${i}` : 'watchlist' }));

	it('opens every list under the cap', () => {
		expect([...openLists(lists(1), FREE_LISTS)]).toEqual(['watchlist']);
		expect([...openLists(lists(2), FREE_LISTS)]).toEqual(['watchlist', 'l1']);
	});

	it('opens the first two in stored order on free, and locks the rest', () => {
		const open = openLists(lists(3), FREE_LISTS);
		expect([...open]).toEqual(['watchlist', 'l1']);
		expect(open.has('l2')).toBe(false);
		const ten = openLists(lists(10), FREE_LISTS);
		expect(ten.size).toBe(2);
	});

	it('opens all ten on plus', () => {
		expect(openLists(lists(10), PLUS_LISTS).size).toBe(10);
	});

	it('opens the next list when an open one is deleted', () => {
		const after = lists(3).filter((l) => l.id !== 'l1');
		expect([...openLists(after, FREE_LISTS)]).toEqual(['watchlist', 'l2']);
	});
});

describe('supersedes', () => {
	it('applies the first event for a subscription', () => {
		expect(supersedes(1000, undefined)).toBe(true);
	});

	it('applies a newer event', () => {
		expect(supersedes(2000, 1000)).toBe(true);
	});

	/*
	 * The case that matters: Stripe delivers out of order, so a `deleted` can be
	 * followed by the `updated` that preceded it. Applying that stale update
	 * would leave a cancelled subscription looking active.
	 */
	it('refuses an event older than what is stored', () => {
		expect(supersedes(1000, 2000)).toBe(false);
	});

	/*
	 * Redelivery is Stripe retrying something we already applied. It lands here
	 * as a no-op, which is what makes the webhook idempotent without a
	 * processed-event table.
	 */
	it('treats a redelivery as applying the same state again, not as a rollback', () => {
		expect(supersedes(1000, 1000)).toBe(true);
	});
});
