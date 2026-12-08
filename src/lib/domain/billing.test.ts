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
	returnPath,
	statusEntitles,
	supersedes,
	withCard,
	withSubscription,
	type SubscriptionFacts,
	type SubscriptionRecord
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

/* ---- #358: the two halves of the record ---------------------------------- */

const facts = (at: number, extra: Partial<SubscriptionFacts> = {}): SubscriptionFacts => ({
	at,
	customerId: 'cus_1',
	subscriptionId: 'sub_1',
	status: 'active',
	cancelAtPeriodEnd: false,
	...extra
});

const record = (extra: Partial<SubscriptionRecord> = {}): SubscriptionRecord => ({
	customerId: 'cus_1',
	subscriptionId: 'sub_1',
	status: 'trialing',
	cancelAtPeriodEnd: false,
	cardOnFile: false,
	updatedAt: 1000,
	...extra
});

describe('withSubscription', () => {
	it('writes every field the event carries', () => {
		const next = withSubscription(
			record(),
			facts(2000, {
				status: 'trialing',
				priceId: 'price_m',
				interval: 'month',
				trialEnd: 9000,
				currentPeriodEnd: 9000,
				endedAt: 8000
			})
		);
		expect(next).toEqual({
			customerId: 'cus_1',
			subscriptionId: 'sub_1',
			status: 'trialing',
			priceId: 'price_m',
			interval: 'month',
			trialEnd: 9000,
			currentPeriodEnd: 9000,
			endedAt: 8000,
			cancelAtPeriodEnd: false,
			cardOnFile: false,
			updatedAt: 2000
		});
	});

	it('drops a field the subscription no longer has, rather than keeping an older event\'s', () => {
		const next = withSubscription(record({ trialEnd: 5000, interval: 'month' }), facts(2000));
		expect(next).not.toHaveProperty('trialEnd');
		expect(next).not.toHaveProperty('interval');
	});

	it('keeps the card\'s half exactly as stored', () => {
		const next = withSubscription(record({ cardOnFile: true, cardUpdatedAt: 3000 }), facts(2000));
		expect(next).toMatchObject({ cardOnFile: true, cardUpdatedAt: 3000, updatedAt: 2000 });
	});

	it('is null for a stale event, judged on the subscription\'s stamp alone', () => {
		// A card written later must not make an older subscription event look new,
		// nor an older card make a stale one look current.
		expect(withSubscription(record({ updatedAt: 5000, cardUpdatedAt: 1 }), facts(4000))).toBeNull();
		expect(withSubscription(record({ updatedAt: 1000, cardUpdatedAt: 9000 }), facts(2000))).not.toBeNull();
	});

	it('starts a card-less record when nothing is stored', () => {
		expect(withSubscription(undefined, facts(1))).toMatchObject({ cardOnFile: false, updatedAt: 1 });
	});
});

describe('withCard', () => {
	it('writes only the card\'s half, under its own stamp', () => {
		const stored = record({ status: 'trialing', trialEnd: 9000, updatedAt: 5000 });
		expect(withCard(stored, { at: 2000, cardOnFile: true })).toEqual({
			...stored,
			cardOnFile: true,
			cardUpdatedAt: 2000
		});
	});

	/*
	 * The race the separate stamp exists for: adding a card in the portal sends
	 * `customer.updated` and `customer.subscription.updated` in the same second,
	 * in either order. Neither may undo the other.
	 */
	it('applies a card event older than the subscription\'s stamp — the stamps are separate', () => {
		const stored = record({ updatedAt: 9000 });
		expect(withCard(stored, { at: 2000, cardOnFile: true })?.cardOnFile).toBe(true);
	});

	it('is null for a card event older than the stored card fact', () => {
		const stored = record({ cardOnFile: false, cardUpdatedAt: 3000 });
		expect(withCard(stored, { at: 2000, cardOnFile: true })).toBeNull();
	});

	it('takes a redelivered card event as a tie, which changes nothing', () => {
		const stored = record({ cardOnFile: true, cardUpdatedAt: 3000 });
		expect(withCard(stored, { at: 3000, cardOnFile: true })).toEqual(stored);
	});

	it('writes nothing on an account with no record to carry it', () => {
		expect(withCard(undefined, { at: 1, cardOnFile: true })).toBeNull();
	});

	it('survives both orders of the portal\'s two events', () => {
		const start = record({ updatedAt: 1000 });
		const sub = facts(2000, { status: 'trialing', trialEnd: 9000 });
		const card = { at: 2000, cardOnFile: true };

		const subFirst = withCard(withSubscription(start, sub)!, card)!;
		const cardFirst = withSubscription(withCard(start, card)!, sub)!;
		expect(subFirst).toEqual(cardFirst);
		expect(subFirst).toMatchObject({ cardOnFile: true, status: 'trialing', trialEnd: 9000 });
	});
});

/* ---- #358: where a checkout returns to ----------------------------------- */

describe('returnPath', () => {
	it.each([
		['/terminal', '/terminal'],
		['/terminal/', '/terminal'],
		['/terminal/NVDA', '/terminal/NVDA'],
		['/terminal/nvda', '/terminal/NVDA'],
		['/terminal/BRK.B', '/terminal/BRK.B'],
		['/terminal/NVDA/earnings', '/terminal/NVDA/earnings'],
		['/terminal/AAPL/signals', '/terminal/AAPL/signals'],
		['/macro', '/macro'],
		['/politicians', '/politicians'],
		['/politicians/P000197', '/politicians/P000197'],
		['/plus', '/plus'],
		['/account', '/account'],
		['/map', '/map'],
		['/screener', '/screener']
	])('keeps the app route %s as %s', (raw, expected) => {
		expect(returnPath(raw)).toBe(expected);
	});

	it.each([
		['an absolute URL', 'https://evil.example/terminal'],
		['a protocol-relative URL', '//evil.example/terminal'],
		['a backslash host', '/\\evil.example'],
		['a scheme', 'javascript:alert(1)'],
		['a query', '/terminal?x=1'],
		['a fragment', '/account#billing'],
		['a dot segment', '/terminal/../plus'],
		['an encoded slash', '/terminal/NVDA%2F..'],
		['a route that does not exist', '/admin'],
		['a tab that is not a route', '/terminal/NVDA/ownership'],
		['a malformed symbol', '/terminal/NV<DA'],
		['a malformed bioguide', '/politicians/pelosi'],
		['a page under a plain route', '/macro/2026'],
		['too deep', '/terminal/NVDA/earnings/x'],
		['an empty string', ''],
		['no leading slash', 'terminal'],
		['not a string', 42],
		['missing', undefined],
		['very long', `/terminal/${'A'.repeat(80)}`]
	])('turns %s into /terminal', (_, raw) => {
		expect(returnPath(raw)).toBe('/terminal');
	});
});
