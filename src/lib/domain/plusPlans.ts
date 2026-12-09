/**
 * The plans page, `/plus` (#363; `design/plus.md`, canvas screen 1): which
 * reader is looking, what each card's button says and does, and the prices
 * as words.
 *
 * **Prices are Stripe's, never typed here.** Every figure comes from
 * `ApiPlusTerms.prices`, which the server reads from Stripe's own price
 * objects (the memory driver answers USD 200 / 2000), and are worded by
 * `formatPrice` in `domain/upgrade.ts` — the one formatter the sheet and the
 * account page use too. "Two months free against monthly" is that file's
 * `yearlySaving`, so a price change in Stripe changes the sentence too. With
 * `prices` absent — the price read failed — the cards draw without a figure
 * rather than a guess.
 *
 * **The launch offer is #366's.** The page draws it only when `terms.offer`
 * is present, in the board's words, with its end date from `offer.until`
 * and no sentence at all when it has none — never a bracket.
 *
 * Presentation only: the gate is in `routes/api/`. Checkout itself is the
 * upgrade sheet's (`plus.openSheet`, #364).
 */

import type { ApiPlusTerms, Plan } from '$lib/data/api';
import { TRIAL_HREF } from './plusLock';
import { yearlySaving } from './upgrade';

export type Period = 'month' | 'year';

/** Who is looking at the plans: still unknown, signed out, on Free, on Plus. */
export type PlansReader = 'unknown' | 'signedOut' | 'free' | 'plus';

export function plansReader(settled: boolean, signedIn: boolean, plan: Plan | undefined): PlansReader {
	if (!settled) return 'unknown';
	if (!signedIn) return 'signedOut';
	if (!plan) return 'unknown';
	return plan === 'plus' ? 'plus' : 'free';
}

/** The line under the figure, for the period shown. */
export function priceNote(period: Period, prices: ApiPlusTerms['prices']): string {
	if (period === 'month') return 'Billed monthly. Renews on the same day each month unless you cancel.';
	const saving = prices ? yearlySaving(prices) : undefined;
	const lead = saving ? `${saving} against monthly. ` : '';
	return `${lead}Billed once a year; renews on the same date unless you cancel.`;
}

/** "a month" / "a year", beside the figure. */
export const PER: Record<Period, string> = { month: 'a month', year: 'a year' };

/** The currency line beside the toggle — "Prices in USD." — or nothing without prices. */
export function currencyLine(prices: ApiPlusTerms['prices']): string | undefined {
	if (!prices) return undefined;
	const a = prices.month.currency.toUpperCase();
	const b = prices.year.currency.toUpperCase();
	return a === b ? `Prices in ${a}.` : undefined;
}

const MONTH_NAMES = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

/** `2027-03-31` → `March 31, 2027`; split, not parsed, so no zone moves the day. */
export function longDate(iso: string): string | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!m) return undefined;
	const month = Number(m[2]);
	const day = Number(m[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
	return `${MONTH_NAMES[month - 1]} ${day}, ${m[1]}`;
}

/** What a card's button does. */
export type CardAction =
	| { kind: 'link'; label: string; href: string }
	| { kind: 'sheet'; label: string }
	| { kind: 'current'; label: string };

export interface PlanCtas {
	/** The Free card's button, or none (a Plus reader's Free card has nothing to do). */
	free?: CardAction;
	plus: CardAction;
	/** "Your current plan", above the Plus card's figure, for a Plus reader. */
	plusCurrent: boolean;
	/** The small line under the Plus button. */
	foot?: string;
	/** The launch offer's box on the Plus card: its lead, then the rest. */
	offer?: { lead: string; text: string };
}

/** Where an entitled reader manages Plus: Account › Plan & billing (#365). */
export const BILLING_HREF = '/account#billing';
export const SIGNUP_HREF = '/signup';

const PAID_FOOT = "Paid on Stripe's page. Cancel from Account at any time.";

/**
 * Each card's button for this reader (the issue's variants):
 *
 * - **Signed out, offer running** — Free: "Create a free account"; Plus:
 *   "Start 3 months free" to sign-up, the offer's box, and its foot.
 * - **Signed out, no offer** — Free: "Create a free account"; Plus:
 *   "Unlock with Plus", the upgrade sheet's signed-out path.
 * - **Signed in on Free** — Free: "Your current plan"; Plus: "Continue to
 *   checkout", the upgrade sheet.
 * - **Plus** — the Plus card is the current plan and links to Account ›
 *   Plan & billing; the Free card has no button.
 */
export function planCtas(reader: Exclude<PlansReader, 'unknown'>, offer: ApiPlusTerms['offer']): PlanCtas {
	if (reader === 'plus') {
		return {
			plus: { kind: 'link', label: 'Manage in Account', href: BILLING_HREF },
			plusCurrent: true
		};
	}
	if (reader === 'free') {
		return {
			free: { kind: 'current', label: 'Your current plan' },
			plus: { kind: 'sheet', label: 'Continue to checkout' },
			plusCurrent: false,
			foot: PAID_FOOT
		};
	}
	const free: CardAction = { kind: 'link', label: 'Create a free account', href: SIGNUP_HREF };
	if (offer) {
		const ends = offer.until ? longDate(offer.until) : undefined;
		return {
			free,
			plus: { kind: 'link', label: 'Start 3 months free', href: TRIAL_HREF },
			plusCurrent: false,
			foot: 'Choose a plan any time before the free months end.',
			offer: {
				lead: 'New accounts: first 3 months free.',
				text: `No card — it ends by itself.${ends ? ` Offer ends ${ends}.` : ''}`
			}
		};
	}
	return {
		free,
		plus: { kind: 'sheet', label: 'Unlock with Plus' },
		plusCurrent: false,
		foot: PAID_FOOT
	};
}

/** Where `/plus` sends a reader while the deployment sells nothing. */
export const BILLING_OFF_HREF = '/terminal';
