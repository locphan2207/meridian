/**
 * Account › Plan & billing, pure (#365; `design/plus.md` §8).
 *
 * What the section says about one account's plan: which of five states it is
 * in, and the words, dates and buttons each state draws.
 *
 * **The state is read from the subscription's status alone.** `planOf` in
 * `billing.ts` is the only thing that turns a status into access, and the
 * state here never disagrees with it: the four Plus states are exactly the
 * statuses `planOf` entitles, and every other status — or none — is Free.
 * `cancelAtPeriodEnd` only splits an entitled subscription into "active" and
 * "ending"; it never grants or removes access, and no second field (a stored
 * plan, a date compared with the clock) decides the state. A trial whose end
 * has passed but whose `customer.subscription.updated` has not landed yet is
 * still a trial here, as it still is to the server.
 *
 * **Dates are the reader's** (`readerClock`, owner, 6 November 2026), and a
 * date that is absent, or already past, is left out — never a bracket, never
 * a guess. Past is the one use of `now`: a "Renews on" in the past says the
 * webhook has not caught up, and showing it would state something untrue.
 *
 * **"Retrying until" is not drawn.** Stripe's retry schedule is a dashboard
 * setting; no subscription field carries the day the last retry runs, so a
 * date there would be invented. The past-due alert says "over the next two
 * weeks" in words instead, which is what Stripe's default schedule is.
 */

import type { ApiPlusTerms, ApiPrice, ApiSubscription } from '$lib/data/api';
import { planOf } from './billing';
import { FREE_LISTS, PLUS_LISTS } from './account';
import { monthDayYear, readerClock } from './format';
import { formatPrice } from './upgrade';

export type BillingState = 'active' | 'trial' | 'past_due' | 'ending' | 'free';

/**
 * The state a subscription is in. `undefined` — no subscription was ever
 * created — is Free, as is every status `planOf` does not entitle.
 */
export function billingState(subscription: Pick<ApiSubscription, 'status' | 'cancelAtPeriodEnd'> | undefined | null): BillingState {
	if (!subscription || planOf(subscription) === 'free') return 'free';
	// A failed renewal outranks a cancellation: the card is what needs doing.
	if (subscription.status === 'past_due') return 'past_due';
	if (subscription.cancelAtPeriodEnd) return 'ending';
	return subscription.status === 'trialing' ? 'trial' : 'active';
}

/** `{ amount: 200, currency: 'usd' }` → `$2`; `$2.50` when there are cents — `formatPrice`'s words, the one formatter. */
export function priceWords(price: ApiPrice): string {
	return formatPrice(price);
}

/** An instant as the reader's day: `Mar 09 2027`. */
export function dayOf(ms: number, timeZone?: string): string {
	return monthDayYear(readerClock(ms, timeZone).date);
}

/** Where a button goes: Stripe's portal (optionally on adding a card), or the plans page. */
export type PlanAction =
	| { label: string; to: 'portal' }
	| { label: string; to: 'card' }
	| { label: string; to: 'plans' };

export interface PlanView {
	state: BillingState;
	/** The eyebrow: "Plus · active", "Current plan". */
	cap: string;
	/** "Meridian Plus" or "Free". */
	name: string;
	/** The sentence under the name; absent when there is nothing true to say. */
	line?: string;
	/** The primary button beside the name. */
	primary?: PlanAction;
	/** The facts row: Billing, the state's date. Each absent is left out. */
	billing?: string;
	date?: { label: string; value: string };
	/** "Manage billing on Stripe" and its note — every Plus state. */
	manage: boolean;
	/** The past-due alert, with its button. */
	alert: boolean;
	/** The feature list's heading: "Included" on Plus, "On Plus" on Free. */
	included: string;
}

export interface PlanInputs {
	subscription: ApiSubscription | undefined | null;
	prices: ApiPlusTerms['prices'];
	now: number;
	timeZone?: string;
	/**
	 * The launch trial's reminder (#366; `trialReminder` and `reminderText`
	 * in `offer.ts`): from seven days before a no-card trial ends, the trial's
	 * line is this sentence, the same the account notice shows.
	 */
	reminder?: string;
}

/** Everything the section draws but the feature list and the email. */
export function planView({ subscription: sub, prices, now, timeZone, reminder }: PlanInputs): PlanView {
	const state = billingState(sub);
	const day = (ms: number | undefined) => (ms !== undefined && ms > now ? dayOf(ms, timeZone) : undefined);
	const dated = (label: string, ms: number | undefined) => {
		const value = day(ms);
		return value ? { date: { label, value } } : {};
	};

	if (state === 'free' || !sub) {
		const ended = sub?.endedAt !== undefined && sub.endedAt <= now ? dayOf(sub.endedAt, timeZone) : undefined;
		const more = PLUS_LISTS - FREE_LISTS;
		return {
			state: 'free',
			cap: 'Current plan',
			name: 'Free',
			line: `${ended ? `Plus ended on ${ended}. ` : ''}Plus opens everything below, and ${more} more watchlists.`,
			primary: { label: 'See Plus', to: 'plans' },
			manage: false,
			alert: false,
			included: 'On Plus'
		};
	}

	const price = sub.interval && prices ? prices[sub.interval] : undefined;
	const charge = price && sub.interval ? `${priceWords(price)} a ${sub.interval}` : undefined;
	const cadence = sub.interval === 'year' ? 'Yearly' : sub.interval === 'month' ? 'Monthly' : undefined;
	const base = { state, name: 'Meridian Plus', manage: true, alert: false, included: 'Included' } as const;

	switch (state) {
		case 'trial':
			return {
				...base,
				cap: 'Plus · free trial',
				// A card on file means Stripe will charge when the trial ends, so
				// "nothing is charged" would no longer be true.
				line: sub.cardOnFile
					? `Free until the date below${charge ? `, then ${charge} on the card you added` : ', then billed to the card you added'}.`
					: (reminder ??
						'Free for your first 3 months. Nothing is charged — when it ends you move to Free, unless you choose a plan.'),
				...(sub.cardOnFile ? {} : { primary: { label: 'Keep Plus after the trial', to: 'card' } as const }),
				billing: 'Free trial',
				...dated('Trial ends', sub.trialEnd)
			};
		case 'ending': {
			const end = day(sub.status === 'trialing' ? (sub.trialEnd ?? sub.currentPeriodEnd) : sub.currentPeriodEnd);
			return {
				...base,
				cap: 'Plus · ending',
				line: end
					? 'You cancelled. Plus stays on until the date below, then the account moves to Free.'
					: 'You cancelled. Plus stays on to the end of the period, then the account moves to Free.',
				primary: { label: 'Keep Plus', to: 'portal' },
				...(sub.status === 'trialing' ? { billing: 'Free trial' } : cadence ? { billing: cadence } : {}),
				...(end ? { date: { label: 'Ends on', value: end } } : {})
			};
		}
		case 'past_due':
			return {
				...base,
				cap: 'Plus · payment due',
				...(charge ? { line: charge } : {}),
				alert: true,
				...(cadence ? { billing: cadence } : {})
			};
		default:
			return {
				...base,
				cap: 'Plus · active',
				...(charge ? { line: charge } : {}),
				...(cadence ? { billing: cadence } : {}),
				...dated('Renews on', sub.currentPeriodEnd)
			};
	}
}

/** "3 of 10": the open lists against the plan's cap. */
export function listUse(open: number, cap: number): string {
	return `${Math.min(open, cap)} of ${cap}`;
}
